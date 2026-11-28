import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  checkRateLimit,
  createAppSession,
  getClientIp,
  hashPassword,
  isValidUsername,
  normalizeUsername,
  parseJsonBody,
  requireUserSession,
  revokeAppSession,
  verifyPassword,
  verifySameOrigin,
} from '../server/auth.js';
import { getSupabaseAdmin } from '../server/supabaseAdmin.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  if (req.method === 'GET') {
    try {
      const user = await requireUserSession(req);
      if (!user) return res.status(401).json({ user: null });
      return res.status(200).json({ user });
    } catch (err) {
      console.error('[api/auth GET] session error:', err instanceof Error ? err.message : 'unknown');
      return res.status(500).json({ error: 'Unable to validate session.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = parseJsonBody(req);
  const action = typeof req.query.action === 'string' ? req.query.action : body.action;

  if (action === 'logout') {
    await revokeAppSession(req, res, 'user');
    return res.status(200).json({ ok: true });
  }

  let admin;
  try {
    admin = getSupabaseAdmin();
  } catch (err) {
    console.error('[api/auth] supabaseAdmin init failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'Server configuration error.' });
  }

  const ip = getClientIp(req);

  if (action === 'register') {
    const cleanUser = normalizeUsername(body.username);
    const password = body.password;

    if (!isValidUsername(cleanUser)) {
      return res.status(400).json({
        error: 'Username must be 3–24 characters (letters, numbers, underscores; optional @ prefix).',
      });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }

    const rlStatus = await checkRateLimit(`register:${ip}`, 8, 60);
    if (rlStatus === 'rate_limited') {
      return res.status(429).json({ error: 'Too many registration attempts. Please try again later.' });
    }
    if (rlStatus === 'error') {
      return res.status(500).json({ error: 'Authentication service temporarily unavailable.' });
    }

    const { data: existing, error: existingErr } = await admin
      .from('profiles')
      .select('id')
      .eq('user_id_lower', cleanUser.toLowerCase())
      .maybeSingle();

    if (existingErr) {
      console.error('[api/auth register] lookup error:', existingErr.code, existingErr.message);
      return res.status(500).json({ error: 'Unable to create account.' });
    }

    if (existing) {
      return res.status(409).json({ error: 'This username is already taken.' });
    }

    const passwordHash = await hashPassword(password);
    const { data: created, error: createErr } = await admin
      .from('profiles')
      .insert({
        user_id: cleanUser,
        display_name: cleanUser,
        role: 'user',
        password_hash: passwordHash,
      })
      .select('id, user_id, role, preferred_theme, display_name, avatar_url, created_at')
      .single();

    if (createErr || !created) {
      console.error('[api/auth register] insert error:', createErr?.code, createErr?.message, createErr?.details);
      return res.status(500).json({ error: 'Unable to create account.' });
    }

    try {
      await createAppSession(req, res, { userId: created.id, sessionType: 'user' });
    } catch (err) {
      console.error('[api/auth register] session error:', err instanceof Error ? err.message : 'unknown');
      return res.status(500).json({ error: 'Account created, but session initialization failed.' });
    }

    return res.status(201).json({ user: created });
  }

  if (action === 'login') {
    const cleanUser = normalizeUsername(body.username).toLowerCase();
    const password = body.password;
    const genericErr = 'Invalid username or password.';

    if (!cleanUser || typeof password !== 'string' || !password) {
      return res.status(401).json({ error: genericErr });
    }

    const rlStatus = await checkRateLimit(`login:${ip}:${cleanUser}`, 10, 15);
    if (rlStatus === 'rate_limited') {
      return res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
    }
    if (rlStatus === 'error') {
      return res.status(500).json({ error: 'Authentication service temporarily unavailable.' });
    }

    const { data: profile, error: profileErr } = await admin
      .from('profiles')
      .select('id, user_id, role, preferred_theme, display_name, avatar_url, password_hash, deleted_at, created_at')
      .eq('user_id_lower', cleanUser)
      .maybeSingle();

    if (profileErr) {
      console.error('[api/auth login] lookup error:', profileErr.code, profileErr.message);
      return res.status(500).json({ error: 'Unable to sign in right now.' });
    }

    if (!profile || profile.deleted_at || !profile.password_hash) {
      return res.status(401).json({ error: genericErr });
    }

    const valid = await verifyPassword(password, profile.password_hash);
    if (!valid) {
      return res.status(401).json({ error: genericErr });
    }

    try {
      await createAppSession(req, res, { userId: profile.id, sessionType: 'user' });
    } catch (err) {
      console.error('[api/auth login] session error:', err instanceof Error ? err.message : 'unknown');
      return res.status(500).json({ error: 'Unable to establish session.' });
    }

    return res.status(200).json({
      user: {
        id: profile.id,
        user_id: profile.user_id,
        role: profile.role,
        preferred_theme: profile.preferred_theme,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
        created_at: profile.created_at,
      },
    });
  }

  return res.status(400).json({ error: 'Unknown auth action.' });
}
