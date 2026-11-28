import { isValidHexColor } from '@/shared/lib/validators';
import type { AdminStats, AdminUserRecord, AppBranding } from '@/shared/types/domain';

export async function fetchAdminStats(): Promise<AdminStats> {
  const res = await fetch('/api/admin/manage?resource=stats', { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Unable to load platform statistics.');
  return data as AdminStats;
}

export async function fetchAdminUsers(search = ''): Promise<AdminUserRecord[]> {
  const qs = new URLSearchParams({ resource: 'users', search: search.trim() });
  const res = await fetch(`/api/admin/manage?${qs.toString()}`, { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Unable to load users.');
  return (data.users ?? []) as AdminUserRecord[];
}

export async function setAdminUserSuspended(targetUserId: string, suspend: boolean): Promise<void> {
  const res = await fetch('/api/admin/manage', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetUserId, suspend }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Unable to update user status.');
}

export async function updateAppSettings(
  patch: Partial<AppBranding>,
  _adminUserId?: string
): Promise<void> {
  const colorFields: Array<keyof AppBranding> = [
    'primary_color',
    'secondary_text_color',
    'accent_color',
    'bg_color',
    'surface_color',
    'elevated_surface_color',
    'border_color',
  ];

  for (const field of colorFields) {
    const val = patch[field];
    if (typeof val === 'string' && !isValidHexColor(val)) {
      throw new Error(`Invalid hex color for ${field}. Use #RRGGBB format.`);
    }
  }

  const res = await fetch('/api/admin/manage', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Unable to save settings.');
}
