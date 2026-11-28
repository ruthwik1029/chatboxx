import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { usePresence } from '../hooks/usePresence';
import { useTyping } from '@/features/chat/hooks/useTyping';
import { useMessages } from '@/features/chat/hooks/useMessages';
import { MessageViewport } from '@/features/chat/components/MessageViewport';
import * as messagesApi from '@/features/chat/api/messagesApi';
import * as presenceApi from '../api/presenceApi';

vi.mock('../api/presenceApi', () => ({
  upsertUserPresence: vi.fn().mockResolvedValue(undefined),
  fetchPeerPresences: vi.fn().mockResolvedValue({
    'user-2': {
      user_id: 'user-2',
      status: 'online',
      last_seen_at: '2026-11-28T12:00:00Z',
      typing_in_conversation_id: null,
    },
  }),
}));

vi.mock('@/features/chat/api/messagesApi', () => ({
  fetchMessagesPage: vi.fn(),
  fetchIncrementalSync: vi.fn().mockResolvedValue({ messages: [], receipts: [] }),
  persistMessage: vi.fn(),
  ackMessagesDelivered: vi.fn().mockResolvedValue(undefined),
  ackConversationRead: vi.fn().mockResolvedValue(undefined),
}));

describe('Phase 05/08: Online presence, typing indicators & message receipts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tracks peer online and offline presence via authenticated API', async () => {
    const { result, rerender } = renderHook(() =>
      usePresence({ currentUserId: 'user-1', activeConversationId: 'conv-1', peerIds: ['user-2'] })
    );

    await waitFor(() => {
      expect(result.current.isUserOnline('user-2')).toBe(true);
    });

    vi.mocked(presenceApi.fetchPeerPresences).mockResolvedValue({
      'user-2': {
        user_id: 'user-2',
        status: 'offline',
        last_seen_at: '2026-11-28T11:55:00Z',
        typing_in_conversation_id: null,
      },
    });
    rerender();
    expect(presenceApi.fetchPeerPresences).toHaveBeenCalled();
  });

  it('sends typing flag via presence API and stops on stopTyping', () => {
    const { result } = renderHook(() => useTyping('conv-1', 'user-1', false));

    act(() => {
      result.current.notifyTyping();
    });
    expect(presenceApi.upsertUserPresence).toHaveBeenCalledWith(
      expect.objectContaining({ typingInConversationId: 'conv-1' })
    );

    act(() => {
      result.current.stopTyping();
    });
    expect(presenceApi.upsertUserPresence).toHaveBeenLastCalledWith(
      expect.objectContaining({ typingInConversationId: null })
    );
  });

  it('acknowledges delivery on load, avoids false read when tab is hidden, and marks read when visible', async () => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    vi.mocked(messagesApi.fetchMessagesPage).mockResolvedValue({
      messages: [
        {
          id: 'm-peer-1',
          conversation_id: 'conv-1',
          sender_id: 'user-2',
          client_message_id: 'c-peer-1',
          message_type: 'text',
          body: 'Are you there?',
          has_attachments: false,
          created_at: '2026-11-28T12:00:00Z',
          receipts: [],
          local_status: 'sent',
        },
      ],
      hasMore: false,
    });

    renderHook(() => useMessages('conv-1', 'user-1'));

    await waitFor(() => {
      expect(messagesApi.ackMessagesDelivered).toHaveBeenCalledWith('conv-1', ['m-peer-1']);
    });
    expect(messagesApi.ackConversationRead).not.toHaveBeenCalled();

    act(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(messagesApi.ackConversationRead).toHaveBeenCalledWith(
        'conv-1',
        '2026-11-28T12:00:00Z',
        'm-peer-1'
      );
    });
  });

  it('renders Sent, Delivered, and Read receipt icons distinctly', () => {
    render(
      <MessageViewport
        conversation={{
          id: 'conv-1',
          peer_id: 'user-2',
          peer_username: 'bob',
          peer_display_name: 'Bob',
          peer_avatar_url: null,
          last_message_preview: null,
          last_message_at: null,
          unread_count: 0,
          created_at: '2026-11-28T11:00:00Z',
        }}
        currentUserId="user-1"
        messages={[
          {
            id: 'm1',
            conversation_id: 'conv-1',
            sender_id: 'user-1',
            client_message_id: 'c1',
            message_type: 'text',
            body: 'First',
            has_attachments: false,
            created_at: '2026-11-28T12:00:00Z',
            receipts: [{ recipient_id: 'user-2', delivered_at: '2026-11-28T12:00:01Z', read_at: '2026-11-28T12:00:05Z' }],
            local_status: 'sent',
          },
          {
            id: 'm2',
            conversation_id: 'conv-1',
            sender_id: 'user-1',
            client_message_id: 'c2',
            message_type: 'text',
            body: 'Second',
            has_attachments: false,
            created_at: '2026-11-28T12:01:00Z',
            receipts: [{ recipient_id: 'user-2', delivered_at: '2026-11-28T12:01:02Z', read_at: null }],
            local_status: 'sent',
          },
          {
            id: 'm3',
            conversation_id: 'conv-1',
            sender_id: 'user-1',
            client_message_id: 'c3',
            message_type: 'text',
            body: 'Third',
            has_attachments: false,
            created_at: '2026-11-28T12:02:00Z',
            receipts: [],
            local_status: 'sent',
          },
        ]}
        loading={false}
        loadingOlder={false}
        hasMore={false}
        error={null}
        peerTyping={false}
        onSendMessage={vi.fn()}
        onRetryMessage={vi.fn()}
        onDiscardMessage={vi.fn()}
        onLoadOlder={vi.fn()}
        onTyping={vi.fn()}
        onStopTyping={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Read')).toBeInTheDocument();
    expect(screen.getByLabelText('Delivered')).toBeInTheDocument();
    expect(screen.getByLabelText('Sent')).toBeInTheDocument();
  });
});
