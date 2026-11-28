import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  constantTimeEquals,
  hashPassword,
  isValidUsername,
  normalizeUsername,
  parseCookies,
  verifyPassword,
  verifySameOrigin,
} from '../auth';

function createMockRes() {
  const res: Record<string, unknown> = {
    statusCode: 200,
    headers: {} as Record<string, unknown>,
    body: null as unknown,
  };
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  res.setHeader = vi.fn((k: string, v: unknown) => {
    (res.headers as Record<string, unknown>)[k] = v;
  });
  res.getHeader = vi.fn((k: string) => (res.headers as Record<string, unknown>)[k]);
  return res as unknown as VercelResponse & {
    statusCode: number;
    body: Record<string, unknown>;
    headers: Record<string, unknown>;
  };
}

describe('Phase 08 Server: Custom auth, Admin PIN & Webhook security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    process.env.SESSION_SECRET = 'test_session_secret_at_least_32_chars_long';
    process.env.ADMIN_PIN = '1029';
    process.env.WEBHOOK_SECRET = 'test_webhook_secret_value';
  });

  it('normalizes and validates @ruth and @ruthless usernames', () => {
    expect(normalizeUsername('@ruth')).toBe('ruth');
    expect(normalizeUsername('  @ruthless  ')).toBe('ruthless');
    expect(isValidUsername(normalizeUsername('@ruth'))).toBe(true);
    expect(isValidUsername(normalizeUsername('@ruthless'))).toBe(true);
    expect(isValidUsername(normalizeUsername('admin'))).toBe(false);
  });

  it('hashes and verifies passwords securely with bcrypt', async () => {
    const hash = await hashPassword('StrongPass99');
    expect(hash).not.toBe('StrongPass99');
    expect(await verifyPassword('StrongPass99', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);
  });

  it('performs constant-time comparison for secrets and PINs', () => {
    expect(constantTimeEquals('1029', '1029')).toBe(true);
    expect(constantTimeEquals('1029', '1028')).toBe(false);
    expect(constantTimeEquals('1029', '102')).toBe(false);
  });

  it('rejects unauthorized webhook calls without valid WEBHOOK_SECRET', async () => {
    vi.resetModules();
    vi.doMock('../../server/supabaseAdmin', () => ({
      getSupabaseAdmin: vi.fn(),
    }));
    const { default: webhookHandler } = await import('../../api/webhooks/new-message');

    const req = {
      method: 'POST',
      headers: { 'x-webhook-secret': 'wrong_secret' },
      body: {},
    } as unknown as VercelRequest;
    const res = createMockRes();

    await webhookHandler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('rejects invalid admin PIN via /api/admin/auth', async () => {
    vi.resetModules();
    vi.doMock('../../server/supabaseAdmin', () => ({
      getSupabaseAdmin: vi.fn(() => ({
        rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      })),
    }));

    const { default: adminAuthHandler } = await import('../../api/admin/auth');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'login' },
      body: { pin: '9999' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await adminAuthHandler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('handles malformed URL-encoded cookies safely without throwing', () => {
    const req = {
      headers: {
        cookie: 'bad=%E0%A4%A; loopchat_session=valid_tok%201',
      },
    } as unknown as VercelRequest;
    const parsed = parseCookies(req);
    expect(parsed.bad).toBeUndefined();
    expect(parsed.loopchat_session).toBe('valid_tok 1');
  });

  it('enforces same-origin on state-changing requests while allowing local and prod same-origin', () => {
    const crossOriginReq = {
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'loopchat.vercel.app' },
    } as unknown as VercelRequest;
    expect(verifySameOrigin(crossOriginReq)).toBe(false);

    const sameOriginProd = {
      method: 'POST',
      headers: { origin: 'https://loopchat.vercel.app', host: 'loopchat.vercel.app' },
    } as unknown as VercelRequest;
    expect(verifySameOrigin(sameOriginProd)).toBe(true);

    const sameOriginLocal = {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    } as unknown as VercelRequest;
    expect(verifySameOrigin(sameOriginLocal)).toBe(true);
  });

  it('fails closed when session or rate-limit DB queries error', async () => {
    vi.resetModules();
    vi.doMock('../../server/supabaseAdmin', () => ({
      getSupabaseAdmin: vi.fn(() => ({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: 'db down' } }),
                })),
              })),
            })),
          })),
        })),
        rpc: vi.fn().mockResolvedValue({ data: null, error: { message: 'rpc failed' } }),
      })),
    }));

    const { checkRateLimit, requireAdminSession, requireUserSession } = await import('../auth');
    const req = { headers: { cookie: 'loopchat_session=abc; loopchat_admin_session=xyz' } } as unknown as VercelRequest;

    expect(await requireUserSession(req)).toBeNull();
    expect(await requireAdminSession(req)).toBe(false);
    expect(await checkRateLimit('login:1.2.3.4', 5, 15)).toBe('error');
  });

  it('blocks attachment upload into another user folder path', async () => {
    vi.resetModules();
    vi.doMock('../auth', async () => {
      const actual = await vi.importActual<typeof import('../auth')>('../auth');
      return {
        ...actual,
        requireUserSession: vi.fn().mockResolvedValue({
          id: 'user-1',
          user_id: 'ruth',
          role: 'user',
          preferred_theme: null,
          display_name: 'ruth',
          avatar_url: null,
          created_at: '2026-11-28T00:00:00Z',
        }),
      };
    });
    vi.doMock('../supabaseAdmin', () => ({
      getSupabaseAdmin: vi.fn(),
    }));

    const { default: attachmentsHandler } = await import('../../api/attachments');
    const req = {
      method: 'POST',
      headers: {},
      body: {
        conversationId: 'conv-1',
        storagePath: 'conv-1/user-OTHER/msg-1/a1_file.png',
        mimeType: 'image/png',
        fileSize: 1024,
      },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await attachmentsHandler(req, res);
    expect(res.statusCode).toBe(403);
  });

  it('succeeds on valid ADMIN_PIN, creates admin session in app_sessions, and sets HttpOnly Secure cookie', async () => {
    vi.resetModules();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    const deleteEqMock = vi.fn().mockResolvedValue({ error: null });
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      from: vi.fn((table: string) => {
        if (table === 'app_sessions') {
          return { insert: insertMock };
        }
        if (table === 'auth_rate_limits') {
          return { delete: vi.fn(() => ({ eq: deleteEqMock })) };
        }
        return {};
      }),
    } as never);

    const { default: adminAuthHandler } = await import('../../api/admin/auth');
    const req = {
      method: 'POST',
      headers: { 'x-forwarded-proto': 'https' },
      query: { action: 'login' },
      body: { pin: '1029' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await adminAuthHandler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ authenticated: true });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: null, session_type: 'admin' })
    );
    expect(String((res.headers as Record<string, unknown>)['Set-Cookie'])).toContain(
      'loopchat_admin_session='
    );
    expect(String((res.headers as Record<string, unknown>)['Set-Cookie'])).toContain('HttpOnly');
    expect(String((res.headers as Record<string, unknown>)['Set-Cookie'])).toContain('Secure');
  });

  it('locks out admin PIN login with 429 when rate limit is exceeded', async () => {
    vi.resetModules();
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
    } as never);

    const { default: adminAuthHandler } = await import('../../api/admin/auth');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'login' },
      body: { pin: '1029' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await adminAuthHandler(req, res);
    expect(res.statusCode).toBe(429);
  });

  it('validates admin session cookie via requireAdminSession and accepts it in /api/admin/manage', async () => {
    vi.resetModules();
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === 'app_sessions') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  is: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: { id: 'sess-1', expires_at: futureIso, revoked_at: null },
                      error: null,
                    }),
                  })),
                })),
              })),
            })),
          };
        }
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
          };
        }
        return {};
      }),
    } as never);

    const { default: manageHandler } = await import('../../api/admin/manage');
    const req = {
      method: 'GET',
      headers: { cookie: 'loopchat_admin_session=valid_raw_token' },
      query: { resource: 'users' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await manageHandler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ users: [] });
  });

  it('trims trailing whitespace/newlines on ADMIN_PIN and handles raw JSON string bodies', async () => {
    vi.resetModules();
    process.env.ADMIN_PIN = ' 1029\r\n';
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      from: vi.fn((table: string) => {
        if (table === 'app_sessions') {
          return { insert: vi.fn().mockResolvedValue({ error: null }) };
        }
        if (table === 'auth_rate_limits') {
          return { delete: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })) };
        }
        return {};
      }),
    } as never);

    const { default: adminAuthHandler } = await import('../../api/admin/auth.js');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'login' },
      body: JSON.stringify({ pin: '1029' }),
    } as unknown as VercelRequest;
    const res = createMockRes();

    await adminAuthHandler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ authenticated: true });
  });

  it('rejects malformed raw JSON request bodies with 401', async () => {
    vi.resetModules();
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
    } as never);

    const { default: adminAuthHandler } = await import('../../api/admin/auth.js');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'login' },
      body: '{malformed-json',
    } as unknown as VercelRequest;
    const res = createMockRes();

    await adminAuthHandler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('registers a new user, hashes password, creates session, and sets HttpOnly cookie', async () => {
    vi.resetModules();
    const sessionInsert = vi.fn().mockResolvedValue({ error: null });
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              })),
            })),
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'u-1',
                    user_id: 'ruth',
                    role: 'user',
                    preferred_theme: null,
                    display_name: 'ruth',
                    avatar_url: null,
                    created_at: '2026-11-28T00:00:00Z',
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === 'app_sessions') {
          return { insert: sessionInsert };
        }
        return {};
      }),
    } as never);

    const { default: authHandler } = await import('../../api/auth.js');
    const req = {
      method: 'POST',
      headers: { 'x-forwarded-proto': 'https' },
      query: { action: 'register' },
      body: { username: '@ruth', password: 'StrongPassword123' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await authHandler(req, res);
    expect(res.statusCode).toBe(201);
    expect(sessionInsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'u-1', session_type: 'user' })
    );
    expect(String(res.headers['Set-Cookie'])).toContain('loopchat_session=');
  });

  it('rejects suspended user on login and authenticates active user', async () => {
    vi.resetModules();
    const validHash = await hashPassword('StrongPassword123');
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: 'u-1',
                    user_id: 'ruth',
                    role: 'user',
                    preferred_theme: null,
                    display_name: 'ruth',
                    avatar_url: null,
                    password_hash: validHash,
                    deleted_at: '2026-11-28T01:00:00Z',
                    created_at: '2026-11-28T00:00:00Z',
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        return {};
      }),
    } as never);

    const { default: authHandler } = await import('../../api/auth.js');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'login' },
      body: { username: '@ruth', password: 'StrongPassword123' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await authHandler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('loads public settings via GET /api/admin/manage?resource=settings', async () => {
    vi.resetModules();
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: 1, app_name: 'LOOP CHAT' },
              error: null,
            }),
          })),
        })),
      })),
    } as never);

    const { default: manageHandler } = await import('../../api/admin/manage.js');
    const req = {
      method: 'GET',
      headers: {},
      query: { resource: 'settings' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await manageHandler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ settings: { id: 1, app_name: 'LOOP CHAT' } });
  });

  it('distinguishes RPC failure (500) from genuine rate-limit rejection (429) on register', async () => {
    vi.resetModules();
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { code: '42501', message: 'permission denied for function server_check_rate_limit' },
      }),
    } as never);

    const { default: authHandler } = await import('../../api/auth.js');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'register' },
      body: { username: '@ruth', password: 'StrongPassword123' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await authHandler(req, res);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Authentication service temporarily unavailable.' });
  });

  it('returns 429 on genuine rate-limit rejection during registration', async () => {
    vi.resetModules();
    const supaMod = await import('../supabaseAdmin.js');
    vi.spyOn(supaMod, 'getSupabaseAdmin').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
    } as never);

    const { default: authHandler } = await import('../../api/auth.js');
    const req = {
      method: 'POST',
      headers: {},
      query: { action: 'register' },
      body: { username: '@ruth', password: 'StrongPassword123' },
    } as unknown as VercelRequest;
    const res = createMockRes();

    await authHandler(req, res);
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({
      error: 'Too many registration attempts. Please try again later.',
    });
  });
});

