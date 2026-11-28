import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const bootstrapToken = Deno.env.get('ADMIN_BOOTSTRAP_TOKEN');
  if (!bootstrapToken) {
    return jsonResponse({ error: 'Bootstrap disabled' }, 403);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  try {
    const { token } = await req.json();
    if (typeof token !== 'string' || !constantTimeEquals(token, bootstrapToken)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    const admin = getSupabaseAdmin();
    const jwt = authHeader.replace('Bearer ', '');
    const { data: userRes, error: userErr } = await admin.auth.getUser(jwt);
    if (userErr || !userRes.user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin');

    if ((count ?? 0) > 0) {
      return jsonResponse({ error: 'An administrator already exists' }, 403);
    }

    const { error: updateErr } = await admin
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', userRes.user.id);

    if (updateErr) {
      return jsonResponse({ error: 'Unable to promote administrator' }, 500);
    }

    return jsonResponse({ promoted: true }, 200);
  } catch {
    return jsonResponse({ error: 'Invalid request' }, 400);
  }
});

