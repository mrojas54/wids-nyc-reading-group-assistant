-- migrations/040_advisor_fk_indexes_and_deny_policies.sql
-- Clears the Supabase advisor findings from 2026-11-28 that are real, and
-- records the intent behind the ones that are not.
--
-- 1. Unindexed foreign keys (performance advisor, lint 0001). Without an index
--    on the referencing column, deleting or re-keying a member scans the whole
--    referencing table. Three FKs had no covering index in production.
--    The members.vouched_by one restores 023's partial index, which
--    production is missing.
--
-- 2. Nine FK-covering indexes already exist in production but were created
--    outside this folder. A fresh replay of 001-039 lacked them, leaving
--    three more FKs unindexed there (availability, meeting_attendance and
--    volunteers member_id). Five of the nine are on the advisor's "unused"
--    list. They all stay: each one covers a foreign key, so dropping it would just move it to the
--    "unindexed foreign keys" list, and "unused" only means the planner
--    prefers a sequential scan on tables of 2 to 26 rows. IF NOT EXISTS makes
--    a fresh replay match production and leaves production unchanged.
--    paper_socratic_turns_paper_member (016) is also listed as unused; the
--    table is empty, so it stays too.
--
-- 3. RLS enabled, no policy (security advisor, lint 0008) on command_log and
--    paper_embeddings. Both are service-role only by design (003, 033, 038):
--    anon and authenticated hold no table grants and service_role bypasses
--    RLS. A RESTRICTIVE deny-all policy for the API roles states that intent
--    in the schema, keeps the tables closed even if a grant or permissive
--    policy is added by mistake later, and clears the advisor finding.
--    blackout_periods is service-role only too (the portal reads it with the
--    service client), so it gets the same policy. Production also carries a
--    dashboard-made policy "Authenticated can read blackout periods" that no
--    migration created; it is inert because 038 revoked the authenticated
--    grant, and it is dropped here so production matches the repo.
--
-- Not covered here: "Leaked password protection disabled" is an Auth setting,
-- not SQL, and the portal signs members in with email links, not passwords.
--
-- Re-runnable: every statement is IF NOT EXISTS or drop-then-create.

BEGIN;

-- 1. New FK-covering indexes.
-- members.vouched_by: 023 defines idx_members_vouched_by as a partial index
-- (WHERE vouched_by IS NOT NULL), but production never got it. Keep 023's
-- definition, which still serves FK lookups (vouched_by = $1 implies NOT
-- NULL). An index under that name that is invalid or defined differently is
-- dropped first, so IF NOT EXISTS can never keep a wrong or broken one.
DO $$
DECLARE
  expected CONSTANT text := 'CREATE INDEX idx_members_vouched_by ON public.members '
    'USING btree (vouched_by) WHERE (vouched_by IS NOT NULL)';
  cur record;
BEGIN
  SELECT i.indisvalid AND i.indisready AS ok, pg_get_indexdef(i.indexrelid) AS def
    INTO cur
    FROM pg_index i
    WHERE i.indexrelid = to_regclass('public.idx_members_vouched_by');
  IF FOUND AND NOT (cur.ok AND cur.def = expected) THEN
    DROP INDEX public.idx_members_vouched_by;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_members_vouched_by
  ON public.members (vouched_by) WHERE vouched_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_paper_companions_generated_by
  ON public.paper_companions (generated_by);
CREATE INDEX IF NOT EXISTS idx_paper_socratic_turns_member_id
  ON public.paper_socratic_turns (member_id);

-- 2. Indexes that production already has, recorded here for fresh installs.
CREATE INDEX IF NOT EXISTS idx_meetings_leader_id
  ON public.meetings (leader_id);
CREATE INDEX IF NOT EXISTS idx_meetings_planned_by_admin_id
  ON public.meetings (planned_by_admin_id);
CREATE INDEX IF NOT EXISTS idx_paper_suggestions_paper_id
  ON public.paper_suggestions (paper_id);
CREATE INDEX IF NOT EXISTS idx_paper_suggestions_suggested_by
  ON public.paper_suggestions (suggested_by);
CREATE INDEX IF NOT EXISTS idx_paper_topics_topic_id
  ON public.paper_topics (topic_id);
CREATE INDEX IF NOT EXISTS idx_meetings_paper_id
  ON public.meetings (paper_id);
CREATE INDEX IF NOT EXISTS idx_availability_member_id
  ON public.availability (member_id);
CREATE INDEX IF NOT EXISTS idx_meeting_attendance_member_id
  ON public.meeting_attendance (member_id);
CREATE INDEX IF NOT EXISTS idx_volunteers_member_id
  ON public.volunteers (member_id);

-- 3. Explicit deny for the browser roles on service-role-only tables.
DROP POLICY IF EXISTS command_log_service_role_only ON public.command_log;
CREATE POLICY command_log_service_role_only ON public.command_log
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS paper_embeddings_service_role_only ON public.paper_embeddings;
CREATE POLICY paper_embeddings_service_role_only ON public.paper_embeddings
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "Authenticated can read blackout periods" ON public.blackout_periods;
DROP POLICY IF EXISTS blackout_periods_service_role_only ON public.blackout_periods;
CREATE POLICY blackout_periods_service_role_only ON public.blackout_periods
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

COMMENT ON POLICY command_log_service_role_only ON public.command_log IS
  'Audit log is written and read by service_role only. Deny-all for API roles; see migration 040.';
COMMENT ON POLICY paper_embeddings_service_role_only ON public.paper_embeddings IS
  'Embeddings are read by service_role and SECURITY DEFINER search only. Deny-all for API roles; see migration 040.';
COMMENT ON POLICY blackout_periods_service_role_only ON public.blackout_periods IS
  'Blackout windows are read by the portal through the service client only. Deny-all for API roles; see migration 040.';

COMMIT;
