import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getClientIp, getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { checkRateLimit } from '../_shared/rateLimit.ts';

const GENERIC_AUTH_ERROR = 'Invalid username or password.';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const { username, password } = await req.json();
    const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!cleanUser || typeof password !== 'string' || !password) {
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 401);
    }

    const admin = getSupabaseAdmin();
    const ip = getClientIp(req);
    const { allowed } = await checkRateLimit(admin, `login:${ip}:${cleanUser}`, 8, 15);
    if (!allowed) {
      return jsonResponse({ error: 'Too many login attempts. Please try again later.' }, 429);
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('id, user_id, role, preferred_theme, display_name, avatar_url, deleted_at, created_at')
      .eq('user_id_lower', cleanUser)
      .maybeSingle();

    if (!profile || profile.deleted_at) {
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 401);
    }

    const { data: userLookup } = await admin.auth.admin.getUserById(profile.id);
    const syntheticEmail = userLookup?.user?.email;
    if (!syntheticEmail) {
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 401);
    }

    const { data: signInData, error: signInErr } = await admin.auth.signInWithPassword({
      email: syntheticEmail,
      password,
    });

    if (signInErr || !signInData.session) {
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 401);
    }

    const { deleted_at: _, ...safeProfile } = profile;
    return jsonResponse({ session: signInData.session, profile: safeProfile }, 200);
  } catch {
    return jsonResponse({ error: 'Invalid request payload.' }, 400);
  }
});

