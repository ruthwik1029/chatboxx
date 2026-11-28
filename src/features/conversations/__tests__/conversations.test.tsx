import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NewChatModal } from '../components/NewChatModal';
import { ConversationList } from '../components/ConversationList';
import { ChatShell } from '@/features/chat/components/ChatShell';
import * as conversationsApi from '../api/conversationsApi';
import type { ConversationPreview } from '@/shared/types/domain';

vi.mock('@/shared/lib/supabase', () => {
  const channelMock = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
  };
  return {
    supabase: {
      channel: vi.fn(() => channelMock),
      removeChannel: vi.fn(),
    },
  };
});

vi.mock('@/features/chat/hooks/useMessages', () => ({
  useMessages: () => ({
    messages: [],
    loading: false,
    loadingOlder: false,
    hasMore: false,
    error: null,
    sendMessage: vi.fn(),
    retryMessage: vi.fn(),
    discardFailedMessage: vi.fn(),
    loadOlder: vi.fn(),
  }),
}));

vi.mock('@/features/presence/hooks/usePresence', () => ({
  usePresence: () => ({
    isUserOnline: () => false,
    getLastSeen: () => null,
    isPeerTypingIn: () => false,
  }),
}));

vi.mock('@/features/chat/hooks/useTyping', () => ({
  useTyping: () => ({
    peerTyping: false,
    notifyTyping: vi.fn(),
    stopTyping: vi.fn(),
  }),
}));

vi.mock('@/features/notifications/hooks/usePushNotifications', () => ({
  usePushNotifications: () => ({
    supported: true,
    permission: 'default',
    isSubscribed: false,
    loading: false,
    error: null,
    enableNotifications: vi.fn(),
    disableNotifications: vi.fn(),
  }),
}));

vi.mock('../api/conversationsApi', () => ({
  searchUserByUsername: vi.fn(),
  getOrCreateDirectConversation: vi.fn(),
  fetchMyConversations: vi.fn(),
}));

vi.mock('@/app/providers/AuthProvider', () => ({
  useAuth: () => ({
    profile: {
      id: 'user-self',
      user_id: 'alice',
      role: 'user',
      preferred_theme: 'dark',
      display_name: 'Alice',
      avatar_url: null,
      created_at: '2026-11-28T00:00:00Z',
    },
    isAdmin: false,
    isAuthenticated: true,
    loading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('@/app/providers/BrandingProvider', () => ({
  useBranding: () => ({
    branding: {
      app_name: 'LOOP CHAT',
      welcome_title: 'LOOP CHAT',
      welcome_subtitle: 'Private, minimal, real-time messaging.',
      default_theme: 'dark',
      primary_color: '#FAFAFA',
      accent_color: '#D4D4D8',
      bg_color: '#050505',
      surface_color: '#0C0C0E',
    },
    loading: false,
    refreshBranding: vi.fn(),
  }),
}));

describe('Phase 03: User discovery, direct conversations & chat interface', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('excludes own account during username search (case-insensitive)', async () => {
    render(
      <NewChatModal
        open
        currentUsername="alice"
        onClose={vi.fn()}
        onConversationOpened={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/search username/i), { target: { value: 'ALICE' } });
    fireEvent.click(screen.getByRole('button', { name: /find/i }));

    expect(await screen.findByText(/cannot start a conversation with your own account/i)).toBeInTheDocument();
    expect(conversationsApi.searchUserByUsername).not.toHaveBeenCalled();
  });

  it('shows clean no-results state when username is not found', async () => {
    vi.mocked(conversationsApi.searchUserByUsername).mockResolvedValue(null);

    render(
      <NewChatModal
        open
        currentUsername="alice"
        onClose={vi.fn()}
        onConversationOpened={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/search username/i), { target: { value: 'unknown_user' } });
    fireEvent.click(screen.getByRole('button', { name: /find/i }));

    expect(await screen.findByText(/no user found with that exact username/i)).toBeInTheDocument();
  });

  it('finds a user case-insensitively and opens/reuses a direct conversation', async () => {
    vi.mocked(conversationsApi.searchUserByUsername).mockResolvedValue({
      id: 'user-bob',
      user_id: 'Bob_99',
      display_name: 'Bob',
      avatar_url: null,
    });
    vi.mocked(conversationsApi.getOrCreateDirectConversation).mockResolvedValue('conv-existing-1');

    const onOpened = vi.fn();
    render(
      <NewChatModal
        open
        currentUsername="alice"
        onClose={vi.fn()}
        onConversationOpened={onOpened}
      />
    );

    fireEvent.change(screen.getByLabelText(/search username/i), { target: { value: 'bob_99' } });
    fireEvent.click(screen.getByRole('button', { name: /find/i }));

    expect(await screen.findByText('@Bob_99')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /message/i }));

    await waitFor(() => {
      expect(conversationsApi.getOrCreateDirectConversation).toHaveBeenCalledWith('user-bob');
      expect(onOpened).toHaveBeenCalledWith('conv-existing-1');
    });
  });

  it('renders conversation list with previews and unread count', () => {
    const convs: ConversationPreview[] = [
      {
        id: 'c1',
        peer_id: 'u2',
        peer_username: 'bob',
        peer_display_name: 'Bob',
        peer_avatar_url: null,
        last_message_preview: 'Hey there',
        last_message_at: '2026-11-28T10:00:00Z',
        unread_count: 3,
        created_at: '2026-11-28T09:00:00Z',
      },
    ];

    render(
      <ConversationList
        conversations={convs}
        loading={false}
        error={null}
        filterText=""
        onSelect={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('Hey there')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows unavailable state for unauthorized or non-existent conversation ID', async () => {
    vi.mocked(conversationsApi.fetchMyConversations).mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/chat/unauthorized-conv-id']}>
        <Routes>
          <Route path="/chat" element={<ChatShell />} />
          <Route path="/chat/:conversationId" element={<ChatShell />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText(/conversation unavailable/i)).toBeInTheDocument();
  });

  it('renders chat header with back navigation when conversation is selected', async () => {
    vi.mocked(conversationsApi.fetchMyConversations).mockResolvedValue([
      {
        id: 'conv-1',
        peer_id: 'u2',
        peer_username: 'bob',
        peer_display_name: 'Bob',
        peer_avatar_url: null,
        last_message_preview: null,
        last_message_at: null,
        unread_count: 0,
        created_at: '2026-11-28T09:00:00Z',
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/chat/conv-1']}>
        <Routes>
          <Route path="/chat" element={<ChatShell />} />
          <Route path="/chat/:conversationId" element={<ChatShell />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText(/conversation with @bob/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back to conversations/i })).toBeInTheDocument();
  });
});

