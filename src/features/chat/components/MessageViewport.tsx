import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Loader2,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { getSignedAttachmentUrl } from '@/features/attachments/api/storageApi';
import { AttachmentPreviewModal } from '@/features/attachments/components/AttachmentPreviewModal';
import { formatDateDivider, formatFileSize, formatMessageTime } from '@/shared/lib/formatters';
import { isImageMime } from '@/shared/lib/validators';
import type { ChatMessage, ConversationPreview, MessageAttachment, MessageDeliveryStatus } from '@/shared/types/domain';
import { MessageComposer } from './MessageComposer';
import { TypingIndicator } from './TypingIndicator';

function resolveMessageStatus(msg: ChatMessage, peerId: string): MessageDeliveryStatus {
  if (msg.local_status === 'sending' || msg.local_status === 'failed') {
    return msg.local_status;
  }
  const peerReceipt = msg.receipts?.find((r) => r.recipient_id === peerId);
  if (peerReceipt?.read_at) return 'read';
  if (peerReceipt?.delivered_at) return 'delivered';
  return 'sent';
}

function SignedAttachmentView({
  attachment,
  isOwn,
  onOpenImage,
}: {
  attachment: MessageAttachment;
  isOwn: boolean;
  onOpenImage: (url: string, name: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(attachment.local_preview_url ?? null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (attachment.local_preview_url || !attachment.storage_path) return;
    let active = true;
    getSignedAttachmentUrl(attachment.storage_path)
      .then((signed) => {
        if (active) setUrl(signed);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attachment.local_preview_url, attachment.storage_path]);

  if (isImageMime(attachment.mime_type)) {
    return (
      <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-black/20">
        {url ? (
          <button
            type="button"
            onClick={() => onOpenImage(url, attachment.file_name)}
            className="block max-w-full focus:outline-none"
          >
            <img
              src={url}
              alt={attachment.file_name}
              className="max-h-64 max-w-full rounded-xl object-cover transition-opacity hover:opacity-90"
            />
          </button>
        ) : (
          <div className="flex h-36 w-52 items-center justify-center text-[11px] text-[var(--text-muted)]">
            {error ? 'Image unavailable' : 'Loading image…'}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 ${
        isOwn
          ? 'border-black/15 bg-black/10 text-[var(--btn-primary-text)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
      }`}
    >
      <FileText className="h-4 w-4 shrink-0 opacity-80" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-medium">{attachment.file_name}</p>
        <p className="text-[10px] opacity-70">{formatFileSize(attachment.file_size)}</p>
      </div>
      {url && (
        <a
          href={url}
          download={attachment.file_name}
          target="_blank"
          rel="noreferrer"
          aria-label={`Download ${attachment.file_name}`}
          className="rounded-md p-1 opacity-80 transition-opacity hover:opacity-100"
        >
          <Download className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );
}

export function MessageViewport({
  conversation,
  currentUserId,
  messages,
  loading,
  loadingOlder,
  hasMore,
  error,
  peerTyping,
  onSendMessage,
  onRetryMessage,
  onDiscardMessage,
  onLoadOlder,
  onTyping,
  onStopTyping,
}: {
  conversation: ConversationPreview;
  currentUserId: string;
  messages: ChatMessage[];
  loading: boolean;
  loadingOlder: boolean;
  hasMore: boolean;
  error: string | null;
  peerTyping: boolean;
  onSendMessage: (text: string, files: File[]) => Promise<void>;
  onRetryMessage: (clientMessageId: string) => Promise<void>;
  onDiscardMessage: (clientMessageId: string) => Promise<void>;
  onLoadOlder: () => Promise<void>;
  onTyping: () => void;
  onStopTyping: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const prevFirstIdRef = useRef<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);

  // Preserve scroll position when older messages are prepended; auto-scroll on new bottom messages
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || messages.length === 0) return;

    const firstId = messages[0]?.id ?? null;
    if (prevFirstIdRef.current && firstId !== prevFirstIdRef.current && prevScrollHeightRef.current > 0) {
      const diff = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop += diff;
    } else {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      const lastMsg = messages[messages.length - 1];
      if (nearBottom || lastMsg?.sender_id === currentUserId || !prevFirstIdRef.current) {
        el.scrollTop = el.scrollHeight;
      }
    }

    prevFirstIdRef.current = firstId;
    prevScrollHeightRef.current = el.scrollHeight;
  }, [messages, currentUserId]);

  const handleLoadOlder = async () => {
    if (scrollRef.current) {
      prevScrollHeightRef.current = scrollRef.current.scrollHeight;
    }
    await onLoadOlder();
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        {loading ? (
          <div className="mx-auto flex max-w-2xl flex-col gap-3" aria-label="Loading messages">
            <div className="h-9 w-48 animate-pulse rounded-2xl bg-[var(--bg-surface)]" />
            <div className="ml-auto h-9 w-56 animate-pulse rounded-2xl bg-[var(--bg-elevated)]" />
            <div className="h-9 w-40 animate-pulse rounded-2xl bg-[var(--bg-surface)]" />
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-xs text-[var(--text-secondary)]">{error}</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="animate-page-in flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <Lock className="h-4 w-4 text-[var(--text-muted)]" />
            </div>
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Conversation with @{conversation.peer_username}
            </p>
            <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-[var(--text-muted)]">
              Send a message, image, or document below to start.
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-2">
            {hasMore && (
              <div className="mb-3 flex justify-center">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void handleLoadOlder()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {loadingOlder && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>{loadingOlder ? 'Loading…' : 'Load older messages'}</span>
                </button>
              </div>
            )}

            {messages.map((msg, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showDivider =
                !prev ||
                new Date(prev.created_at).toDateString() !== new Date(msg.created_at).toDateString();
              const isOwn = msg.sender_id === currentUserId;

              return (
                <div key={msg.client_message_id || msg.id} className="space-y-2">
                  {showDivider && (
                    <div className="my-4 flex items-center justify-center">
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                        {formatDateDivider(msg.created_at)}
                      </span>
                    </div>
                  )}

                  <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`animate-message-in max-w-[82%] space-y-2 rounded-2xl px-3.5 py-2 text-xs leading-relaxed sm:max-w-[74%] ${
                        isOwn
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                          : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      }`}
                    >
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="space-y-1.5">
                          {msg.attachments.map((att) => (
                            <SignedAttachmentView
                              key={att.id}
                              attachment={att}
                              isOwn={isOwn}
                              onOpenImage={(url, name) => setLightbox({ url, name })}
                            />
                          ))}
                        </div>
                      )}

                      {msg.body && (
                        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                      )}

                      {msg.local_status === 'sending' && typeof msg.upload_progress === 'number' && msg.upload_progress < 100 && (
                        <div className="h-1 w-full overflow-hidden rounded-full bg-black/20">
                          <div
                            className="h-full bg-current transition-all duration-150"
                            style={{ width: `${msg.upload_progress}%` }}
                          />
                        </div>
                      )}

                      <div
                        className={`flex items-center justify-end gap-1 text-[10px] ${
                          isOwn ? 'opacity-75' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <span>{formatMessageTime(msg.created_at)}</span>
                        {isOwn && (() => {
                          const status = resolveMessageStatus(msg, conversation.peer_id);
                          if (status === 'sending') return <Clock aria-label="Sending" className="h-2.5 w-2.5 opacity-70" />;
                          if (status === 'failed') return <AlertCircle aria-label="Failed" className="h-2.5 w-2.5" />;
                          if (status === 'read') return <CheckCheck aria-label="Read" className="h-3 w-3 opacity-100" />;
                          if (status === 'delivered') return <CheckCheck aria-label="Delivered" className="h-3 w-3 opacity-55" />;
                          return <Check aria-label="Sent" className="h-2.5 w-2.5 opacity-65" />;
                        })()}
                      </div>
                    </div>

                    {isOwn && msg.local_status === 'failed' && (
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span>{msg.error_message || 'Failed to send'}</span>
                        <button
                          type="button"
                          onClick={() => void onRetryMessage(msg.client_message_id)}
                          className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] underline underline-offset-2"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Retry</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDiscardMessage(msg.client_message_id)}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          Discard
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {peerTyping && <TypingIndicator username={conversation.peer_username} />}
          </div>
        )}
      </div>

      <MessageComposer
        onSend={onSendMessage}
        onTyping={onTyping}
        onStopTyping={onStopTyping}
      />

      <AttachmentPreviewModal
        imageUrl={lightbox?.url ?? null}
        fileName={lightbox?.name ?? ''}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}
