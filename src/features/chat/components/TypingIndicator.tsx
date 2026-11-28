export function TypingIndicator({ username }: { username: string }) {
  return (
    <div
      aria-live="polite"
      className="animate-page-in flex items-center gap-2 px-1 py-1 text-[11px] text-[var(--text-muted)]"
    >
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--text-secondary)] [animation-delay:0ms]" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--text-secondary)] [animation-delay:200ms]" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--text-secondary)] [animation-delay:400ms]" />
      </span>
      <span className="font-mono-id text-[10px]">@{username} is typing</span>
    </div>
  );
}

