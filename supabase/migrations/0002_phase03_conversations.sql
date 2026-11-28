-- LOOP CHAT — Phase 03 Migration
-- Creates conversations, conversation_participants, RLS policies, and discovery/chat RPCs.

-- 1. Conversations table (enforces unique 1:1 pairs via canonical ordering)
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_low_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  participant_high_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_message_id uuid,
  last_message_preview text,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_conversations_distinct_order CHECK (participant_low_id < participant_high_id),
  CONSTRAINT uq_conversations_pair UNIQUE (participant_low_id, participant_high_id)
);

CREATE INDEX IF NOT EXISTS idx_conversations_last_activity
  ON public.conversations (COALESCE(last_message_at, created_at) DESC);

CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Conversation participants table
CREATE TABLE IF NOT EXISTS public.conversation_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at timestamptz,
  unread_count int NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  is_muted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_conversation_participant UNIQUE (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user
  ON public.conversation_participants (user_id, conversation_id);

CREATE TRIGGER trg_conversation_participants_updated_at
  BEFORE UPDATE ON public.conversation_participants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Membership helper (SECURITY DEFINER avoids recursive RLS)
CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = auth.uid()
  );
$$;

-- 4. Row Level Security
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "conversations_select_participant"
  ON public.conversations FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(id));

CREATE POLICY "conversation_participants_select_participant"
  ON public.conversation_participants FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(conversation_id));

CREATE POLICY "conversation_participants_update_own"
  ON public.conversation_participants FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Allow users to read profiles of people they share a conversation with
CREATE POLICY "profiles_select_shared_conversation"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.conversation_participants cp_self
      JOIN public.conversation_participants cp_peer
        ON cp_self.conversation_id = cp_peer.conversation_id
      WHERE cp_self.user_id = auth.uid()
        AND cp_peer.user_id = profiles.id
    )
  );

-- 5. Exact, case-insensitive username search RPC (excludes caller & deleted accounts)
CREATE OR REPLACE FUNCTION public.search_user_by_id(p_query text)
RETURNS TABLE (
  id uuid,
  user_id text,
  display_name text,
  avatar_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_clean text := lower(trim(coalesce(p_query, '')));
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF v_clean = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.id, p.user_id, p.display_name, p.avatar_url
  FROM public.profiles p
  WHERE p.user_id_lower = v_clean
    AND p.id <> v_caller
    AND p.deleted_at IS NULL
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.search_user_by_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_user_by_id(text) TO authenticated;

-- 6. Atomic, race-safe direct conversation creation RPC
CREATE OR REPLACE FUNCTION public.get_or_create_direct_conversation(p_target_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_target_exists boolean;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_target_user_id IS NULL OR p_target_user_id = v_caller THEN
    RAISE EXCEPTION 'Cannot start a conversation with yourself';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_target_user_id AND deleted_at IS NULL
  ) INTO v_target_exists;

  IF NOT v_target_exists THEN
    RAISE EXCEPTION 'Target user not found';
  END IF;

  v_low := LEAST(v_caller, p_target_user_id);
  v_high := GREATEST(v_caller, p_target_user_id);

  INSERT INTO public.conversations (participant_low_id, participant_high_id)
  VALUES (v_low, v_high)
  ON CONFLICT (participant_low_id, participant_high_id) DO NOTHING;

  SELECT c.id INTO v_conv_id
  FROM public.conversations c
  WHERE c.participant_low_id = v_low
    AND c.participant_high_id = v_high;

  INSERT INTO public.conversation_participants (conversation_id, user_id)
  VALUES (v_conv_id, v_caller), (v_conv_id, p_target_user_id)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN v_conv_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_direct_conversation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_conversation(uuid) TO authenticated;

-- 7. List caller's conversations sorted by latest activity
CREATE OR REPLACE FUNCTION public.list_my_conversations()
RETURNS TABLE (
  id uuid,
  peer_id uuid,
  peer_username text,
  peer_display_name text,
  peer_avatar_url text,
  last_message_preview text,
  last_message_at timestamptz,
  unread_count int,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    p.id AS peer_id,
    p.user_id AS peer_username,
    p.display_name AS peer_display_name,
    p.avatar_url AS peer_avatar_url,
    c.last_message_preview,
    c.last_message_at,
    cp_self.unread_count,
    c.created_at
  FROM public.conversation_participants cp_self
  JOIN public.conversations c ON c.id = cp_self.conversation_id
  JOIN public.conversation_participants cp_peer
    ON cp_peer.conversation_id = c.id AND cp_peer.user_id <> auth.uid()
  JOIN public.profiles p ON p.id = cp_peer.user_id
  WHERE cp_self.user_id = auth.uid()
  ORDER BY COALESCE(c.last_message_at, c.created_at) DESC;
$$;

REVOKE ALL ON FUNCTION public.list_my_conversations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_my_conversations() TO authenticated;

