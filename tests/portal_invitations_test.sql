-- Run only in the disposable migration fixture. No email or Calendar calls.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'paperpal_retrieval_test' THEN
  RAISE EXCEPTION 'Requires disposable database'; END IF; END $$;
BEGIN;
INSERT INTO public.meetings (type, status, portal_invite_status)
  VALUES ('reading_group', 'scheduled', 'pending') RETURNING id AS invite_meeting_id \gset
INSERT INTO public.meeting_invitation_deliveries (meeting_id, recipient_email)
  VALUES (:invite_meeting_id, 'fixture@example.org');

DO $$ BEGIN
  IF has_table_privilege('anon', 'public.meeting_invitation_deliveries', 'SELECT')
     OR has_table_privilege('authenticated', 'public.meeting_invitation_deliveries', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.meeting_invitation_deliveries', 'UPDATE') THEN
    RAISE EXCEPTION 'Invitation journal grants incorrect';
  END IF;
END $$;

SET LOCAL ROLE service_role;
-- The second concurrent claim cannot acquire a row already in sending.
DO $$ DECLARE n integer; BEGIN
  UPDATE public.meeting_invitation_deliveries SET status='sending'
    WHERE recipient_email='fixture@example.org' AND status IN ('pending','failed');
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'First claim did not acquire one row'; END IF;
  UPDATE public.meeting_invitation_deliveries SET status='sending'
    WHERE recipient_email='fixture@example.org' AND status IN ('pending','failed');
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'Second claim acquired a held row'; END IF;
  BEGIN
    UPDATE public.meeting_invitation_deliveries SET status='sent'
      WHERE recipient_email='fixture@example.org';
    RAISE EXCEPTION 'Sent status accepted without Gmail receipt';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.meeting_invitation_deliveries SET status='sent', gmail_message_id='fixture-gmail-id'
    WHERE recipient_email='fixture@example.org';
END $$;
RESET ROLE;

-- Restrictive denial survives an accidental future grant/allow policy.
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.meeting_invitation_deliveries TO anon, authenticated;
CREATE POLICY fixture_allow_all ON public.meeting_invitation_deliveries
  FOR SELECT TO anon, authenticated USING (true);
SET LOCAL ROLE anon;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.meeting_invitation_deliveries) THEN
  RAISE EXCEPTION 'Invitation journal visible to anon'; END IF; END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.meeting_invitation_deliveries) THEN
  RAISE EXCEPTION 'Invitation journal visible to authenticated'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM public.meeting_invitation_deliveries WHERE gmail_message_id='fixture-gmail-id') THEN
  RAISE EXCEPTION 'Non-vacuous journal seed check failed'; END IF; END $$;
ROLLBACK;
\echo 'portal invitations: ok'
