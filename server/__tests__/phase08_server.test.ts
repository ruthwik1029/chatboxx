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
  return res as unknown as VercelResponse & { statusCode: number; body: Record<string, unknown> };
}

describe('Phase 08 Server: Custom auth, Admin PIN & Webhook security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    expect(await checkRateLimit('login:1.2.3.4', 5, 15)).toBe(false);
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
});

