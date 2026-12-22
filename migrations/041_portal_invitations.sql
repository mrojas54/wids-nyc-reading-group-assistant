-- Additive, no backfill. Historical/manual bookings keep NULL status and
-- cannot accidentally be invited again by the portal retry action.
BEGIN;
ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS portal_invite_status text
  CHECK (portal_invite_status IN ('pending', 'accepted', 'needs_action'));

CREATE TABLE IF NOT EXISTS public.meeting_invitation_deliveries (
  meeting_id integer NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  recipient_email text NOT NULL CHECK (recipient_email = lower(btrim(recipient_email))),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'unknown')),
  gmail_message_id text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (meeting_id, recipient_email),
  CHECK ((status = 'sent') = (gmail_message_id IS NOT NULL))
);
ALTER TABLE public.meeting_invitation_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meeting_invitation_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_invitation_deliveries TO service_role;
DROP POLICY IF EXISTS meeting_invitation_deliveries_service_only ON public.meeting_invitation_deliveries;
CREATE POLICY meeting_invitation_deliveries_service_only ON public.meeting_invitation_deliveries
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
COMMENT ON TABLE public.meeting_invitation_deliveries IS
  'Portal RSVP-email attempts. sent means Gmail accepted with a saved message id, not inbox delivery. sending/unknown require manual reconciliation and must never be automatically retried.';
COMMENT ON COLUMN public.meetings.portal_invite_status IS
  'Portal scheduling only. accepted means Calendar and Gmail API receipts saved, not recipient delivery. NULL means historical/manual booking; never auto-send.';
COMMIT;
