import type { VercelRequest, VercelResponse } from '@vercel/node';
import { parseJsonBody, requireAdminSession, verifySameOrigin } from '../../server/auth.js';
import { getSupabaseAdmin } from '../../server/supabaseAdmin.js';

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin request blocked.' });
  }

  let admin;
  try {
    admin = getSupabaseAdmin();
  } catch (err) {
    console.error('[api/admin/manage] supabaseAdmin init failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'Server configuration error.' });
  }

  const resource = typeof req.query.resource === 'string' ? req.query.resource : '';

  // Public branding read (needed on login/register screens)
  if (req.method === 'GET' && resource === 'settings') {
    const { data, error } = await admin.from('app_settings').select('*').eq('id', 1).maybeSingle();
    if (error) {
      console.error('[api/admin/manage] settings read error:', error.code, error.message);
      return res.status(500).json({ error: 'Unable to load settings.' });
    }
    return res.status(200).json({ settings: data });
  }

  // Every other operation requires a verified HTTP-only admin session
  const isAdmin = await requireAdminSession(req);
  if (!isAdmin) {
    return res.status(401).json({ error: 'Administrator authentication required.' });
  }

  if (req.method === 'GET' && resource === 'stats') {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 6 * 86_400_000);
    sevenDaysAgo.setUTCHours(0, 0, 0, 0);

    const [{ data: profiles, error: pErr }, { count: convCount }, { count: msgCount }] = await Promise.all([
      admin.from('profiles').select('id, created_at, deleted_at'),
      admin.from('conversations').select('id', { count: 'exact', head: true }),
      admin.from('messages').select('id', { count: 'exact', head: true }).is('deleted_at', null),
    ]);

    if (pErr) {
      console.error('[api/admin/manage] stats error:', pErr.code, pErr.message);
      return res.status(500).json({ error: 'Unable to load statistics.' });
    }

    const rows = profiles ?? [];
    const total_users = rows.length;
    const suspended_users = rows.filter((r) => Boolean(r.deleted_at)).length;
    const active_users = total_users - suspended_users;
    const recent_registrations_7d = rows.filter(
      (r) => new Date(r.created_at) >= sevenDaysAgo
    ).length;

    const dailyMap = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
      dailyMap.set(d, 0);
    }
    for (const r of rows) {
      const d = new Date(r.created_at).toISOString().slice(0, 10);
      if (dailyMap.has(d)) dailyMap.set(d, (dailyMap.get(d) ?? 0) + 1);
    }

    return res.status(200).json({
      total_users,
      active_users,
      suspended_users,
      total_conversations: convCount ?? 0,
      total_messages: msgCount ?? 0,
      recent_registrations_7d,
      daily_registrations: Array.from(dailyMap.entries()).map(([date, count]) => ({ date, count })),
    });
  }

  if (req.method === 'GET' && resource === 'users') {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    let query = admin
      .from('profiles')
      .select('id, user_id, display_name, role, created_at, deleted_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (search) {
      query = query.or(`user_id_lower.ilike.%${search}%,display_name.ilike.%${search}%`);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[api/admin/manage] users error:', error.code, error.message);
      return res.status(500).json({ error: 'Unable to load users.' });
    }
    return res.status(200).json({ users: data ?? [] });
  }

  if (req.method === 'POST') {
    const body = parseJsonBody(req);
    const { targetUserId, suspend } = body;
    if (typeof targetUserId !== 'string' || typeof suspend !== 'boolean') {
      return res.status(400).json({ error: 'Invalid user status payload.' });
    }

    const { error } = await admin
      .from('profiles')
      .update({ deleted_at: suspend ? new Date().toISOString() : null })
      .eq('id', targetUserId);

    if (error) {
      console.error('[api/admin/manage] suspend error:', error.code, error.message);
      return res.status(500).json({ error: 'Unable to update user status.' });
    }

    if (suspend) {
      await admin
        .from('app_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('user_id', targetUserId)
        .is('revoked_at', null);
    }

    return res.status(200).json({ ok: true });
  }

  if (req.method === 'PUT') {
    const patch = parseJsonBody(req);
    const colorKeys = [
      'primary_color',
      'secondary_text_color',
      'accent_color',
      'bg_color',
      'surface_color',
      'elevated_surface_color',
      'border_color',
    ];

    for (const k of colorKeys) {
      if (typeof patch[k] === 'string' && !HEX_COLOR_REGEX.test(patch[k] as string)) {
        return res.status(400).json({ error: `Invalid hex color for ${k}.` });
      }
    }

    const allowedKeys = [
      'app_name',
      'welcome_title',
      'welcome_subtitle',
      'brand_mark_style',
      'default_theme',
      ...colorKeys,
    ];
    const cleanPatch: Record<string, unknown> = {};
    for (const k of allowedKeys) {
      if (patch[k] !== undefined) cleanPatch[k] = patch[k];
    }

    const { error } = await admin.from('app_settings').update(cleanPatch).eq('id', 1);
    if (error) {
      console.error('[api/admin/manage] settings update error:', error.code, error.message);
      return res.status(500).json({ error: 'Unable to save settings.' });
    }
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ error: 'Invalid admin request.' });
}
