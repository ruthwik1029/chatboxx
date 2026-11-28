import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUserSession, verifySameOrigin } from '../server/auth.js';
import { getSupabaseAdmin } from '../server/supabaseAdmin.js';

async function verifyParticipant(conversationId: string, userId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from('conversation_participants')
    .select('id')
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .maybeSingle();
  return Boolean(data);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  const user = await requireUserSession(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const admin = getSupabaseAdmin();

  if (req.method === 'GET') {
    const conversationId = typeof req.query.conversationId === 'string' ? req.query.conversationId : '';
    if (!conversationId || !(await verifyParticipant(conversationId, user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const after = typeof req.query.after === 'string' ? req.query.after : null;
    const cursorCreatedAt = typeof req.query.cursorCreatedAt === 'string' ? req.query.cursorCreatedAt : null;
    const cursorId = typeof req.query.cursorId === 'string' ? req.query.cursorId : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 40, 1), 100);

    // Incremental sync for polling (~1-2s)
    if (after) {
      const [{ data: msgs, error }, { data: receipts }] = await Promise.all([
        admin
          .from('messages')
          .select(
            'id, conversation_id, sender_id, client_message_id, message_type, body, has_attachments, created_at, deleted_at, attachments:message_attachments(id, message_id, conversation_id, uploader_id, storage_path, file_name, mime_type, file_size, width, height, created_at), receipts:message_receipts(recipient_id, delivered_at, read_at)'
          )
          .eq('conversation_id', conversationId)
          .is('deleted_at', null)
          .gt('created_at', after)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .limit(100),
        admin
          .from('message_receipts')
          .select('message_id, recipient_id, delivered_at, read_at')
          .eq('conversation_id', conversationId)
          .gte('updated_at', after),
      ]);

      if (error) return res.status(500).json({ error: 'Unable to sync messages.' });
      return res.status(200).json({ messages: msgs ?? [], receipts: receipts ?? [] });
    }

    // Initial or cursor-based older page
    let query = admin
      .from('messages')
      .select(
        'id, conversation_id, sender_id, client_message_id, message_type, body, has_attachments, created_at, deleted_at, attachments:message_attachments(id, message_id, conversation_id, uploader_id, storage_path, file_name, mime_type, file_size, width, height, created_at), receipts:message_receipts(recipient_id, delivered_at, read_at)'
      )
      .eq('conversation_id', conversationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit + 1);

    if (cursorCreatedAt && cursorId) {
      query = query.or(
        `created_at.lt.${cursorCreatedAt},and(created_at.eq.${cursorCreatedAt},id.lt.${cursorId})`
      );
    }

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: 'Unable to load messages.' });

    const rows = data ?? [];
    const hasMore = rows.length > limit;
    const pageRows = (hasMore ? rows.slice(0, limit) : rows).reverse();

    return res.status(200).json({ messages: pageRows, hasMore });
  }

  if (req.method === 'POST') {
    const { id, conversationId, clientMessageId, body, attachments } = req.body ?? {};
    if (
      typeof id !== 'string' ||
      typeof conversationId !== 'string' ||
      typeof clientMessageId !== 'string'
    ) {
      return res.status(400).json({ error: 'Invalid message payload.' });
    }

    if (!(await verifyParticipant(conversationId, user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const cleanBody = typeof body === 'string' && body.trim() ? body.trim().slice(0, 4000) : null;
    const attList = Array.isArray(attachments) ? attachments : [];
    const hasAttachments = attList.length > 0;
    if (!cleanBody && !hasAttachments) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const messageType = cleanBody && hasAttachments ? 'mixed' : hasAttachments ? 'attachment' : 'text';

    const { data: msgData, error: msgErr } = await admin
      .from('messages')
      .upsert(
        {
          id,
          conversation_id: conversationId,
          sender_id: user.id,
          client_message_id: clientMessageId,
          message_type: messageType,
          body: cleanBody,
          has_attachments: hasAttachments,
        },
        { onConflict: 'sender_id,client_message_id' }
      )
      .select('id, conversation_id, sender_id, client_message_id, message_type, body, has_attachments, created_at, deleted_at')
      .single();

    if (msgErr || !msgData) {
      return res.status(500).json({ error: 'Unable to send message.' });
    }

    let savedAttachments: unknown[] = [];
    if (hasAttachments) {
      const rows = attList.map((att: Record<string, unknown>) => ({
        id: att.id,
        message_id: msgData.id,
        conversation_id: conversationId,
        uploader_id: user.id,
        storage_path: att.storage_path,
        file_name: att.file_name,
        mime_type: att.mime_type,
        file_size: att.file_size,
        width: att.width ?? null,
        height: att.height ?? null,
      }));

      const { data: attData, error: attErr } = await admin
        .from('message_attachments')
        .upsert(rows, { onConflict: 'storage_path' })
        .select('id, message_id, conversation_id, uploader_id, storage_path, file_name, mime_type, file_size, width, height, created_at');

      if (attErr) return res.status(500).json({ error: 'Unable to save attachment metadata.' });
      savedAttachments = attData ?? [];
    }

    return res.status(201).json({
      message: { ...msgData, attachments: savedAttachments, receipts: [] },
    });
  }

  if (req.method === 'PATCH') {
    const { action, conversationId, messageIds, upToCreatedAt, upToMessageId } = req.body ?? {};
    if (typeof conversationId !== 'string' || !(await verifyParticipant(conversationId, user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (action === 'delivered' && Array.isArray(messageIds) && messageIds.length > 0) {
      await admin.rpc('server_ack_delivered', {
        p_user_id: user.id,
        p_conversation_id: conversationId,
        p_message_ids: messageIds,
      });
      return res.status(200).json({ ok: true });
    }

    if (action === 'read' && typeof upToCreatedAt === 'string' && typeof upToMessageId === 'string') {
      await admin.rpc('server_ack_read', {
        p_user_id: user.id,
        p_conversation_id: conversationId,
        p_up_to_created_at: upToCreatedAt,
        p_up_to_message_id: upToMessageId,
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Invalid receipt action.' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
