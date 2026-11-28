import webpush from 'web-push';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { constantTimeEquals } from '../../server/auth.js';
import { getSupabaseAdmin } from '../../server/supabaseAdmin.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedSecret = process.env.WEBHOOK_SECRET;
  const providedSecret =
    (typeof req.headers['x-webhook-secret'] === 'string' ? req.headers['x-webhook-secret'] : '') ||
    (typeof req.headers.authorization === 'string'
      ? req.headers.authorization.replace(/^Bearer\s+/i, '')
      : '');

  if (!expectedSecret || !providedSecret || !constantTimeEquals(providedSecret, expectedSecret)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const vapidPublic = process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:admin@loopchat.app';
  if (!vapidPublic || !vapidPrivate) {
    return res.status(500).json({ error: 'VAPID keys not configured.' });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const record = req.body?.record ?? req.body;
  const messageId = record?.id;
  const conversationId = record?.conversation_id;
  const senderId = record?.sender_id;

  if (typeof messageId !== 'string' || typeof conversationId !== 'string' || typeof senderId !== 'string') {
    return res.status(400).json({ error: 'Invalid message webhook payload.' });
  }

  const admin = getSupabaseAdmin();

  const { data: participants } = await admin
    .from('conversation_participants')
    .select('user_id')
    .eq('conversation_id', conversationId);

  if (!participants || !participants.some((p) => p.user_id === senderId)) {
    return res.status(403).json({ error: 'Sender is not a conversation participant.' });
  }

  const recipient = participants.find((p) => p.user_id !== senderId);
  if (!recipient) {
    return res.status(200).json({ skipped: 'no_recipient' });
  }

  // Suppress notification if recipient is actively viewing this exact conversation
  const { data: presence } = await admin
    .from('user_presence')
    .select('status, active_conversation_id, last_seen_at')
    .eq('user_id', recipient.user_id)
    .maybeSingle();

  if (
    presence?.status === 'online' &&
    presence.active_conversation_id === conversationId &&
    presence.last_seen_at &&
    Date.now() - new Date(presence.last_seen_at).getTime() < 25_000
  ) {
    return res.status(200).json({ skipped: 'recipient_active_in_conversation' });
  }

  const [{ data: senderProfile }, { data: settings }, { data: subscriptions }] = await Promise.all([
    admin.from('profiles').select('user_id').eq('id', senderId).maybeSingle(),
    admin.from('app_settings').select('app_name').eq('id', 1).maybeSingle(),
    admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('user_id', recipient.user_id)
      .eq('is_active', true),
  ]);

  if (!subscriptions || subscriptions.length === 0) {
    return res.status(200).json({ skipped: 'no_active_subscriptions' });
  }

  const payload = JSON.stringify({
    title: settings?.app_name ?? 'LOOP CHAT',
    body: senderProfile?.user_id
      ? `New message from @${senderProfile.user_id}`
      : 'New message received',
    conversationId,
    messageId,
    tag: `conv-${conversationId}`,
  });

  let sent = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload
        );
        sent++;
        await admin
          .from('push_subscriptions')
          .update({ last_used_at: new Date().toISOString() })
          .eq('id', sub.id);
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await admin.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return res.status(200).json({ sent, pruned: expiredIds.length });
}

