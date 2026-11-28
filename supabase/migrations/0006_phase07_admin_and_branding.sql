-- LOOP CHAT — Phase 07 Migration
-- Extends app_settings for full monochromatic appearance & brand mark customization,
-- enables Realtime on app_settings, and adds admin-only RPCs for stats & user management.

-- 1. Extend app_settings with additional monochromatic appearance & brand mark columns
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS brand_mark_style text NOT NULL DEFAULT 'dot'
    CHECK (brand_mark_style IN ('dot', 'square', 'ring', 'monogram')),
  ADD COLUMN IF NOT EXISTS secondary_text_color text NOT NULL DEFAULT '#A1A1AA'
    CHECK (secondary_text_color ~ '^#[0-9A-Fa-f]{6}$'),
  ADD COLUMN IF NOT EXISTS elevated_surface_color text NOT NULL DEFAULT '#141417'
    CHECK (elevated_surface_color ~ '^#[0-9A-Fa-f]{6}$'),
  ADD COLUMN IF NOT EXISTS border_color text NOT NULL DEFAULT '#1F1F24'
    CHECK (border_color ~ '^#[0-9A-Fa-f]{6}$');

-- Enable Realtime on app_settings so branding updates propagate live
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'app_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
  END IF;
END $$;

-- 2. Admin-only platform statistics RPC
CREATE OR REPLACE FUNCTION public.get_admin_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_users int;
  v_active_users int;
  v_suspended_users int;
  v_total_conversations int;
  v_total_messages int;
  v_recent_7d int;
  v_daily jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required';
  END IF;

  SELECT
    count(*)::int,
    count(*) FILTER (WHERE deleted_at IS NULL)::int,
    count(*) FILTER (WHERE deleted_at IS NOT NULL)::int,
    count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int
  INTO v_total_users, v_active_users, v_suspended_users, v_recent_7d
  FROM public.profiles;

  SELECT count(*)::int INTO v_total_conversations FROM public.conversations;
  SELECT count(*)::int INTO v_total_messages FROM public.messages WHERE deleted_at IS NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object('date', d::date::text, 'count', COALESCE(c.cnt, 0))
      ORDER BY d
    ),
    '[]'::jsonb
  )
  INTO v_daily
  FROM generate_series(
    (now() - interval '6 days')::date,
    now()::date,
    interval '1 day'
  ) AS d
  LEFT JOIN (
    SELECT created_at::date AS reg_date, count(*)::int AS cnt
    FROM public.profiles
    WHERE created_at >= (now() - interval '6 days')::date
    GROUP BY 1
  ) c ON c.reg_date = d::date;

  RETURN jsonb_build_object(
    'total_users', v_total_users,
    'active_users', v_active_users,
    'suspended_users', v_suspended_users,
    'total_conversations', v_total_conversations,
    'total_messages', v_total_messages,
    'recent_registrations_7d', v_recent_7d,
    'daily_registrations', v_daily
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_stats() TO authenticated;

-- 3. Admin-only user listing RPC (excludes private auth credentials)
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_search text DEFAULT '',
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  user_id text,
  display_name text,
  role text,
  created_at timestamptz,
  deleted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := lower(trim(coalesce(p_search, '')));
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required';
  END IF;

  RETURN QUERY
  SELECT p.id, p.user_id, p.display_name, p.role, p.created_at, p.deleted_at
  FROM public.profiles p
  WHERE v_clean = ''
     OR p.user_id_lower LIKE '%' || v_clean || '%'
     OR lower(coalesce(p.display_name, '')) LIKE '%' || v_clean || '%'
  ORDER BY p.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_users(text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text, int, int) TO authenticated;

-- 4. Admin-only user suspension / reactivation RPC
CREATE OR REPLACE FUNCTION public.admin_set_user_status(
  p_target_user_id uuid,
  p_suspend boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_target_role text;
  v_other_active_admins int;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user is required';
  END IF;

  IF p_suspend AND p_target_user_id = v_caller THEN
    RAISE EXCEPTION 'Cannot suspend your own administrator account';
  END IF;

  SELECT role INTO v_target_role
  FROM public.profiles
  WHERE id = p_target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  IF p_suspend AND v_target_role = 'admin' THEN
    SELECT count(*)::int INTO v_other_active_admins
    FROM public.profiles
    WHERE role = 'admin'
      AND deleted_at IS NULL
      AND id <> p_target_user_id;

    IF v_other_active_admins = 0 THEN
      RAISE EXCEPTION 'Cannot suspend the last active administrator';
    END IF;
  END IF;

  UPDATE public.profiles
  SET deleted_at = CASE WHEN p_suspend THEN now() ELSE NULL END
  WHERE id = p_target_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_status(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_user_status(uuid, boolean) TO authenticated;

