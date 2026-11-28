import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUserSession, verifySameOrigin } from '../server/auth.js';
import { getSupabaseAdmin } from '../server/supabaseAdmin.js';

const BUCKET = 'chat-attachments';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_DOC_BYTES = 25 * 1024 * 1024;
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  const user = await requireUserSession(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const admin = getSupabaseAdmin();

  if (req.method === 'GET') {
    const storagePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!storagePath || storagePath.includes('..')) {
      return res.status(400).json({ error: 'Invalid attachment path.' });
    }
    const conversationId = storagePath.split('/')[0];
    if (!conversationId) return res.status(400).json({ error: 'Invalid attachment path.' });

    const { data: part } = await admin
      .from('conversation_participants')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!part) return res.status(403).json({ error: 'Forbidden' });

    const { data: attRecord } = await admin
      .from('message_attachments')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('storage_path', storagePath)
      .maybeSingle();

    if (!attRecord) return res.status(404).json({ error: 'Attachment not found.' });

    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(storagePath, 300);
    if (error || !data?.signedUrl) {
      return res.status(500).json({ error: 'Unable to authorize attachment access.' });
    }
    return res.status(200).json({ signedUrl: data.signedUrl });
  }

  if (req.method === 'POST') {
    const { action, conversationId, storagePath, mimeType, fileSize } = req.body ?? {};

    if (action === 'delete' && typeof storagePath === 'string') {
      if (storagePath.includes('..')) return res.status(400).json({ error: 'Invalid path.' });
      const parts = storagePath.split('/');
      if (parts[1] !== user.id) return res.status(403).json({ error: 'Forbidden' });
      await admin.storage.from(BUCKET).remove([storagePath]);
      return res.status(200).json({ ok: true });
    }

    if (
      typeof conversationId !== 'string' ||
      typeof storagePath !== 'string' ||
      typeof mimeType !== 'string' ||
      typeof fileSize !== 'number'
    ) {
      return res.status(400).json({ error: 'Invalid upload request.' });
    }

    if (storagePath.includes('..') || !storagePath.startsWith(`${conversationId}/${user.id}/`)) {
      return res.status(403).json({ error: 'Forbidden: invalid upload path.' });
    }

    const mime = mimeType.toLowerCase();
    if (IMAGE_MIMES.has(mime)) {
      if (fileSize <= 0 || fileSize > MAX_IMAGE_BYTES) {
        return res.status(400).json({ error: 'Image exceeds 10 MB limit.' });
      }
    } else if (DOC_MIMES.has(mime)) {
      if (fileSize <= 0 || fileSize > MAX_DOC_BYTES) {
        return res.status(400).json({ error: 'Document exceeds 25 MB limit.' });
      }
    } else {
      return res.status(400).json({ error: 'Unsupported file type.' });
    }

    const { data: part } = await admin
      .from('conversation_participants')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!part) return res.status(403).json({ error: 'Forbidden' });

    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
    if (error || !data?.signedUrl) {
      return res.status(500).json({ error: 'Unable to create upload URL.' });
    }

    return res.status(200).json({ signedUrl: data.signedUrl });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

