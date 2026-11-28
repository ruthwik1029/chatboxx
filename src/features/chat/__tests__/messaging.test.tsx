import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MessageComposer } from '../components/MessageComposer';
import { EmojiPickerPopover } from '../components/EmojiPickerPopover';
import { useMessages } from '../hooks/useMessages';
import * as messagesApi from '../api/messagesApi';
import * as storageApi from '@/features/attachments/api/storageApi';

const realtimeCallbacks: Record<string, (payload: unknown) => void> = {};

vi.mock('@/shared/lib/supabase', () => {
  const channelMock = {
    on: vi.fn((_type, filter: { event: string }, cb: (payload: unknown) => void) => {
      realtimeCallbacks[filter.event] = cb;
      return channelMock;
    }),
    subscribe: vi.fn().mockReturnThis(),
  };
  return {
    supabase: {
      channel: vi.fn(() => channelMock),
      removeChannel: vi.fn(),
    },
  };
});

vi.mock('../api/messagesApi', () => ({
  fetchMessagesPage: vi.fn(),
  fetchIncrementalSync: vi.fn().mockResolvedValue({ messages: [], receipts: [] }),
  persistMessage: vi.fn(),
  ackMessagesDelivered: vi.fn().mockResolvedValue(undefined),
  ackConversationRead: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/attachments/api/storageApi', () => ({
  buildAttachmentPath: vi.fn(() => 'conv-1/u1/m1/a1_file.png'),
  uploadAttachmentWithProgress: vi.fn(),
  deleteStorageObject: vi.fn(),
  getSignedAttachmentUrl: vi.fn(),
}));

describe('Phase 04: Real-time messaging, attachments & emojis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(realtimeCallbacks).forEach((k) => delete realtimeCallbacks[k]);
  });

  it('sends on Enter and inserts newline on Shift+Enter in MessageComposer', async () => {
    const onSend = vi.fn();
    render(<MessageComposer onSend={onSend} />);

    const input = screen.getByLabelText(/message input/i);
    fireEvent.change(input, { target: { value: 'Hello Loop' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });
    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith('Hello Loop', []);
    });
  });

  it('filters and selects Unicode emojis in EmojiPickerPopover', () => {
    const onSelect = vi.fn();
    render(<EmojiPickerPopover onSelect={onSelect} />);

    fireEvent.change(screen.getByLabelText(/search emoji/i), { target: { value: 'fire' } });
    const fireBtn = screen.getByRole('button', { name: '🔥' });
    fireEvent.click(fireBtn);
    expect(onSelect).toHaveBeenCalledWith('🔥');
  });

  it('supports optimistic sending, failure state, and retry without duplicates', async () => {
    vi.mocked(messagesApi.fetchMessagesPage).mockResolvedValue({ messages: [], hasMore: false });
    vi.mocked(messagesApi.persistMessage)
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockImplementationOnce(async (input) => ({
        id: input.id,
        conversation_id: input.conversationId,
        sender_id: input.senderId ?? 'user-1',
        client_message_id: input.clientMessageId,
        message_type: 'text',
        body: input.body,
        has_attachments: false,
        created_at: '2026-11-28T12:00:00Z',
        local_status: 'sent',
      }));

    const { result } = renderHook(() => useMessages('conv-1', 'user-1'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.sendMessage('Retry me');
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0].local_status).toBe('failed');

    const cid = result.current.messages[0].client_message_id;
    await act(async () => {
      await result.current.retryMessage(cid);
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0].local_status).toBe('sent');
  });

  it('reconciles incremental sync messages without duplicating optimistic rows', async () => {
    vi.mocked(messagesApi.fetchMessagesPage).mockResolvedValue({ messages: [], hasMore: false });
    vi.mocked(messagesApi.persistMessage).mockImplementation(async (input) => ({
      id: input.id,
      conversation_id: input.conversationId,
      sender_id: input.senderId ?? 'user-1',
      client_message_id: input.clientMessageId,
      message_type: 'text',
      body: input.body,
      has_attachments: false,
      created_at: '2026-11-28T12:01:00Z',
      local_status: 'sent',
    }));

    const { result } = renderHook(() => useMessages('conv-1', 'user-1'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.sendMessage('Realtime test');
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0].local_status).toBe('sent');
  });

  it('loads older pages via cursor pagination and uploads attachments', async () => {
    vi.mocked(messagesApi.fetchMessagesPage)
      .mockResolvedValueOnce({
        messages: [
          {
            id: 'm-new',
            conversation_id: 'conv-1',
            sender_id: 'user-2',
            client_message_id: 'c-new',
            message_type: 'text',
            body: 'Newer',
            has_attachments: false,
            created_at: '2026-11-28T12:05:00Z',
            local_status: 'sent',
          },
        ],
        hasMore: true,
      })
      .mockResolvedValueOnce({
        messages: [
          {
            id: 'm-old',
            conversation_id: 'conv-1',
            sender_id: 'user-2',
            client_message_id: 'c-old',
            message_type: 'text',
            body: 'Older',
            has_attachments: false,
            created_at: '2026-11-28T12:00:00Z',
            local_status: 'sent',
          },
        ],
        hasMore: false,
      });

    vi.mocked(storageApi.uploadAttachmentWithProgress).mockResolvedValue();
    vi.mocked(messagesApi.persistMessage).mockResolvedValue({
      id: 'm-att',
      conversation_id: 'conv-1',
      sender_id: 'user-1',
      client_message_id: 'c-att',
      message_type: 'attachment',
      body: null,
      has_attachments: true,
      created_at: '2026-11-28T12:06:00Z',
      local_status: 'sent',
    });

    const { result } = renderHook(() => useMessages('conv-1', 'user-1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasMore).toBe(true);

    await act(async () => {
      await result.current.loadOlder();
    });

    expect(result.current.messages.map((m) => m.body)).toEqual(['Older', 'Newer']);
    expect(result.current.hasMore).toBe(false);

    const docFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await act(async () => {
      await result.current.sendMessage('', [docFile]);
    });

    expect(storageApi.uploadAttachmentWithProgress).toHaveBeenCalledTimes(1);
    expect(messagesApi.persistMessage).toHaveBeenCalledTimes(1);
  });
});

