import { Bell, BellOff, Loader2, Share, X } from 'lucide-react';
import { isIosSafariNotInstalled } from '../api/pushApi';
import type { NotificationPermissionState } from '../hooks/usePushNotifications';

export function NotificationSettingsModal({
  open,
  supported,
  permission,
  isSubscribed,
  loading,
  error,
  onEnable,
  onDisable,
  onClose,
}: {
  open: boolean;
  supported: boolean;
  permission: NotificationPermissionState;
  isSubscribed: boolean;
  loading: boolean;
  error: string | null;
  onEnable: () => Promise<void>;
  onDisable: () => Promise<void>;
  onClose: () => void;
}) {
  if (!open) return null;

  const needsIosInstall = isIosSafariNotInstalled();

  const statusLabel = !supported
    ? needsIosInstall
      ? 'Install to Home Screen required'
      : 'Unsupported in this browser'
    : permission === 'denied'
      ? 'Blocked in browser settings'
      : isSubscribed
        ? 'Active on this device'
        : 'Disabled';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notification settings"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isSubscribed ? (
              <Bell className="h-4 w-4 text-[var(--text-primary)]" />
            ) : (
              <BellOff className="h-4 w-4 text-[var(--text-muted)]" />
            )}
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Notifications</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notification settings"
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          Receive quiet background alerts when new messages arrive while you are away from a conversation.
        </p>

        <div className="mt-4 flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <div>
            <p className="text-xs font-medium text-[var(--text-primary)]">Browser push</p>
            <p className="font-mono-id text-[10px] text-[var(--text-muted)]">{statusLabel}</p>
          </div>

          {supported && permission !== 'denied' && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void (isSubscribed ? onDisable() : onEnable())}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.98] disabled:opacity-60 ${
                isSubscribed
                  ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]'
              }`}
            >
              {loading && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>{isSubscribed ? 'Disable' : 'Enable'}</span>
            </button>
          )}
        </div>

        {needsIosInstall && (
          <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            <p className="font-medium text-[var(--text-primary)]">iPhone / iPad Setup (iOS 16.4+)</p>
            <ol className="mt-1.5 list-inside list-decimal space-y-1">
              <li className="flex items-center gap-1">
                Tap the <Share className="inline h-3 w-3" /> Share button in Safari.
              </li>
              <li>Select &ldquo;Add to Home Screen&rdquo;.</li>
              <li>Open the installed app from your Home Screen and tap Enable.</li>
            </ol>
          </div>
        )}

        {permission === 'denied' && (
          <p className="mt-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
            Notifications are blocked by your browser. In-app unread indicators remain active. Allow notifications in your browser settings and reload to enable push.
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="animate-page-in mt-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
