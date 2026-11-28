import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  checkRateLimit,
  clearRateLimit,
  constantTimeEquals,
  createAppSession,
  getClientIp,
  parseJsonBody,
  requireAdminSession,
  revokeAppSession,
  verifySameOrigin,
} from '../../server/auth.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  if (req.method === 'GET') {
    try {
      const authenticated = await requireAdminSession(req);
      return res.status(authenticated ? 200 : 401).json({ authenticated });
    } catch (err) {
      console.error('[api/admin/auth GET] error:', err instanceof Error ? err.message : 'unknown');
      return res.status(500).json({ error: 'Unable to validate admin session.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = parseJsonBody(req);
  const action = typeof req.query.action === 'string' ? req.query.action : body.action;

  if (action === 'logout') {
    await revokeAppSession(req, res, 'admin');
    return res.status(200).json({ ok: true });
  }

  const expectedPin = process.env.ADMIN_PIN?.trim();
  if (!expectedPin) {
    console.error('[api/admin/auth] ADMIN_PIN env var is missing.');
    return res.status(500).json({ error: 'Admin PIN is not configured on the server.' });
  }

  const ip = getClientIp(req);
  const rlKey = `admin_pin:${ip}`;
  const rlStatus = await checkRateLimit(rlKey, 5, 15);
  if (rlStatus === 'rate_limited') {
    return res.status(429).json({
      error: 'Too many incorrect PIN attempts. Temporarily locked for 15 minutes.',
    });
  }
  if (rlStatus === 'error') {
    return res.status(500).json({
      error: 'Authentication service temporarily unavailable.',
    });
  }

  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
  if (!/^\d{4}$/.test(pin) || !constantTimeEquals(pin, expectedPin)) {
    return res.status(401).json({ error: 'Invalid administrator PIN.' });
  }

  await clearRateLimit(rlKey);

  try {
    await createAppSession(req, res, { userId: null, sessionType: 'admin' });
  } catch (err) {
    console.error('[api/admin/auth] session creation failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'Unable to create admin session.' });
  }

  return res.status(200).json({ authenticated: true });
}
