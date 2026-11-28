import type { PeerPresence } from '@/shared/types/domain';

export interface ServerPresence extends PeerPresence {
  typing_in_conversation_id?: string | null;
}

export async function upsertUserPresence({
  status,
  activeConversationId,
  typingInConversationId,
}: {
  userId?: string;
  status: 'online' | 'offline';
  activeConversationId: string | null;
  typingInConversationId?: string | null;
}): Promise<void> {
  await fetch('/api/presence', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      status,
      activeConversationId,
      ...(typingInConversationId !== undefined ? { typingInConversationId } : {}),
    }),
  });
}

export async function fetchPeerPresences(userIds: string[]): Promise<Record<string, ServerPresence>> {
  if (userIds.length === 0) return {};

  const qs = new URLSearchParams({ peerIds: userIds.join(',') });
  const res = await fetch(`/api/presence?${qs.toString()}`, { credentials: 'include' });
  if (!res.ok) return {};
  const data = await res.json().catch(() => ({}));

  const map: Record<string, ServerPresence> = {};
  for (const row of (data.presences ?? []) as ServerPresence[]) {
    map[row.user_id] = row;
  }
  return map;
}
