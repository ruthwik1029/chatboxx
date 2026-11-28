import type { ConversationPreview, UserSearchResult } from '@/shared/types/domain';

export async function searchUserByUsername(query: string): Promise<UserSearchResult | null> {
  const clean = query.trim();
  if (!clean) return null;

  const qs = new URLSearchParams({ search: clean });
  const res = await fetch(`/api/conversations?${qs.toString()}`, { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to search users.');
  }
  return (data.user as UserSearchResult) ?? null;
}

export async function getOrCreateDirectConversation(targetUserId: string): Promise<string> {
  const res = await fetch('/api/conversations', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetUserId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.conversationId) {
    throw new Error(data.error || 'Unable to open conversation.');
  }
  return data.conversationId as string;
}

export async function fetchMyConversations(): Promise<ConversationPreview[]> {
  const res = await fetch('/api/conversations', { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load conversations.');
  }
  return (data.conversations ?? []) as ConversationPreview[];
}
