import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePageVisibility } from '@/shared/hooks/usePageVisibility';
import { fetchPeerPresences, upsertUserPresence, type ServerPresence } from '../api/presenceApi';

export function usePresence({
  currentUserId,
  activeConversationId,
  peerIds,
}: {
  currentUserId?: string;
  activeConversationId?: string;
  peerIds: string[];
}) {
  const isVisible = usePageVisibility();
  const [presences, setPresences] = useState<Record<string, ServerPresence>>({});

  const peerIdsKey = useMemo(() => [...new Set(peerIds)].sort().join(','), [peerIds]);

  const refreshPeers = useCallback(async () => {
    if (!currentUserId || !peerIdsKey) return;
    const map = await fetchPeerPresences(peerIdsKey.split(',').filter(Boolean));
    setPresences((prev) => ({ ...prev, ...map }));
  }, [currentUserId, peerIdsKey]);

  useEffect(() => {
    void refreshPeers();
  }, [refreshPeers]);

  useEffect(() => {
    if (!currentUserId) return;
    const focusedConv = isVisible ? (activeConversationId ?? null) : null;
    void upsertUserPresence({
      userId: currentUserId,
      status: isVisible ? 'online' : 'offline',
      activeConversationId: focusedConv,
    });
  }, [currentUserId, activeConversationId, isVisible]);

  useEffect(() => {
    if (!currentUserId || !isVisible) return;

    const heartbeat = window.setInterval(() => {
      void upsertUserPresence({
        userId: currentUserId,
        status: 'online',
        activeConversationId: activeConversationId ?? null,
      });
    }, 15_000);

    const peerPoll = window.setInterval(() => {
      void refreshPeers();
    }, 2500);

    return () => {
      window.clearInterval(heartbeat);
      window.clearInterval(peerPoll);
    };
  }, [currentUserId, activeConversationId, isVisible, refreshPeers]);

  const isUserOnline = useCallback(
    (userId: string) => presences[userId]?.status === 'online',
    [presences]
  );

  const getLastSeen = useCallback(
    (userId: string) => presences[userId]?.last_seen_at ?? null,
    [presences]
  );

  const isPeerTypingIn = useCallback(
    (userId: string, conversationId: string) =>
      presences[userId]?.typing_in_conversation_id === conversationId,
    [presences]
  );

  return { isUserOnline, getLastSeen, isPeerTypingIn };
}
