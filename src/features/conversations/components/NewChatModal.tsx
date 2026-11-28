import { useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, Search, UserX, X } from 'lucide-react';
import { Avatar } from '@/shared/components/Avatar';
import { getOrCreateDirectConversation } from '../api/conversationsApi';
import { useUserSearch } from '../hooks/useUserSearch';

export function NewChatModal({
  open,
  currentUsername,
  onClose,
  onConversationOpened,
}: {
  open: boolean;
  currentUsername?: string;
  onClose: () => void;
  onConversationOpened: (conversationId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const { result, searched, isSelfQuery, loading, error, search, reset } = useUserSearch(currentUsername);

  if (!open) return null;

  const handleClose = () => {
    setQuery('');
    setCreateError(null);
    reset();
    onClose();
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    await search(query);
  };

  const handleStartChat = async () => {
    if (!result) return;
    setCreating(true);
    setCreateError(null);
    try {
      const conversationId = await getOrCreateDirectConversation(result.id);
      handleClose();
      onConversationOpened(conversationId);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to start conversation.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Find user"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Start conversation</h3>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Enter an exact username to message directly.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSearch} className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="exact_username"
              aria-label="Search username"
              className="font-mono-id w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pl-9 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 py-2 text-xs font-medium text-[var(--btn-primary-text)] transition-all hover:bg-[var(--btn-primary-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Find'}
          </button>
        </form>

        {(error || createError) && (
          <div
            role="alert"
            className="animate-page-in mt-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            {error ?? createError}
          </div>
        )}

        {!loading && searched && isSelfQuery && (
          <div className="animate-page-in mt-4 flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 text-xs text-[var(--text-secondary)]">
            <UserX className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            <span>You cannot start a conversation with your own account.</span>
          </div>
        )}

        {!loading && searched && !isSelfQuery && !result && !error && (
          <div className="animate-page-in mt-4 flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 text-xs text-[var(--text-secondary)]">
            <UserX className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            <span>No user found with that exact username.</span>
          </div>
        )}

        {!loading && result && (
          <div className="animate-page-in mt-4 flex items-center justify-between rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar username={result.user_id} avatarUrl={result.avatar_url} size="md" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {result.display_name || result.user_id}
                </p>
                <p className="font-mono-id truncate text-[11px] text-[var(--text-muted)]">
                  @{result.user_id}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleStartChat}
              disabled={creating}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 py-1.5 text-xs font-medium text-[var(--btn-primary-text)] transition-all hover:bg-[var(--btn-primary-hover)] active:scale-[0.98] disabled:opacity-60"
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <span>Message</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

