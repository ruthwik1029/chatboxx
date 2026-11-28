import type { ChatMessage, MessageReceipt } from '@/shared/types/domain';

export interface MessageCursor {
  created_at: string;
  id: string;
}

export interface MessagesPage {
  messages: ChatMessage[];
  hasMore: boolean;
}

export interface IncrementalSyncResult {
  messages: ChatMessage[];
  receipts: Array<MessageReceipt & { message_id: string }>;
}

export interface AttachmentInsertInput {
  id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
}

export async function fetchMessagesPage({
  conversationId,
  cursor,
  limit = 40,
}: {
  conversationId: string;
  cursor?: MessageCursor;
  limit?: number;
}): Promise<MessagesPage> {
  const qs = new URLSearchParams({ conversationId, limit: String(limit) });
  if (cursor) {
    qs.set('cursorCreatedAt', cursor.created_at);
    qs.set('cursorId', cursor.id);
  }

  const res = await fetch(`/api/messages?${qs.toString()}`, { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load messages.');
  }

  return {
    messages: ((data.messages ?? []) as ChatMessage[]).map((m) => ({ ...m, local_status: 'sent' })),
    hasMore: Boolean(data.hasMore),
  };
}

export async function fetchIncrementalSync({
  conversationId,
  afterCreatedAt,
}: {
  conversationId: string;
  afterCreatedAt: string;
}): Promise<IncrementalSyncResult> {
  const qs = new URLSearchParams({ conversationId, after: afterCreatedAt });
  const res = await fetch(`/api/messages?${qs.toString()}`, { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to sync messages.');
  }

  return {
    messages: ((data.messages ?? []) as ChatMessage[]).map((m) => ({ ...m, local_status: 'sent' })),
    receipts: (data.receipts ?? []) as Array<MessageReceipt & { message_id: string }>,
  };
}

export async function persistMessage({
  id,
  conversationId,
  clientMessageId,
  body,
  attachments,
}: {
  id: string;
  conversationId: string;
  senderId?: string;
  clientMessageId: string;
  body: string | null;
  attachments: AttachmentInsertInput[];
}): Promise<ChatMessage> {
  const res = await fetch('/api/messages', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      conversationId,
      clientMessageId,
      body,
      attachments,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.message) {
    throw new Error(data.error || 'Failed to send message.');
  }

  return {
    ...(data.message as ChatMessage),
    local_status: 'sent',
  };
}

export async function ackMessagesDelivered(conversationId: string, messageIds: string[]): Promise<void> {
  if (messageIds.length === 0) return;
  await fetch('/api/messages', {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delivered', conversationId, messageIds }),
  });
}

export async function ackConversationRead(
  conversationId: string,
  upToCreatedAt: string,
  upToMessageId: string
): Promise<void> {
  await fetch('/api/messages', {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'read', conversationId, upToCreatedAt, upToMessageId }),
  });
}
