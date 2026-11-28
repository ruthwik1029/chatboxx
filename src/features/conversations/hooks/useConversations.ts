import { useCallback, useEffect, useState } from 'react';
import { usePageVisibility } from '@/shared/hooks/usePageVisibility';
import { fetchMyConversations } from '../api/conversationsApi';
import type { ConversationPreview } from '@/shared/types/domain';

export function useConversations(enabled: boolean, _currentUserId?: string) {
  const isVisible = usePageVisibility();
  const [conversations, setConversations] = useState<ConversationPreview[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!enabled) return;
    setError(null);
    try {
      const list = await fetchMyConversations();
      setConversations(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversations.');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!enabled || !isVisible) return;
    const timer = window.setInterval(() => {
      void reload();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [enabled, isVisible, reload]);

  return { conversations, loading, error, reload };
}
