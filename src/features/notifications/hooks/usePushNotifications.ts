import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  deletePushSubscription,
  getExistingPushSubscription,
  isPushSupported,
  savePushSubscription,
  subscribeBrowserPush,
} from '../api/pushApi';

export type NotificationPermissionState = NotificationPermission | 'unsupported';

export function usePushNotifications(userId?: string) {
  const navigate = useNavigate();
  const supported = isPushSupported();

  const [permission, setPermission] = useState<NotificationPermissionState>(() =>
    supported ? Notification.permission : 'unsupported'
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supported || !userId) return;
    setPermission(Notification.permission);
    void getExistingPushSubscription().then((sub) => {
      setIsSubscribed(Boolean(sub));
    });
  }, [supported, userId]);

  // Listen for Service Worker notification click navigation
  useEffect(() => {
    if (!supported) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NAVIGATE_CONVERSATION' && typeof event.data.url === 'string') {
        navigate(event.data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [supported, navigate]);

  const enableNotifications = useCallback(async () => {
    if (!supported || !userId) return;
    setError(null);
    setLoading(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setError('Browser notification permission was not granted.');
        return;
      }

      const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
      if (!vapidKey) {
        throw new Error('VITE_VAPID_PUBLIC_KEY is not configured yet.');
      }

      const sub = await subscribeBrowserPush(vapidKey);
      await savePushSubscription(userId, sub);
      setIsSubscribed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable notifications.');
    } finally {
      setLoading(false);
    }
  }, [supported, userId]);

  const disableNotifications = useCallback(async () => {
    if (!supported || !userId) return;
    setError(null);
    setLoading(true);
    try {
      const sub = await getExistingPushSubscription();
      if (sub) {
        await deletePushSubscription(userId, sub.endpoint);
        await sub.unsubscribe();
      }
      setIsSubscribed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disable notifications.');
    } finally {
      setLoading(false);
    }
  }, [supported, userId]);

  return {
    supported,
    permission,
    isSubscribed,
    loading,
    error,
    enableNotifications,
    disableNotifications,
  };
}

