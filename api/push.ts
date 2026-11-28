import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUserSession, verifySameOrigin } from '../server/auth.js';
import { getSupabaseAdmin } from '../server/supabaseAdmin.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  const user = await requireUserSession(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const admin = getSupabaseAdmin();

  if (req.method === 'POST') {
    const { endpoint, p256dh, auth, userAgent } = req.body ?? {};
    if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') {
      return res.status(400).json({ error: 'Invalid push subscription payload.' });
    }

    const { error } = await admin.from('push_subscriptions').upsert(
      {
        user_id: user.id,
        endpoint,
        p256dh,
        auth,
        user_agent: typeof userAgent === 'string' ? userAgent.slice(0, 250) : null,
        is_active: true,
      },
      { onConflict: 'endpoint' }
    );

    if (error) return res.status(500).json({ error: 'Unable to save subscription.' });
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'DELETE') {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (!endpoint) return res.status(400).json({ error: 'Endpoint is required.' });

    const { error } = await admin
      .from('push_subscriptions')
      .delete()
      .eq('user_id', user.id)
      .eq('endpoint', endpoint);

    if (error) return res.status(500).json({ error: 'Unable to delete subscription.' });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

