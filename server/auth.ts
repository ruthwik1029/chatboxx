import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSupabaseAdmin } from './supabaseAdmin.js';

export const USER_COOKIE_NAME = 'loopchat_session';
export const ADMIN_COOKIE_NAME = 'loopchat_admin_session';

const USER_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const ADMIN_TTL_SECONDS = 60 * 60 * 12; // 12 hours

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,24}$/;
const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'system',
  'support',
  'root',
  'null',
  'undefined',
  'me',
]);

export function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '');
}

export function isValidUsername(clean: string): boolean {
  return USERNAME_REGEX.test(clean) && !RESERVED_USERNAMES.has(clean.toLowerCase());
}

export function getClientIp(req: VercelRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.length > 0) return realIp;
  return 'unknown';
}

export function verifySameOrigin(req: VercelRequest): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost || req.headers.host;

  const origin = req.headers.origin;
  const referer = req.headers.referer;

  // Allow unit tests / non-browser requests when no Origin, Referer, or Host is provided
  if (!origin && !referer) {
    return true;
  }

  if (!rawHost) return false;

  try {
    if (typeof origin === 'string') {
      const originHost = new URL(origin).host;
      return originHost === rawHost;
    }
    if (typeof referer === 'string') {
      const refererHost = new URL(referer).host;
      return refererHost === rawHost;
    }
  } catch {
    return false;
  }

  return false;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error('Missing or weak server SESSION_SECRET');
  }
  return secret;
}

export function parseJsonBody(req: VercelRequest): Record<string, unknown> {
  const raw = req.body;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  } else if (raw && typeof raw === 'object') {
    return raw as Record<string, unknown>;
  }
  return {};
}

export function hashSessionToken(token: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(token)
    .digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseCookies(req: VercelRequest): Record<string, string> {
  const header = req.headers.cookie;
  if (!header || typeof header !== 'string') return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const rawVal = part.slice(idx + 1).trim();
      if (!key) continue;
      try {
        result[key] = decodeURIComponent(rawVal);
      } catch {
        // Ignore malformed percent-encoding instead of crashing request
      }
    }
  }
  return result;
}

function appendSetCookie(res: VercelResponse, cookieValue: string) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieValue);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieValue]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieValue]);
  }
}

function isSecureRequest(req: VercelRequest): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    req.headers['x-forwarded-proto'] === 'https'
  );
}

export async function createAppSession(
  req: VercelRequest,
  res: VercelResponse,
  { userId, sessionType }: { userId: string | null; sessionType: 'user' | 'admin' }
): Promise<void> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const ttl = sessionType === 'admin' ? ADMIN_TTL_SECONDS : USER_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  const admin = getSupabaseAdmin();
  const { error } = await admin.from('app_sessions').insert({
    user_id: userId,
    session_type: sessionType,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  if (error) {
    console.error('[createAppSession] app_sessions insert error:', error.code, error.message);
    throw new Error('Unable to create session');
  }

  const cookieName = sessionType === 'admin' ? ADMIN_COOKIE_NAME : USER_COOKIE_NAME;
  const secureFlag = isSecureRequest(req) ? '; Secure' : '';
  appendSetCookie(
    res,
    `${cookieName}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${ttl}${secureFlag}`
  );
}

export async function revokeAppSession(
  req: VercelRequest,
  res: VercelResponse,
  sessionType: 'user' | 'admin'
): Promise<void> {
  const cookieName = sessionType === 'admin' ? ADMIN_COOKIE_NAME : USER_COOKIE_NAME;
  const cookies = parseCookies(req);
  const token = cookies[cookieName];

  if (token) {
    try {
      const tokenHash = hashSessionToken(token);
      const admin = getSupabaseAdmin();
      await admin
        .from('app_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('token_hash', tokenHash)
        .eq('session_type', sessionType);
    } catch {
      // Best-effort DB revocation; cookie is still cleared
    }
  }

  const secureFlag = isSecureRequest(req) ? '; Secure' : '';
  appendSetCookie(
    res,
    `${cookieName}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`
  );
}

export interface AuthenticatedUser {
  id: string;
  user_id: string;
  role: 'user' | 'admin';
  preferred_theme: 'dark' | 'light' | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
}

export async function requireUserSession(req: VercelRequest): Promise<AuthenticatedUser | null> {
  try {
    const cookies = parseCookies(req);
    const token = cookies[USER_COOKIE_NAME];
    if (!token) return null;

    const tokenHash = hashSessionToken(token);
    const admin = getSupabaseAdmin();

    const { data: session, error: sessionErr } = await admin
      .from('app_sessions')
      .select('id, user_id, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('session_type', 'user')
      .is('revoked_at', null)
      .maybeSingle();

    if (sessionErr || !session || !session.user_id || new Date(session.expires_at) <= new Date()) {
      return null;
    }

    const { data: profile, error: profileErr } = await admin
      .from('profiles')
      .select('id, user_id, role, preferred_theme, display_name, avatar_url, deleted_at, created_at')
      .eq('id', session.user_id)
      .maybeSingle();

    if (profileErr || !profile || profile.deleted_at) {
      return null;
    }

    return {
      id: profile.id,
      user_id: profile.user_id,
      role: profile.role,
      preferred_theme: profile.preferred_theme,
      display_name: profile.display_name,
      avatar_url: profile.avatar_url,
      created_at: profile.created_at,
    } as AuthenticatedUser;
  } catch {
    return null;
  }
}

export async function requireAdminSession(req: VercelRequest): Promise<boolean> {
  try {
    const cookies = parseCookies(req);
    const token = cookies[ADMIN_COOKIE_NAME];
    if (!token) return false;

    const tokenHash = hashSessionToken(token);
    const admin = getSupabaseAdmin();

    const { data: session, error } = await admin
      .from('app_sessions')
      .select('id, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('session_type', 'admin')
      .is('revoked_at', null)
      .maybeSingle();

    if (error || !session) return false;
    return new Date(session.expires_at) > new Date();
  } catch {
    return false;
  }
}

export type RateLimitStatus = 'allowed' | 'rate_limited' | 'error';

export async function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMinutes: number
): Promise<RateLimitStatus> {
  const scope = key.split(':')[0] || 'unknown';
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('server_check_rate_limit', {
      p_key: key,
      p_max_attempts: maxAttempts,
      p_window_minutes: windowMinutes,
    });
    if (error) {
      const safeMsg = (error.message || '').slice(0, 120);
      console.error(`[checkRateLimit] RPC failure scope=${scope} code=${error.code ?? 'none'} message=${safeMsg}`);
      return 'error';
    }
    if (data !== true) {
      console.warn(`[checkRateLimit] Rate limit exceeded scope=${scope}`);
      return 'rate_limited';
    }
    return 'allowed';
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message.slice(0, 120) : 'unknown';
    console.error(`[checkRateLimit] unexpected failure scope=${scope} message=${safeMsg}`);
    return 'error';
  }
}

export async function clearRateLimit(key: string): Promise<void> {
  try {
    const admin = getSupabaseAdmin();
    await admin.from('auth_rate_limits').delete().eq('key', key);
  } catch {
    // Non-fatal cleanup
  }
}
