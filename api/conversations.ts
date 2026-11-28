import type { VercelRequest, VercelResponse } from '@vercel/node';
import { normalizeUsername, requireUserSession, verifySameOrigin } from '../server/auth.js';
import { getSupabaseAdmin } from '../server/supabaseAdmin.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  const user = await requireUserSession(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const admin = getSupabaseAdmin();

  if (req.method === 'GET') {
    const search = typeof req.query.search === 'string' ? normalizeUsername(req.query.search) : '';

    // Exact case-insensitive username search (excludes self & suspended users)
    if (search) {
      const { data, error } = await admin
        .from('profiles')
        .select('id, user_id, display_name, avatar_url')
        .eq('user_id_lower', search.toLowerCase())
        .neq('id', user.id)
        .is('deleted_at', null)
        .limit(1)
        .maybeSingle();

      if (error) return res.status(500).json({ error: 'Unable to search users.' });
      return res.status(200).json({ user: data ?? null });
    }

    // List user's conversations sorted by latest activity
    const { data: memberships, error: memErr } = await admin
      .from('conversation_participants')
      .select('conversation_id, unread_count')
      .eq('user_id', user.id);

    if (memErr) return res.status(500).json({ error: 'Unable to load conversations.' });
    if (!memberships || memberships.length === 0) {
      return res.status(200).json({ conversations: [] });
    }

    const convIds = memberships.map((m) => m.conversation_id);
    const unreadMap = new Map(memberships.map((m) => [m.conversation_id, m.unread_count]));

    const [{ data: convRows }, { data: peerParts }] = await Promise.all([
      admin
        .from('conversations')
        .select('id, last_message_preview, last_message_at, created_at')
        .in('id', convIds),
      admin
        .from('conversation_participants')
        .select('conversation_id, user_id, profiles:user_id(id, user_id, display_name, avatar_url)')
        .in('conversation_id', convIds)
        .neq('user_id', user.id),
    ]);

    const peerMap = new Map<string, { id: string; user_id: string; display_name: string | null; avatar_url: string | null }>();
    for (const p of peerParts ?? []) {
      const prof = Array.isArray(p.profiles) ? p.profiles[0] : p.profiles;
      if (prof) {
        peerMap.set(p.conversation_id, prof);
      }
    }

    const conversations = (convRows ?? [])
      .map((c) => {
        const peer = peerMap.get(c.id);
        if (!peer) return null;
        return {
          id: c.id,
          peer_id: peer.id,
          peer_username: peer.user_id,
          peer_display_name: peer.display_name,
          peer_avatar_url: peer.avatar_url,
          last_message_preview: c.last_message_preview,
          last_message_at: c.last_message_at,
          unread_count: unreadMap.get(c.id) ?? 0,
          created_at: c.created_at,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        const ta = new Date(a.last_message_at ?? a.created_at).getTime();
        const tb = new Date(b.last_message_at ?? b.created_at).getTime();
        return tb - ta;
      });

    return res.status(200).json({ conversations });
  }

  if (req.method === 'POST') {
    const targetUserId = req.body?.targetUserId;
    if (typeof targetUserId !== 'string' || !targetUserId || targetUserId === user.id) {
      return res.status(400).json({ error: 'Invalid target user.' });
    }

    const { data: target } = await admin
      .from('profiles')
      .select('id')
      .eq('id', targetUserId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!target) {
      return res.status(404).json({ error: 'Target user not found.' });
    }

    const { data: convId, error } = await admin.rpc('server_get_or_create_conversation', {
      p_caller_id: user.id,
      p_target_user_id: targetUserId,
    });

    if (error || !convId) {
      return res.status(500).json({ error: 'Unable to create conversation.' });
    }

    return res.status(200).json({ conversationId: convId });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

