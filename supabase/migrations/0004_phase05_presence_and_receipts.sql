-- LOOP CHAT — Phase 05 Migration
-- Creates user_presence, message_receipts, receipt RPCs, RLS policies, and Realtime publication.

-- 1. User presence table (authoritative last_seen_at & active conversation for push suppression)
CREATE TABLE IF NOT EXISTS public.user_presence (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline')),
  active_conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_user_presence_updated_at
  BEFORE UPDATE ON public.user_presence
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;

CREATE POLICY "user_presence_select_shared"
  ON public.user_presence FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.conversation_participants cp_self
      JOIN public.conversation_participants cp_peer
        ON cp_self.conversation_id = cp_peer.conversation_id
      WHERE cp_self.user_id = auth.uid()
        AND cp_peer.user_id = user_presence.user_id
    )
  );

CREATE POLICY "user_presence_insert_own"
  ON public.user_presence FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_presence_update_own"
  ON public.user_presence FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 2. Message receipts table
CREATE TABLE IF NOT EXISTS public.message_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_message_receipt_recipient UNIQUE (message_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_receipts_conv_recipient
  ON public.message_receipts (conversation_id, recipient_id, read_at);

CREATE TRIGGER trg_message_receipts_updated_at
  BEFORE UPDATE ON public.message_receipts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.message_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "message_receipts_select_participant"
  ON public.message_receipts FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(conversation_id));

CREATE POLICY "message_receipts_insert_recipient"
  ON public.message_receipts FOR INSERT
  TO authenticated
  WITH CHECK (
    recipient_id = auth.uid()
    AND public.is_conversation_participant(conversation_id)
  );

CREATE POLICY "message_receipts_update_recipient"
  ON public.message_receipts FOR UPDATE
  TO authenticated
  USING (
    recipient_id = auth.uid()
    AND public.is_conversation_participant(conversation_id)
  )
  WITH CHECK (
    recipient_id = auth.uid()
    AND public.is_conversation_participant(conversation_id)
  );

-- 3. Delivery acknowledgement RPC (never marks sender's own messages)
CREATE OR REPLACE FUNCTION public.ack_messages_delivered(
  p_conversation_id uuid,
  p_message_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT public.is_conversation_participant(p_conversation_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  INSERT INTO public.message_receipts (message_id, conversation_id, recipient_id, delivered_at)
  SELECT m.id, m.conversation_id, v_caller, now()
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.id = ANY(p_message_ids)
    AND m.sender_id <> v_caller
    AND m.deleted_at IS NULL
  ON CONFLICT (message_id, recipient_id)
  DO UPDATE SET
    delivered_at = COALESCE(public.message_receipts.delivered_at, EXCLUDED.delivered_at);
END;
$$;

REVOKE ALL ON FUNCTION public.ack_messages_delivered(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ack_messages_delivered(uuid, uuid[]) TO authenticated;

-- 4. Read acknowledgement RPC (marks messages read & syncs authoritative unread_count)
CREATE OR REPLACE FUNCTION public.ack_conversation_read(
  p_conversation_id uuid,
  p_up_to_created_at timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_now timestamptz := now();
  v_remaining_unread int;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT public.is_conversation_participant(p_conversation_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  INSERT INTO public.message_receipts (message_id, conversation_id, recipient_id, delivered_at, read_at)
  SELECT m.id, m.conversation_id, v_caller, v_now, v_now
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_id <> v_caller
    AND m.deleted_at IS NULL
    AND m.created_at <= p_up_to_created_at
  ON CONFLICT (message_id, recipient_id)
  DO UPDATE SET
    delivered_at = COALESCE(public.message_receipts.delivered_at, EXCLUDED.delivered_at),
    read_at = COALESCE(public.message_receipts.read_at, EXCLUDED.read_at);

  SELECT count(*)::int INTO v_remaining_unread
  FROM public.messages m
  LEFT JOIN public.message_receipts r
    ON r.message_id = m.id AND r.recipient_id = v_caller
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_id <> v_caller
    AND m.deleted_at IS NULL
    AND r.read_at IS NULL;

  UPDATE public.conversation_participants
  SET
    last_read_at = GREATEST(COALESCE(last_read_at, p_up_to_created_at), p_up_to_created_at),
    unread_count = v_remaining_unread
  WHERE conversation_id = p_conversation_id
    AND user_id = v_caller;
END;
$$;

REVOKE ALL ON FUNCTION public.ack_conversation_read(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ack_conversation_read(uuid, timestamptz) TO authenticated;

-- 5. Enable Supabase Realtime on receipts, presence & participants
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'message_receipts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.message_receipts;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_presence'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_presence;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversation_participants'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_participants;
  END IF;
END $$;

