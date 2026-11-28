import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationSettingsModal } from '../components/NotificationSettingsModal';
import { usePushNotifications } from '../hooks/usePushNotifications';
import * as pushApi from '../api/pushApi';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../api/pushApi', () => ({
  isPushSupported: vi.fn(() => true),
  isIosSafariNotInstalled: vi.fn(() => false),
  getExistingPushSubscription: vi.fn(),
  subscribeBrowserPush: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
}));

describe('Phase 06: Browser push notifications & settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8');

    Object.defineProperty(globalThis, 'Notification', {
      value: {
        permission: 'default',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
      configurable: true,
    });

    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });

    vi.mocked(pushApi.getExistingPushSubscription).mockResolvedValue(null);
  });

  it('registers push subscription when permission is granted', async () => {
    const fakeSub = {
      endpoint: 'https://push.example/sub/123',
      unsubscribe: vi.fn().mockResolvedValue(true),
    } as unknown as PushSubscription;

    vi.mocked(pushApi.subscribeBrowserPush).mockResolvedValue(fakeSub);
    vi.mocked(pushApi.savePushSubscription).mockResolvedValue();

    const { result } = renderHook(() => usePushNotifications('user-1'), {
      wrapper: MemoryRouter,
    });

    await act(async () => {
      await result.current.enableNotifications();
    });

    expect(Notification.requestPermission).toHaveBeenCalled();
    expect(pushApi.subscribeBrowserPush).toHaveBeenCalled();
    expect(pushApi.savePushSubscription).toHaveBeenCalledWith('user-1', fakeSub);
    expect(result.current.isSubscribed).toBe(true);
  });

  it('unsubscribes and deletes subscription when disabled', async () => {
    const unsubscribeMock = vi.fn().mockResolvedValue(true);
    const fakeSub = {
      endpoint: 'https://push.example/sub/123',
      unsubscribe: unsubscribeMock,
    } as unknown as PushSubscription;

    vi.mocked(pushApi.getExistingPushSubscription).mockResolvedValue(fakeSub);
    vi.mocked(pushApi.deletePushSubscription).mockResolvedValue();

    const { result } = renderHook(() => usePushNotifications('user-1'), {
      wrapper: MemoryRouter,
    });

    await waitFor(() => expect(result.current.isSubscribed).toBe(true));

    await act(async () => {
      await result.current.disableNotifications();
    });

    expect(pushApi.deletePushSubscription).toHaveBeenCalledWith('user-1', 'https://push.example/sub/123');
    expect(unsubscribeMock).toHaveBeenCalled();
    expect(result.current.isSubscribed).toBe(false);
  });

  it('handles denied permission gracefully in NotificationSettingsModal', () => {
    render(
      <NotificationSettingsModal
        open
        supported
        permission="denied"
        isSubscribed={false}
        loading={false}
        error={null}
        onEnable={vi.fn()}
        onDisable={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/blocked in browser settings/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^enable$/i })).not.toBeInTheDocument();
  });

  it('triggers enable callback from NotificationSettingsModal', () => {
    const onEnable = vi.fn().mockResolvedValue(undefined);
    render(
      <NotificationSettingsModal
        open
        supported
        permission="default"
        isSubscribed={false}
        loading={false}
        error={null}
        onEnable={onEnable}
        onDisable={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^enable$/i }));
    expect(onEnable).toHaveBeenCalledTimes(1);
  });
});

