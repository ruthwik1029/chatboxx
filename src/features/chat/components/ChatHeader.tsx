import { ArrowLeft } from 'lucide-react';
import { Avatar } from '@/shared/components/Avatar';
import { ThemeToggle } from '@/shared/components/ThemeToggle';
import { formatLastSeen } from '@/shared/lib/formatters';
import type { ConversationPreview } from '@/shared/types/domain';

export function ChatHeader({
  conversation,
  isOnline,
  lastSeenAt,
  isTyping,
  zenMode,
  onExitZen,
  onMobileBack,
}: {
  conversation: ConversationPreview;
  isOnline: boolean;
  lastSeenAt: string | null;
  isTyping: boolean;
  zenMode: boolean;
  onExitZen: () => void;
  onMobileBack: () => void;
}) {
  const statusText = isTyping
    ? 'typing…'
    : isOnline
      ? 'Online'
      : formatLastSeen(lastSeenAt);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onMobileBack}
          aria-label="Back to conversations"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <Avatar
          username={conversation.peer_username}
          avatarUrl={conversation.peer_avatar_url}
          size="sm"
          showPresence
          isOnline={isOnline}
        />

        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
            {conversation.peer_display_name || conversation.peer_username}
          </p>
          <p
            className={`font-mono-id truncate text-[10px] transition-colors ${
              isTyping || isOnline ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]'
            }`}
          >
            @{conversation.peer_username} · {statusText}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {zenMode && (
          <button
            type="button"
            onClick={onExitZen}
            className="font-mono-id hidden rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] md:inline-flex"
          >
            Exit Zen (Ctrl+.)
          </button>
        )}
        <ThemeToggle compact />
      </div>
    </header>
  );
}
