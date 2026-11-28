import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export async function checkRateLimit(
  admin: SupabaseClient,
  key: string,
  maxAttempts: number,
  windowMinutes: number
): Promise<{ allowed: boolean }> {
  const now = new Date();
  const { data } = await admin
    .from('auth_rate_limits')
    .select('*')
    .eq('key', key)
    .maybeSingle();

  if (data?.blocked_until && new Date(data.blocked_until) > now) {
    return { allowed: false };
  }

  const windowStart = data?.window_start ? new Date(data.window_start) : now;
  const expired = now.getTime() - windowStart.getTime() > windowMinutes * 60_000;
  const attempts = expired ? 1 : (data?.attempts ?? 0) + 1;

  if (attempts > maxAttempts) {
    const blockedUntil = new Date(now.getTime() + windowMinutes * 60_000).toISOString();
    await admin.from('auth_rate_limits').upsert({
      key,
      attempts,
      window_start: expired ? now.toISOString() : windowStart.toISOString(),
      blocked_until: blockedUntil,
    });
    return { allowed: false };
  }

  await admin.from('auth_rate_limits').upsert({
    key,
    attempts,
    window_start: expired ? now.toISOString() : windowStart.toISOString(),
    blocked_until: null,
  });

  return { allowed: true };
}

