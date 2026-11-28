import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useBranding } from '@/app/providers/BrandingProvider';
import { Avatar } from '@/shared/components/Avatar';
import { BrandMark } from '@/shared/components/BrandMark';
import { ThemeToggle } from '@/shared/components/ThemeToggle';
import { ConversationList } from '@/features/conversations/components/ConversationList';
import { NewChatModal } from '@/features/conversations/components/NewChatModal';
import { useConversations } from '@/features/conversations/hooks/useConversations';
import { NotificationSettingsModal } from '@/features/notifications/components/NotificationSettingsModal';
import { usePushNotifications } from '@/features/notifications/hooks/usePushNotifications';
import { usePresence } from '@/features/presence/hooks/usePresence';
import { useMessages } from '../hooks/useMessages';
import { useTyping } from '../hooks/useTyping';
import { ChatHeader } from './ChatHeader';
import { MessageViewport } from './MessageViewport';

export function ChatShell() {
  const { profile, isAdmin, logout } = useAuth();
  const { branding } = useBranding();
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();

  const { conversations, loading: convsLoading, error: convsError, reload } = useConversations(
    Boolean(profile),
    profile?.id
  );
  const { isUserOnline, getLastSeen, isPeerTypingIn } = usePresence({
    currentUserId: profile?.id,
    activeConversationId: conversationId,
    peerIds: conversations.map((c) => c.peer_id),
  });
  const activePeerId = conversationId
    ? conversations.find((c) => c.id === conversationId)?.peer_id
    : undefined;
  const { peerTyping, notifyTyping, stopTyping } = useTyping(
    conversationId,
    profile?.id,
    Boolean(conversationId && activePeerId && isPeerTypingIn(activePeerId, conversationId))
  );
  const {
    messages,
    loading: messagesLoading,
    loadingOlder,
    hasMore,
    error: messagesError,
    sendMessage,
    retryMessage,
    discardFailedMessage,
    loadOlder,
  } = useMessages(conversationId, profile?.id);

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);

  const push = usePushNotifications(profile?.id);
  const [pulseCount, setPulseCount] = useState(0);
  const [filterText, setFilterText] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '.') {
        e.preventDefault();
        setZenMode((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const username = profile?.user_id ?? 'user';
  const activeConversation = conversationId
    ? conversations.find((c) => c.id === conversationId) ?? null
    : null;

  const handleSelectConversation = (id: string) => {
    navigate(`/chat/${id}`);
  };

  const handleConversationOpened = async (id: string) => {
    await reload();
    navigate(`/chat/${id}`);
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Left Sidebar: full-width on mobile when no chat is selected, fixed w-72 on desktop */}
      <aside
        className={`flex h-full flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-200 ease-out ${
          conversationId ? 'hidden md:flex md:w-72' : 'w-full md:w-72'
        } ${zenMode ? 'md:-ml-72 md:opacity-0 md:pointer-events-none' : ''}`}
      >
        {/* Sidebar Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
          <BrandMark size="sm" />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNewChatModalOpen(true)}
              aria-label="New conversation"
              title="New conversation"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-all duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-95"
            >
              <Plus className="h-4 w-4" />
            </button>
            <div className="md:hidden">
              <ThemeToggle compact />
            </div>
          </div>
        </div>

        {/* Conversation Filter */}
        <div className="p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter conversations"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto">
          <ConversationList
            conversations={conversations}
            selectedId={conversationId}
            loading={convsLoading}
            error={convsError}
            filterText={filterText}
            isUserOnline={isUserOnline}
            onSelect={handleSelectConversation}
            onRetry={() => void reload()}
          />
        </div>

        {/* Profile Footer Menu */}
        <div ref={menuRef} className="relative border-t border-[var(--border-subtle)] p-2.5">
          {profileMenuOpen && (
            <div className="animate-modal-in absolute bottom-full left-2.5 right-2.5 mb-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-lg">
              <div className="border-b border-[var(--border-subtle)] px-2.5 py-2">
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {profile?.display_name || username}
                </p>
                <p className="font-mono-id truncate text-[11px] text-[var(--text-muted)]">
                  @{username} · {isAdmin ? 'Administrator' : 'Member'}
                </p>
              </div>

              <div className="flex items-center justify-between px-2.5 py-2">
                <span className="text-xs text-[var(--text-secondary)]">Appearance</span>
                <ThemeToggle />
              </div>

              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  setNotifModalOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Bell className="h-3.5 w-3.5" />
                  <span>Notifications</span>
                </span>
                <span className="font-mono-id text-[10px] text-[var(--text-muted)]">
                  {push.isSubscribed ? 'On' : 'Off'}
                </span>
              </button>

              {isAdmin && (
                <Link
                  to="/admin"
                  onClick={() => setProfileMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>Admin Dashboard</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => void logout()}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setProfileMenuOpen((prev) => !prev)}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-hover)]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar
                username={username}
                avatarUrl={profile?.avatar_url}
                size="sm"
                showPresence
                isOnline
              />
              <div className="min-w-0 text-left">
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {profile?.display_name || username}
                </p>
                <p className="font-mono-id truncate text-[10px] text-[var(--text-muted)]">@{username}</p>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 text-[var(--text-muted)] transition-transform duration-150 ${
                profileMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </aside>

      {/* Main Chat Canvas: hidden on mobile when no chat is selected */}
      <main
        className={`flex-1 flex-col bg-[var(--bg-canvas)] ${
          conversationId ? 'flex' : 'hidden md:flex'
        }`}
      >
        {activeConversation ? (
          <>
            <ChatHeader
              conversation={activeConversation}
              isOnline={isUserOnline(activeConversation.peer_id)}
              lastSeenAt={getLastSeen(activeConversation.peer_id)}
              isTyping={peerTyping}
              zenMode={zenMode}
              onExitZen={() => setZenMode(false)}
              onMobileBack={() => navigate('/chat')}
            />
            <MessageViewport
              conversation={activeConversation}
              currentUserId={profile?.id ?? ''}
              messages={messages}
              loading={messagesLoading}
              loadingOlder={loadingOlder}
              hasMore={hasMore}
              error={messagesError}
              peerTyping={peerTyping}
              onSendMessage={sendMessage}
              onRetryMessage={retryMessage}
              onDiscardMessage={discardFailedMessage}
              onLoadOlder={loadOlder}
              onTyping={notifyTyping}
              onStopTyping={stopTyping}
            />
          </>
        ) : conversationId && !convsLoading ? (
          <div className="animate-page-in flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <ShieldAlert className="h-5 w-5 text-[var(--text-muted)]" />
            </div>
            <h2 className="text-sm font-medium text-[var(--text-primary)]">Conversation unavailable</h2>
            <p className="mt-1 max-w-xs text-xs text-[var(--text-muted)]">
              This conversation does not exist or you do not have access to it.
            </p>
            <button
              type="button"
              onClick={() => navigate('/chat')}
              className="mt-5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Back to conversations
            </button>
          </div>
        ) : (
          <>
            <header className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
              <div>
                {zenMode && (
                  <button
                    type="button"
                    onClick={() => setZenMode(false)}
                    className="font-mono-id hidden rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] md:inline-flex"
                  >
                    Exit Zen (Ctrl+.)
                  </button>
                )}
              </div>
              <ThemeToggle compact />
            </header>

            <section className="animate-page-in flex flex-1 flex-col items-center justify-center px-6 text-center">
              <button
                type="button"
                onClick={() => setPulseCount((c) => c + 1)}
                aria-label="Loop Chat Emblem"
                className="group mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-300 hover:scale-105 hover:border-[var(--border-strong)] active:scale-95"
              >
                <MessageSquare className="h-6 w-6 text-[var(--text-secondary)] transition-transform duration-300 group-hover:rotate-6 group-hover:text-[var(--text-primary)]" />
              </button>

              <h2 className="text-base font-medium tracking-tight text-[var(--text-primary)]">
                {branding.welcome_title}
              </h2>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--text-secondary)]">
                {pulseCount >= 3
                  ? 'Quiet spaces make better conversations. Press Ctrl+. anytime for Zen mode.'
                  : branding.welcome_subtitle}
              </p>

              <button
                type="button"
                onClick={() => setNewChatModalOpen(true)}
                className="mt-6 inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-all duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Start a conversation</span>
              </button>
            </section>
          </>
        )}
      </main>

      <NewChatModal
        open={newChatModalOpen}
        currentUsername={profile?.user_id}
        onClose={() => setNewChatModalOpen(false)}
        onConversationOpened={(id) => void handleConversationOpened(id)}
      />

      <NotificationSettingsModal
        open={notifModalOpen}
        supported={push.supported}
        permission={push.permission}
        isSubscribed={push.isSubscribed}
        loading={push.loading}
        error={push.error}
        onEnable={push.enableNotifications}
        onDisable={push.disableNotifications}
        onClose={() => setNotifModalOpen(false)}
      />
    </div>
  );
}
