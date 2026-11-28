export function Avatar({
  username,
  avatarUrl,
  size = 'md',
  isOnline,
  showPresence = false,
}: {
  username: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  isOnline?: boolean;
  showPresence?: boolean;
}) {
  const dims =
    size === 'sm' ? 'h-8 w-8 text-[11px]' : size === 'lg' ? 'h-11 w-11 text-sm' : 'h-9 w-9 text-xs';
  const initials = username.slice(0, 2).toUpperCase();

  return (
    <div className="relative inline-flex shrink-0">
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={username}
          className={`${dims} rounded-full border border-[var(--border-strong)] object-cover grayscale`}
        />
      ) : (
        <span
          className={`${dims} font-mono-id flex items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]`}
        >
          {initials}
        </span>
      )}
      {showPresence && (
        <span
          aria-label={isOnline ? 'Online' : 'Offline'}
          title={isOnline ? 'Online' : 'Offline'}
          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-surface)] transition-colors duration-200 ${
            isOnline ? 'bg-[var(--text-primary)]' : 'bg-[var(--border-strong)]'
          }`}
        />
      )}
    </div>
  );
}
