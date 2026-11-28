import { Avatar } from '@/shared/components/Avatar';
import { formatConversationTime } from '@/shared/lib/formatters';
import type { ConversationPreview } from '@/shared/types/domain';

export function ConversationList({
  conversations,
  selectedId,
  loading,
  error,
  filterText,
  isUserOnline,
  onSelect,
  onRetry,
}: {
  conversations: ConversationPreview[];
  selectedId?: string;
  loading: boolean;
  error: string | null;
  filterText: string;
  isUserOnline?: (userId: string) => boolean;
  onSelect: (id: string) => void;
  onRetry: () => void;
}) {
  if (loading) {
    return (
      <div className="space-y-1.5 px-2 py-1" aria-label="Loading conversations">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3 rounded-lg px-2.5 py-2.5">
            <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-[var(--bg-elevated)]" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-24 animate-pulse rounded bg-[var(--bg-elevated)]" />
              <div className="h-2.5 w-36 animate-pulse rounded bg-[var(--bg-elevated)]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="px-4 py-8 text-center">
        <p className="text-xs text-[var(--text-secondary)]">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          Retry
        </button>
      </div>
    );
  }

  const normalizedFilter = filterText.trim().toLowerCase();
  const filtered = normalizedFilter
    ? conversations.filter(
        (c) =>
          c.peer_username.toLowerCase().includes(normalizedFilter) ||
          (c.peer_display_name && c.peer_display_name.toLowerCase().includes(normalizedFilter))
      )
    : conversations;

  if (filtered.length === 0) {
    return (
      <div className="flex h-48 flex-col items-center justify-center px-4 text-center">
        <p className="text-xs font-medium text-[var(--text-secondary)]">
          {normalizedFilter ? 'No matching conversations' : 'No conversations yet'}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
          {normalizedFilter ? 'Try a different username.' : 'Use + to find someone by username.'}
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-1 px-2 pb-3" role="list">
      {filtered.map((conv) => {
        const isActive = conv.id === selectedId;
        const timeLabel = formatConversationTime(conv.last_message_at ?? conv.created_at);

        return (
          <li key={conv.id}>
            <button
              type="button"
              onClick={() => onSelect(conv.id)}
              className={`group flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-all duration-150 ${
                isActive
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Avatar
                username={conv.peer_username}
                avatarUrl={conv.peer_avatar_url}
                size="md"
                showPresence
                isOnline={isUserOnline ? isUserOnline(conv.peer_id) : false}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {conv.peer_display_name || conv.peer_username}
                  </span>
                  <span className="shrink-0 text-[10px] text-[var(--text-muted)]">{timeLabel}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    {conv.last_message_preview || `@${conv.peer_username}`}
                  </p>
                  {conv.unread_count > 0 && (
                    <span className="font-mono-id inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--btn-primary-bg)] px-1 text-[10px] font-medium text-[var(--btn-primary-text)]">
                      {conv.unread_count}
                    </span>
                  )}
                </div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

