import type { UserProfile } from '@/shared/types/domain';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Request failed.');
  }
  return data as T;
}

export async function fetchCurrentUserSession(): Promise<UserProfile | null> {
  try {
    const res = await fetch('/api/auth', { credentials: 'include' });
    if (!res.ok) return null;
    const data = await res.json();
    return (data.user as UserProfile) ?? null;
  } catch {
    return null;
  }
}

export async function loginWithUsername(username: string, password: string): Promise<UserProfile> {
  const data = await apiJson<{ user: UserProfile }>('/api/auth?action=login', {
    method: 'POST',
    body: JSON.stringify({ username: username.trim(), password }),
  });
  return data.user;
}

export async function registerWithUsername(username: string, password: string): Promise<UserProfile> {
  const data = await apiJson<{ user: UserProfile }>('/api/auth?action=register', {
    method: 'POST',
    body: JSON.stringify({ username: username.trim(), password }),
  });
  return data.user;
}

export async function signOutUser(): Promise<void> {
  await fetch('/api/auth?action=logout', {
    method: 'POST',
    credentials: 'include',
  });
}

export async function fetchAdminSessionStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/admin/auth', { credentials: 'include' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loginAdminWithPin(pin: string): Promise<void> {
  await apiJson<{ authenticated: boolean }>('/api/admin/auth?action=login', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}

export async function signOutAdmin(): Promise<void> {
  await fetch('/api/admin/auth?action=logout', {
    method: 'POST',
    credentials: 'include',
  });
}
