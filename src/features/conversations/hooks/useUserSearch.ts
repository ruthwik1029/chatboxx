import { useState } from 'react';
import { searchUserByUsername } from '../api/conversationsApi';
import type { UserSearchResult } from '@/shared/types/domain';

export function useUserSearch(currentUsername?: string) {
  const [result, setResult] = useState<UserSearchResult | null>(null);
  const [searched, setSearched] = useState(false);
  const [isSelfQuery, setIsSelfQuery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async (query: string) => {
    const clean = query.trim();
    setError(null);
    setResult(null);
    setIsSelfQuery(false);

    if (!clean) {
      setSearched(false);
      return;
    }

    if (currentUsername && clean.toLowerCase() === currentUsername.toLowerCase()) {
      setSearched(true);
      setIsSelfQuery(true);
      return;
    }

    setLoading(true);
    try {
      const user = await searchUserByUsername(clean);
      setResult(user);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setResult(null);
    setSearched(false);
    setIsSelfQuery(false);
    setError(null);
  };

  return { result, searched, isSelfQuery, loading, error, search, reset };
}

