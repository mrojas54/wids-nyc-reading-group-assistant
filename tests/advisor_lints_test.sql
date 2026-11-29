-- Disposable full-replay regression for the Supabase advisor findings fixed in 040.
-- 1. Every foreign key in public has a valid, ready index whose leading
--    columns cover it (advisor lint 0001, unindexed_foreign_keys), and
--    idx_members_vouched_by has exactly 023's partial definition.
-- 2. Every public table with RLS enabled has at least one policy
--    (advisor lint 0008, rls_enabled_no_policy).
-- 3. The RESTRICTIVE deny-all policies keep command_log, paper_embeddings
--    and blackout_periods closed to anon and authenticated, even next to a
--    mistaken grant and a permissive allow-all policy.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'paperpal_retrieval_test' THEN
  RAISE EXCEPTION 'Requires disposable database'; END IF; END $$;
BEGIN;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
    FROM pg_constraint c
    WHERE c.contype = 'f'
      AND c.connamespace = 'public'::regnamespace
      AND NOT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indrelid = c.conrelid
          AND i.indisvalid AND i.indisready
          AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey
      )
  LOOP
    RAISE EXCEPTION 'Unindexed foreign key % on %', r.conname, r.tbl;
  END LOOP;

  FOR r IN
    SELECT t.oid::regclass AS tbl
    FROM pg_class t
    WHERE t.relnamespace = 'public'::regnamespace
      AND t.relkind = 'r'
      AND t.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = t.oid)
  LOOP
    RAISE EXCEPTION 'RLS enabled with no policy on %', r.tbl;
  END LOOP;

  IF (SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i
      WHERE i.indexrelid = to_regclass('public.idx_members_vouched_by')
        AND i.indisvalid AND i.indisready) IS DISTINCT FROM
     'CREATE INDEX idx_members_vouched_by ON public.members USING btree (vouched_by) WHERE (vouched_by IS NOT NULL)'
  THEN
    RAISE EXCEPTION 'idx_members_vouched_by missing, invalid or not 023''s partial definition';
  END IF;
END $$;

-- Simulate a later mistake: grants plus permissive allow-all policies for both
-- API roles. Only a RESTRICTIVE deny policy keeps every row hidden; a
-- permissive USING (false) would be OR-ed away and this block would fail.
INSERT INTO public.command_log (source, name, status)
  VALUES ('slash_command', 'advisor-lints-test', 'success');
WITH p AS (INSERT INTO public.papers (title) VALUES ('advisor-lints-test') RETURNING id)
INSERT INTO public.paper_embeddings (paper_id, model, vector)
  SELECT id, 'advisor-lints-test', '[1,2,3]'::vector FROM p;
INSERT INTO public.blackout_periods (range_start, range_end, reason)
  VALUES ('2030-01-01', '2030-01-02', 'advisor-lints-test');
DO $$
DECLARE t text;
BEGIN
  GRANT USAGE ON SCHEMA public TO anon, authenticated;
  FOREACH t IN ARRAY ARRAY['command_log', 'paper_embeddings', 'blackout_periods'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policy
                   WHERE polrelid = format('public.%I', t)::regclass
                     AND polname = t || '_service_role_only'
                     AND NOT polpermissive) THEN
      RAISE EXCEPTION '%_service_role_only is missing or not RESTRICTIVE', t;
    END IF;
    EXECUTE format('GRANT SELECT ON public.%I TO anon, authenticated', t);
    EXECUTE format('CREATE POLICY advisor_lints_allow_all ON public.%I '
                   'FOR SELECT TO anon, authenticated USING (true)', t);
  END LOOP;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.command_log) OR EXISTS (SELECT 1 FROM public.paper_embeddings)
     OR EXISTS (SELECT 1 FROM public.blackout_periods) THEN
    RAISE EXCEPTION 'service-role-only table visible to anon despite deny policy';
  END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.command_log) OR EXISTS (SELECT 1 FROM public.paper_embeddings)
     OR EXISTS (SELECT 1 FROM public.blackout_periods) THEN
    RAISE EXCEPTION 'service-role-only table visible to authenticated despite deny policy';
  END IF;
END $$;
RESET ROLE;
-- Sanity: the seeded rows exist, so the checks above were not vacuous.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.command_log WHERE name = 'advisor-lints-test')
     OR NOT EXISTS (SELECT 1 FROM public.paper_embeddings WHERE model = 'advisor-lints-test')
     OR NOT EXISTS (SELECT 1 FROM public.blackout_periods WHERE reason = 'advisor-lints-test') THEN
    RAISE EXCEPTION 'advisor lints seed rows missing';
  END IF;
END $$;
ROLLBACK;
\echo 'advisor lints: ok'
