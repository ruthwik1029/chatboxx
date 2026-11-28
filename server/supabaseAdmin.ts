import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdmin) return cachedAdmin;

  const rawUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  const url = rawUrl?.trim().replace(/\/+$/, '');
  const serviceRoleKey = rawKey?.trim();

  if (!url || !serviceRoleKey) {
    throw new Error('Missing server SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }

  if (serviceRoleKey.startsWith('sb_publishable_')) {
    console.error('[supabaseAdmin] SUPABASE_SERVICE_ROLE_KEY appears to be a publishable key, not a service_role/secret key.');
  }

  cachedAdmin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return cachedAdmin;
}
