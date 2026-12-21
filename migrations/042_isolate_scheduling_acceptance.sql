-- Only service-role tooling sets this marker. NULL preserves normal meetings.
BEGIN;
ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS test_recipient_id integer
  REFERENCES public.members(id);
CREATE INDEX IF NOT EXISTS idx_meetings_test_recipient_id ON public.meetings(test_recipient_id)
  WHERE test_recipient_id IS NOT NULL;
DROP POLICY IF EXISTS meetings_test_recipient_only ON public.meetings;
CREATE POLICY meetings_test_recipient_only ON public.meetings
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (test_recipient_id IS NULL OR test_recipient_id = (SELECT public.current_member_id()));
COMMENT ON COLUMN public.meetings.test_recipient_id IS
  'Single-recipient scheduling acceptance fixture. Server actions restrict attendance and invitations to this active member; other member sessions cannot read this meeting. NULL is an ordinary full-roster meeting.';
COMMIT;
