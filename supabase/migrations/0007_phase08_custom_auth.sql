-- LOOP CHAT — Phase 08 Migration
-- Transitions authentication to custom app-managed accounts (no Supabase Auth dependency),
-- adds app_sessions for HTTP-only session validation, adds typing_in_conversation_id to user_presence,
-- and locks down direct client/anon access to all private tables.

-- 1. Decouple profiles from auth.users and store bcrypt password_hash
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password_hash text;

-- 2. Custom sessions table (supports separate 'user' and 'admin' HTTP-only sessions)
CREATE TABLE IF NOT EXISTS public.app_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_type text NOT NULL CHECK (session_type IN ('user', 'admin')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_sessions_token_active
  ON public.app_sessions (token_hash)
  WHERE revoked_at IS NULL;

-- 3. Add typing indicator columns to user_presence (for authenticated server-side sync)
ALTER TABLE public.user_presence
  ADD COLUMN IF NOT EXISTS typing_in_conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS typing_updated_at timestamptz;

-- 4. Lock down direct client/anon access to private tables (all private ops go via Vercel APIs using service_role)
ALTER TABLE public.app_sessions ENABLE ROW LEVEL SECURITY;

-- Drop old Supabase Auth-dependent client policies on private tables
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_shared_conversation" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;

DROP POLICY IF EXISTS "conversations_select_participant" ON public.conversations;
DROP POLICY IF EXISTS "conversation_participants_select_participant" ON public.conversation_participants;
DROP POLICY IF EXISTS "conversation_participants_update_own" ON public.conversation_participants;

DROP POLICY IF EXISTS "messages_select_participant" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_participant" ON public.messages;
DROP POLICY IF EXISTS "messages_update_sender" ON public.messages;

DROP POLICY IF EXISTS "attachments_select_participant" ON public.message_attachments;
DROP POLICY IF EXISTS "attachments_insert_participant" ON public.message_attachments;

DROP POLICY IF EXISTS "message_receipts_select_participant" ON public.message_receipts;
DROP POLICY IF EXISTS "message_receipts_insert_recipient" ON public.message_receipts;
DROP POLICY IF EXISTS "message_receipts_update_recipient" ON public.message_receipts;

DROP POLICY IF EXISTS "user_presence_select_shared" ON public.user_presence;
DROP POLICY IF EXISTS "user_presence_insert_own" ON public.user_presence;
DROP POLICY IF EXISTS "user_presence_update_own" ON public.user_presence;

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_insert_own" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_update_own" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON public.push_subscriptions;

DROP POLICY IF EXISTS "app_settings_update_admin" ON public.app_settings;

-- Remove private tables from public Realtime publication
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['messages', 'conversations', 'message_receipts', 'user_presence', 'conversation_participants', 'app_settings']
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- 5. Server-side helper RPCs for custom auth user IDs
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
BEGIN
  IF p_caller_id IS NULL OR p_target_user_id IS NULL OR p_caller_id = p_target_user_id THEN
    RAISE EXCEPTION 'Invalid conversation participants';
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

REVOKE ALL ON FUNCTION public.server_get_or_create_conversation(uuid, uuid) FROM PUBLIC;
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
BEGIN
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

REVOKE ALL ON FUNCTION public.server_ack_delivered(uuid, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.server_ack_delivered(uuid, uuid, uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.server_ack_read(
  p_user_id uuid,
  p_conversation_id uuid,
  p_up_to_created_at timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_remaining int;
BEGIN
  INSERT INTO public.message_receipts (message_id, conversation_id, recipient_id, delivered_at, read_at)
  SELECT m.id, m.conversation_id, p_user_id, v_now, v_now
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_id <> p_user_id
    AND m.deleted_at IS NULL
    AND m.created_at <= p_up_to_created_at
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

REVOKE ALL ON FUNCTION public.server_ack_read(uuid, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.server_ack_read(uuid, uuid, timestamptz) TO service_role;

