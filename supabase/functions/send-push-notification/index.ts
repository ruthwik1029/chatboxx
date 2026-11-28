import webpush from 'npm:web-push@3.6.7';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const expectedSecret = Deno.env.get('DB_WEBHOOK_SECRET');
  const providedSecret = req.headers.get('x-webhook-secret') ?? '';
  if (!expectedSecret || !constantTimeEquals(providedSecret, expectedSecret)) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@loopchat.app';
  if (!vapidPublic || !vapidPrivate) {
    return jsonResponse({ error: 'VAPID credentials not configured' }, 500);
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  try {
    const payload = await req.json();
    const record = payload?.record ?? payload;
    const messageId = record?.id as string | undefined;
    const conversationId = record?.conversation_id as string | undefined;
    const senderId = record?.sender_id as string | undefined;

    if (!messageId || !conversationId || !senderId) {
      return jsonResponse({ error: 'Invalid webhook payload' }, 400);
    }

    const admin = getSupabaseAdmin();

    // Verify conversation membership & identify recipient (never notify sender)
    const { data: participants } = await admin
      .from('conversation_participants')
      .select('user_id')
      .eq('conversation_id', conversationId);

    if (!participants || !participants.some((p) => p.user_id === senderId)) {
      return jsonResponse({ error: 'Sender is not a conversation participant' }, 403);
    }

    const recipient = participants.find((p) => p.user_id !== senderId);
    if (!recipient) {
      return jsonResponse({ skipped: 'no_recipient' }, 200);
    }

    // Suppress push if recipient is actively viewing this exact conversation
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
      return jsonResponse({ skipped: 'recipient_active_in_conversation' }, 200);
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
      return jsonResponse({ skipped: 'no_active_subscriptions' }, 200);
    }

    const notificationPayload = JSON.stringify({
      title: settings?.app_name ?? 'LOOP CHAT',
      body: senderProfile?.user_id ? `New message from @${senderProfile.user_id}` : 'New message received',
      conversationId,
      messageId,
      tag: `conv-${conversationId}`,
    });

    let sentCount = 0;
    const expiredIds: string[] = [];

    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            notificationPayload
          );
          sentCount++;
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

    return jsonResponse({ sent: sentCount, pruned: expiredIds.length }, 200);
  } catch {
    return jsonResponse({ error: 'Unable to process push notification' }, 500);
  }
});

