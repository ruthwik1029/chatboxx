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
    const { status, activeConversationId, typingInConversationId } = req.body ?? {};
    const updatePayload: Record<string, unknown> = {
      user_id: user.id,
      status: status === 'offline' ? 'offline' : 'online',
      active_conversation_id: typeof activeConversationId === 'string' ? activeConversationId : null,
      last_seen_at: new Date().toISOString(),
    };

    if (typingInConversationId !== undefined) {
      updatePayload.typing_in_conversation_id =
        typeof typingInConversationId === 'string' ? typingInConversationId : null;
      updatePayload.typing_updated_at = typingInConversationId ? new Date().toISOString() : null;
    }

    const { error } = await admin
      .from('user_presence')
      .upsert(updatePayload, { onConflict: 'user_id' });

    if (error) return res.status(500).json({ error: 'Unable to update presence.' });
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'GET') {
    const rawIds = typeof req.query.peerIds === 'string' ? req.query.peerIds : '';
    const peerIds = rawIds.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);
    if (peerIds.length === 0) return res.status(200).json({ presences: [] });

    const { data, error } = await admin
      .from('user_presence')
      .select('user_id, status, last_seen_at, typing_in_conversation_id, typing_updated_at')
      .in('user_id', peerIds);

    if (error) return res.status(500).json({ error: 'Unable to fetch presences.' });

    const now = Date.now();
    const presences = (data ?? []).map((p) => {
      const lastSeenMs = p.last_seen_at ? new Date(p.last_seen_at).getTime() : 0;
      const isOnline = p.status === 'online' && now - lastSeenMs < 40_000;
      const typingMs = p.typing_updated_at ? new Date(p.typing_updated_at).getTime() : 0;
      const typingIn = p.typing_in_conversation_id && now - typingMs < 4000
        ? p.typing_in_conversation_id
        : null;
      return {
        user_id: p.user_id,
        status: isOnline ? 'online' : 'offline',
        last_seen_at: p.last_seen_at,
        typing_in_conversation_id: typingIn,
      };
    });

    return res.status(200).json({ presences });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

