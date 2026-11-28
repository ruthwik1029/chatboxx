import { useCallback, useEffect, useRef, useState } from 'react';
import { usePageVisibility } from '@/shared/hooks/usePageVisibility';
import {
  buildAttachmentPath,
  deleteStorageObject,
  uploadAttachmentWithProgress,
} from '@/features/attachments/api/storageApi';
import {
  ackConversationRead,
  ackMessagesDelivered,
  fetchIncrementalSync,
  fetchMessagesPage,
  persistMessage,
  type AttachmentInsertInput,
} from '../api/messagesApi';
import type { ChatMessage, MessageAttachment, MessageReceipt } from '@/shared/types/domain';

interface PendingRetryPayload {
  body: string | null;
  files: File[];
  uploaded: AttachmentInsertInput[];
}

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byClientKey = new Map<string, ChatMessage>();

  for (const msg of existing) {
    byClientKey.set(msg.client_message_id || msg.id, msg);
  }

  for (const msg of incoming) {
    const key = msg.client_message_id || msg.id;
    const prev = byClientKey.get(key);
    if (prev) {
      byClientKey.set(key, {
        ...prev,
        ...msg,
        attachments: msg.attachments?.length ? msg.attachments : prev.attachments,
        receipts: msg.receipts?.length ? msg.receipts : prev.receipts,
        local_status: msg.local_status ?? 'sent',
      });
    } else {
      byClientKey.set(key, msg);
    }
  }

  return Array.from(byClientKey.values()).sort((a, b) => {
    const timeDiff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
  });
}

function applyReceiptUpdates(
  messages: ChatMessage[],
  receipts: Array<MessageReceipt & { message_id: string }>
): ChatMessage[] {
  if (receipts.length === 0) return messages;
  return messages.map((msg) => {
    const matching = receipts.filter((r) => r.message_id === msg.id);
    if (matching.length === 0) return msg;
    const nextReceipts = [...(msg.receipts ?? [])];
    for (const r of matching) {
      const idx = nextReceipts.findIndex((ex) => ex.recipient_id === r.recipient_id);
      if (idx >= 0) {
        nextReceipts[idx] = { ...nextReceipts[idx], ...r };
      } else {
        nextReceipts.push(r);
      }
    }
    return { ...msg, receipts: nextReceipts };
  });
}

export function useMessages(conversationId: string | undefined, currentUserId: string | undefined) {
  const isVisible = usePageVisibility();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(Boolean(conversationId));
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const retryPayloadsRef = useRef<Map<string, PendingRetryPayload>>(new Map());
  const latestTimestampRef = useRef<string>(new Date(0).toISOString());
  const lastAckedReadAtRef = useRef<string | null>(null);

  useEffect(() => {
    lastAckedReadAtRef.current = null;
    latestTimestampRef.current = new Date(0).toISOString();
  }, [conversationId]);

  useEffect(() => {
    const lastSent = [...messages]
      .reverse()
      .find((m) => m.local_status !== 'sending' && m.local_status !== 'failed');
    if (lastSent) {
      latestTimestampRef.current = lastSent.created_at;
    }
  }, [messages]);

  const acknowledgeDeliveredForList = useCallback(
    (list: ChatMessage[]) => {
      if (!conversationId || !currentUserId) return;
      const undeliveredIds = list
        .filter(
          (m) =>
            m.sender_id !== currentUserId &&
            !m.receipts?.some((r) => r.recipient_id === currentUserId && r.delivered_at)
        )
        .map((m) => m.id);
      if (undeliveredIds.length > 0) {
        void ackMessagesDelivered(conversationId, undeliveredIds);
      }
    },
    [conversationId, currentUserId]
  );

  // Automatic read acknowledgement strictly when conversation is open AND tab is visible
  useEffect(() => {
    if (!conversationId || !currentUserId || !isVisible || messages.length === 0) return;

    const unreadPeerMessages = messages.filter(
      (m) =>
        m.sender_id !== currentUserId &&
        m.local_status !== 'sending' &&
        !m.receipts?.some((r) => r.recipient_id === currentUserId && r.read_at)
    );

    if (unreadPeerMessages.length === 0) return;
    const latestUnread = unreadPeerMessages[unreadPeerMessages.length - 1];
    const ackKey = `${latestUnread.created_at}|${latestUnread.id}`;

    if (lastAckedReadAtRef.current === ackKey) return;
    lastAckedReadAtRef.current = ackKey;

    void ackConversationRead(conversationId, latestUnread.created_at, latestUnread.id);
  }, [conversationId, currentUserId, isVisible, messages]);

  const loadInitial = useCallback(async () => {
    if (!conversationId) {
      setMessages([]);
      setLoading(false);
      setHasMore(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const page = await fetchMessagesPage({ conversationId });
      setMessages(page.messages);
      setHasMore(page.hasMore);
      acknowledgeDeliveredForList(page.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load messages.');
    } finally {
      setLoading(false);
    }
  }, [conversationId, acknowledgeDeliveredForList]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const syncIncremental = useCallback(async () => {
    if (!conversationId) return;
    try {
      const sync = await fetchIncrementalSync({
        conversationId,
        afterCreatedAt: latestTimestampRef.current,
      });
      if (sync.messages.length > 0 || sync.receipts.length > 0) {
        setMessages((prev) => {
          const merged = sync.messages.length > 0 ? mergeMessages(prev, sync.messages) : prev;
          return applyReceiptUpdates(merged, sync.receipts);
        });
        if (sync.messages.length > 0) {
          acknowledgeDeliveredForList(sync.messages);
        }
      }
    } catch {
      // Retry on next poll tick
    }
  }, [conversationId, acknowledgeDeliveredForList]);

  // Authenticated 1.5s incremental polling when conversation is active and tab is visible
  useEffect(() => {
    if (!conversationId || !isVisible) return;

    const timer = window.setInterval(() => {
      void syncIncremental();
    }, 1500);

    const handleOnline = () => void syncIncremental();
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', handleOnline);
    };
  }, [conversationId, isVisible, syncIncremental]);

  const loadOlder = useCallback(async () => {
    if (!conversationId || loadingOlder || !hasMore || messages.length === 0) return;

    const oldest = messages[0];
    setLoadingOlder(true);
    try {
      const page = await fetchMessagesPage({
        conversationId,
        cursor: { created_at: oldest.created_at, id: oldest.id },
      });
      setMessages((prev) => mergeMessages(page.messages, prev));
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, hasMore, loadingOlder, messages]);

  const executeSend = useCallback(
    async (clientMessageId: string, messageId: string, body: string | null, files: File[]) => {
      if (!conversationId || !currentUserId) return;

      const uploaded: AttachmentInsertInput[] =
        retryPayloadsRef.current.get(clientMessageId)?.uploaded ?? [];

      try {
        for (let i = uploaded.length; i < files.length; i++) {
          const file = files[i];
          const attachmentId = crypto.randomUUID();
          const storagePath = buildAttachmentPath({
            conversationId,
            senderId: currentUserId,
            messageId,
            attachmentId,
            fileName: file.name,
          });

          await uploadAttachmentWithProgress({
            file,
            storagePath,
            onProgress: (pct) => {
              const overall = Math.round(((i + pct / 100) / files.length) * 100);
              setMessages((prev) =>
                prev.map((m) =>
                  m.client_message_id === clientMessageId ? { ...m, upload_progress: overall } : m
                )
              );
            },
          });

          uploaded.push({
            id: attachmentId,
            storage_path: storagePath,
            file_name: file.name,
            mime_type: file.type,
            file_size: file.size,
            width: null,
            height: null,
          });

          retryPayloadsRef.current.set(clientMessageId, { body, files, uploaded: [...uploaded] });
        }

        const saved = await persistMessage({
          id: messageId,
          conversationId,
          senderId: currentUserId,
          clientMessageId,
          body,
          attachments: uploaded,
        });

        retryPayloadsRef.current.delete(clientMessageId);
        setMessages((prev) => mergeMessages(prev, [saved]));
      } catch (err) {
        const msgText = err instanceof Error ? err.message : 'Failed to send message.';
        retryPayloadsRef.current.set(clientMessageId, { body, files, uploaded });
        setMessages((prev) =>
          prev.map((m) =>
            m.client_message_id === clientMessageId
              ? { ...m, local_status: 'failed', error_message: msgText }
              : m
          )
        );
      }
    },
    [conversationId, currentUserId]
  );

  const sendMessage = useCallback(
    async (text: string, files: File[] = []) => {
      if (!conversationId || !currentUserId) return;
      const cleanBody = text.trim() || null;
      if (!cleanBody && files.length === 0) return;

      const clientMessageId = crypto.randomUUID();
      const messageId = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      const optimisticAttachments: MessageAttachment[] = files.map((file, idx) => ({
        id: `optimistic-att-${idx}-${clientMessageId}`,
        message_id: messageId,
        conversation_id: conversationId,
        uploader_id: currentUserId,
        storage_path: '',
        file_name: file.name,
        mime_type: file.type,
        file_size: file.size,
        width: null,
        height: null,
        created_at: nowIso,
        local_preview_url: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      }));

      const optimistic: ChatMessage = {
        id: messageId,
        conversation_id: conversationId,
        sender_id: currentUserId,
        client_message_id: clientMessageId,
        message_type: cleanBody && files.length > 0 ? 'mixed' : files.length > 0 ? 'attachment' : 'text',
        body: cleanBody,
        has_attachments: files.length > 0,
        created_at: nowIso,
        attachments: optimisticAttachments,
        local_status: 'sending',
        upload_progress: files.length > 0 ? 0 : undefined,
      };

      retryPayloadsRef.current.set(clientMessageId, { body: cleanBody, files, uploaded: [] });
      setMessages((prev) => mergeMessages(prev, [optimistic]));

      await executeSend(clientMessageId, messageId, cleanBody, files);
    },
    [conversationId, currentUserId, executeSend]
  );

  const retryMessage = useCallback(
    async (clientMessageId: string) => {
      const payload = retryPayloadsRef.current.get(clientMessageId);
      const target = messages.find((m) => m.client_message_id === clientMessageId);
      if (!payload || !target) return;

      setMessages((prev) =>
        prev.map((m) =>
          m.client_message_id === clientMessageId
            ? { ...m, local_status: 'sending', error_message: undefined }
            : m
        )
      );

      await executeSend(clientMessageId, target.id, payload.body, payload.files);
    },
    [executeSend, messages]
  );

  const discardFailedMessage = useCallback(async (clientMessageId: string) => {
    const payload = retryPayloadsRef.current.get(clientMessageId);
    if (payload?.uploaded.length) {
      await Promise.allSettled(payload.uploaded.map((u) => deleteStorageObject(u.storage_path)));
    }
    retryPayloadsRef.current.delete(clientMessageId);
    setMessages((prev) => prev.filter((m) => m.client_message_id !== clientMessageId));
  }, []);

  return {
    messages,
    loading,
    loadingOlder,
    hasMore,
    error,
    sendMessage,
    retryMessage,
    discardFailedMessage,
    loadOlder,
  };
}
