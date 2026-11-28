import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;

function inspectSupabaseConfig(url: string, key: string): void {
  if (key.startsWith('sb_publishable_')) {
    console.error('[supabaseAdmin] SUPABASE_SERVICE_ROLE_KEY appears to be a publishable key, not a service_role/secret key.');
    return;
  }

  let urlRef: string | null = null;
  try {
    const hostname = new URL(url).hostname;
    urlRef = hostname.split('.')[0] ?? null;
  } catch {
    console.error('[supabaseAdmin] SUPABASE_URL is not a valid URL.');
    return;
  }

  // Safely inspect JWT claims (ref & role) without logging any secret or token value
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        ref?: string;
        role?: string;
      };
      if (payload.role && payload.role !== 'service_role') {
        console.error(`[supabaseAdmin] Key role is '${payload.role}', expected 'service_role'.`);
      }
      if (payload.ref && urlRef && payload.ref !== urlRef) {
        console.error(`[supabaseAdmin] Project mismatch: URL ref='${urlRef}' vs key ref='${payload.ref}'.`);
      }
    } catch {
      // Ignore non-JSON payloads
    }
  }
}

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdmin) return cachedAdmin;

  const rawUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  const url = rawUrl?.trim().replace(/\/+$/, '');
  const serviceRoleKey = rawKey?.trim();

  if (!url || !serviceRoleKey) {
    throw new Error('Missing server SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }

  inspectSupabaseConfig(url, serviceRoleKey);

  cachedAdmin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return cachedAdmin;
}
