import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getClientIp, getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { checkRateLimit } from '../_shared/rateLimit.ts';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,24}$/;
const RESERVED = new Set(['admin', 'administrator', 'system', 'support', 'root', 'null', 'undefined', 'me']);
const SYNTHETIC_DOMAIN = Deno.env.get('AUTH_SYNTHETIC_DOMAIN') ?? 'internal.loopchat.local';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const { username, password } = await req.json();
    const cleanUser = typeof username === 'string' ? username.trim() : '';

    if (!USERNAME_REGEX.test(cleanUser) || RESERVED.has(cleanUser.toLowerCase())) {
      return jsonResponse({ error: 'Username must be 3–24 characters (letters, numbers, underscores).' }, 400);
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return jsonResponse({ error: 'Password must be between 8 and 128 characters.' }, 400);
    }

    const admin = getSupabaseAdmin();
    const ip = getClientIp(req);
    const { allowed } = await checkRateLimit(admin, `register:${ip}`, 5, 60);
    if (!allowed) {
      return jsonResponse({ error: 'Too many registration attempts. Please try again later.' }, 429);
    }

    const { data: existing } = await admin
      .from('profiles')
      .select('id')
      .eq('user_id_lower', cleanUser.toLowerCase())
      .maybeSingle();

    if (existing) {
      return jsonResponse({ error: 'This username is already taken.' }, 409);
    }

    const opaqueEmail = `u_${crypto.randomUUID()}@${SYNTHETIC_DOMAIN}`;
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: opaqueEmail,
      password,
      email_confirm: true,
      user_metadata: { username: cleanUser },
    });

    if (createErr || !created.user) {
      return jsonResponse({ error: 'Unable to create account.' }, 400);
    }

    const { error: profileErr } = await admin.from('profiles').insert({
      id: created.user.id,
      user_id: cleanUser,
      role: 'user',
      display_name: cleanUser,
    });

    if (profileErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return jsonResponse({ error: 'Unable to create user profile.' }, 500);
    }

    const { data: signInData, error: signInErr } = await admin.auth.signInWithPassword({
      email: opaqueEmail,
      password,
    });

    if (signInErr || !signInData.session) {
      return jsonResponse({ error: 'Account created, please sign in.' }, 201);
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('id, user_id, role, preferred_theme, display_name, avatar_url, created_at')
      .eq('id', created.user.id)
      .single();

    return jsonResponse({ session: signInData.session, profile }, 201);
  } catch {
    return jsonResponse({ error: 'Invalid request payload.' }, 400);
  }
});

