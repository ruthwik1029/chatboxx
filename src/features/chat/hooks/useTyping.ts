import { useCallback, useEffect, useRef } from 'react';
import { upsertUserPresence } from '@/features/presence/api/presenceApi';

const TYPING_THROTTLE_MS = 1800;
const TYPING_IDLE_STOP_MS = 2500;

export function useTyping(
  conversationId: string | undefined,
  currentUserId: string | undefined,
  peerTypingFromPresence = false
) {
  const lastSentAtRef = useRef<number>(0);
  const idleTimerRef = useRef<number | null>(null);

  const sendTypingFlag = useCallback(
    (convId: string | null) => {
      if (!currentUserId) return;
      void upsertUserPresence({
        userId: currentUserId,
        status: 'online',
        activeConversationId: conversationId ?? null,
        typingInConversationId: convId,
      });
    },
    [conversationId, currentUserId]
  );

  const stopTyping = useCallback(() => {
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (lastSentAtRef.current > 0) {
      lastSentAtRef.current = 0;
      sendTypingFlag(null);
    }
  }, [sendTypingFlag]);

  const notifyTyping = useCallback(() => {
    if (!conversationId || !currentUserId) return;
    const now = Date.now();
    if (now - lastSentAtRef.current >= TYPING_THROTTLE_MS) {
      lastSentAtRef.current = now;
      sendTypingFlag(conversationId);
    }

    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      lastSentAtRef.current = 0;
      sendTypingFlag(null);
    }, TYPING_IDLE_STOP_MS);
  }, [conversationId, currentUserId, sendTypingFlag]);

  useEffect(() => {
    lastSentAtRef.current = 0;
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (lastSentAtRef.current > 0) {
        sendTypingFlag(null);
      }
    };
  }, [conversationId, sendTypingFlag]);

  return { peerTyping: peerTypingFromPresence, notifyTyping, stopTyping };
}
