-- LOOP CHAT — Phase 08 Final Database Migration Reconciliation
-- Run after 0001 through 0007. Idempotent: safe to re-run in Supabase SQL Editor.
-- Removes all obsolete Supabase Auth-dependent policies, Storage policies, and RPCs,
-- locks down table privileges from PUBLIC/anon/authenticated, and hardens server-only RPCs.

-- 1. Ensure custom-auth columns and constraints on profiles
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password_hash text;

-- 2. Remove obsolete Storage RLS policies from 0003 (attachments are authorized via /api/attachments)
DROP POLICY IF EXISTS "chat_attachments_select_participant" ON storage.objects;
DROP POLICY IF EXISTS "chat_attachments_insert_participant" ON storage.objects;
DROP POLICY IF EXISTS "chat_attachments_delete_uploader" ON storage.objects;

-- 3. Remove obsolete Supabase Auth-dependent functions and RPCs in dependency order
DROP FUNCTION IF EXISTS public.search_user_by_id(text);
DROP FUNCTION IF EXISTS public.get_or_create_direct_conversation(uuid);
DROP FUNCTION IF EXISTS public.list_my_conversations();
DROP FUNCTION IF EXISTS public.ack_messages_delivered(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.ack_conversation_read(uuid, timestamptz);
DROP FUNCTION IF EXISTS public.get_admin_stats();
DROP FUNCTION IF EXISTS public.admin_list_users(text, int, int);
DROP FUNCTION IF EXISTS public.admin_set_user_status(uuid, boolean);
DROP FUNCTION IF EXISTS public.is_conversation_participant(uuid);
DROP FUNCTION IF EXISTS public.is_admin();

-- Drop old 3-arg server_ack_read signature if present from 0007
DROP FUNCTION IF EXISTS public.server_ack_read(uuid, uuid, timestamptz);

-- 4. Lock down table privileges for PUBLIC, anon, and authenticated roles
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.conversation_participants FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.message_attachments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.message_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.user_presence FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.app_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.auth_rate_limits FROM PUBLIC, anon, authenticated;

-- Retain public read-only access to app_settings for branding/theme loading
REVOKE ALL ON TABLE public.app_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.app_settings TO anon, authenticated;

-- 5. Atomic server-only rate limit RPC (prevents concurrent bypass)
CREATE OR REPLACE FUNCTION public.server_check_rate_limit(
  p_key text,
  p_max_attempts int,
  p_window_minutes int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_window interval := make_interval(mins => p_window_minutes);
  v_row public.auth_rate_limits%ROWTYPE;
BEGIN
  INSERT INTO public.auth_rate_limits (key, attempts, window_start, blocked_until)
  VALUES (p_key, 1, v_now, NULL)
  ON CONFLICT (key) DO UPDATE SET
    attempts = CASE
      WHEN public.auth_rate_limits.blocked_until IS NOT NULL
        AND public.auth_rate_limits.blocked_until > v_now
        THEN public.auth_rate_limits.attempts
      WHEN (v_now - public.auth_rate_limits.window_start) > v_window
        THEN 1
      ELSE public.auth_rate_limits.attempts + 1
    END,
    window_start = CASE
      WHEN public.auth_rate_limits.blocked_until IS NOT NULL
        AND public.auth_rate_limits.blocked_until > v_now
        THEN public.auth_rate_limits.window_start
      WHEN (v_now - public.auth_rate_limits.window_start) > v_window
        THEN v_now
      ELSE public.auth_rate_limits.window_start
    END,
    blocked_until = CASE
      WHEN public.auth_rate_limits.blocked_until IS NOT NULL
        AND public.auth_rate_limits.blocked_until > v_now
        THEN public.auth_rate_limits.blocked_until
      WHEN (v_now - public.auth_rate_limits.window_start) > v_window
        THEN NULL
      WHEN public.auth_rate_limits.attempts + 1 > p_max_attempts
        THEN v_now + v_window
      ELSE NULL
    END
  RETURNING * INTO v_row;

  IF v_row.blocked_until IS NOT NULL AND v_row.blocked_until > v_now THEN
    RETURN false;
  END IF;

  RETURN v_row.attempts <= p_max_attempts;
END;
$$;

REVOKE ALL ON FUNCTION public.server_check_rate_limit(text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.server_check_rate_limit(text, int, int) TO service_role;

-- 6. Hardened server-only RPCs (service_role only, validates active users & conversation membership)
CREATE OR REPLACE FUNCTION public.server_get_or_create_conversation(
  p_caller_id uuid,
  p_target_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_caller_active boolean;
  v_target_active boolean;
BEGIN
  IF p_caller_id IS NULL OR p_target_user_id IS NULL OR p_caller_id = p_target_user_id THEN
    RAISE EXCEPTION 'Invalid conversation participants';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_caller_id AND deleted_at IS NULL
  ) INTO v_caller_active;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_target_user_id AND deleted_at IS NULL
  ) INTO v_target_active;

  IF NOT v_caller_active OR NOT v_target_active THEN
    RAISE EXCEPTION 'Conversation participant not found or suspended';
  END IF;

  v_low := LEAST(p_caller_id, p_target_user_id);
  v_high := GREATEST(p_caller_id, p_target_user_id);

  INSERT INTO public.conversations (participant_low_id, participant_high_id)
  VALUES (v_low, v_high)
  ON CONFLICT (participant_low_id, participant_high_id) DO NOTHING;

  SELECT c.id INTO v_conv_id
  FROM public.conversations c
  WHERE c.participant_low_id = v_low AND c.participant_high_id = v_high;

  INSERT INTO public.conversation_participants (conversation_id, user_id)
  VALUES (v_conv_id, p_caller_id), (v_conv_id, p_target_user_id)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN v_conv_id;
END;
$$;

REVOKE ALL ON FUNCTION public.server_get_or_create_conversation(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.server_get_or_create_conversation(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.server_ack_delivered(
  p_user_id uuid,
  p_conversation_id uuid,
  p_message_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_authorized boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    JOIN public.profiles p ON p.id = cp.user_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
      AND p.deleted_at IS NULL
  ) INTO v_authorized;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Forbidden: user is not an active participant of this conversation';
  END IF;

  INSERT INTO public.message_receipts (message_id, conversation_id, recipient_id, delivered_at)
  SELECT m.id, m.conversation_id, p_user_id, now()
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.id = ANY(p_message_ids)
    AND m.sender_id <> p_user_id
    AND m.deleted_at IS NULL
  ON CONFLICT (message_id, recipient_id)
  DO UPDATE SET delivered_at = COALESCE(public.message_receipts.delivered_at, EXCLUDED.delivered_at);
END;
$$;

REVOKE ALL ON FUNCTION public.server_ack_delivered(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.server_ack_delivered(uuid, uuid, uuid[]) TO service_role;

-- Deterministic read cursor using (created_at, id)
CREATE OR REPLACE FUNCTION public.server_ack_read(
  p_user_id uuid,
  p_conversation_id uuid,
  p_up_to_created_at timestamptz,
  p_up_to_message_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_remaining int;
  v_authorized boolean;
BEGIN
  IF p_up_to_created_at IS NULL OR p_up_to_message_id IS NULL THEN
    RAISE EXCEPTION 'Read cursor (created_at, id) is required';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    JOIN public.profiles p ON p.id = cp.user_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
      AND p.deleted_at IS NULL
  ) INTO v_authorized;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Forbidden: user is not an active participant of this conversation';
  END IF;

  INSERT INTO public.message_receipts (message_id, conversation_id, recipient_id, delivered_at, read_at)
  SELECT m.id, m.conversation_id, p_user_id, v_now, v_now
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_id <> p_user_id
    AND m.deleted_at IS NULL
    AND (m.created_at, m.id) <= (p_up_to_created_at, p_up_to_message_id)
  ORDER BY m.created_at ASC, m.id ASC
  ON CONFLICT (message_id, recipient_id)
  DO UPDATE SET
    delivered_at = COALESCE(public.message_receipts.delivered_at, EXCLUDED.delivered_at),
    read_at = COALESCE(public.message_receipts.read_at, EXCLUDED.read_at);

  SELECT count(*)::int INTO v_remaining
  FROM public.messages m
  LEFT JOIN public.message_receipts r ON r.message_id = m.id AND r.recipient_id = p_user_id
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_id <> p_user_id
    AND m.deleted_at IS NULL
    AND r.read_at IS NULL;

  UPDATE public.conversation_participants
  SET
    last_read_at = GREATEST(COALESCE(last_read_at, p_up_to_created_at), p_up_to_created_at),
    unread_count = v_remaining
  WHERE conversation_id = p_conversation_id AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.server_ack_read(uuid, uuid, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.server_ack_read(uuid, uuid, timestamptz, uuid) TO service_role;
