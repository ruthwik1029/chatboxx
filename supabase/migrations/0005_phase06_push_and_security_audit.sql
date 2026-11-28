-- LOOP CHAT — Phase 06 Migration
-- Creates push_subscriptions table with strict RLS and applies Phase 06 security/RLS audit hardening.

-- 1. Push subscriptions table
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subs_user_active
  ON public.push_subscriptions (user_id)
  WHERE is_active = true;

CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "push_subscriptions_select_own"
  ON public.push_subscriptions FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "push_subscriptions_insert_own"
  ON public.push_subscriptions FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "push_subscriptions_update_own"
  ON public.push_subscriptions FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "push_subscriptions_delete_own"
  ON public.push_subscriptions FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- 2. Security Audit Hardening: protect immutable message fields on UPDATE
CREATE OR REPLACE FUNCTION public.protect_message_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
      OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
      OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id THEN
      RAISE EXCEPTION 'Forbidden: immutable message fields cannot be modified';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_protect_fields ON public.messages;
CREATE TRIGGER trg_messages_protect_fields
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.protect_message_immutable_fields();

-- 3. Security Audit Hardening: enforce monotonic message_receipts timestamps
CREATE OR REPLACE FUNCTION public.protect_receipt_monotonic()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.message_id IS DISTINCT FROM OLD.message_id
    OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
    OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id THEN
    RAISE EXCEPTION 'Forbidden: receipt identity cannot be modified';
  END IF;

  IF OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS NULL THEN
    NEW.delivered_at := OLD.delivered_at;
  END IF;

  IF OLD.read_at IS NOT NULL AND NEW.read_at IS NULL THEN
    NEW.read_at := OLD.read_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_message_receipts_monotonic ON public.message_receipts;
CREATE TRIGGER trg_message_receipts_monotonic
  BEFORE UPDATE ON public.message_receipts
  FOR EACH ROW EXECUTE FUNCTION public.protect_receipt_monotonic();

