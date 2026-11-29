-- Disposable full-replay regression for the Supabase advisor findings fixed in 040.
-- 1. Every foreign key in public has an index whose leading columns cover it
--    (advisor lint 0001, unindexed_foreign_keys).
-- 2. Every public table with RLS enabled has at least one policy
--    (advisor lint 0008, rls_enabled_no_policy).
-- 3. The deny-all policies keep command_log, paper_embeddings and
--    blackout_periods closed to the
--    API roles even if a grant is added by mistake.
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
END $$;

-- Simulate a mistaken grant: the restrictive policy must still hide every row.
INSERT INTO public.command_log (source, name, status)
  VALUES ('slash_command', 'advisor-lints-test', 'success');
GRANT SELECT ON public.command_log, public.paper_embeddings, public.blackout_periods TO authenticated;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.command_log) THEN
    RAISE EXCEPTION 'command_log visible to authenticated despite deny policy';
  END IF;
  IF EXISTS (SELECT 1 FROM public.paper_embeddings) THEN
    RAISE EXCEPTION 'paper_embeddings visible to authenticated despite deny policy';
  END IF;
  IF EXISTS (SELECT 1 FROM public.blackout_periods) THEN
    RAISE EXCEPTION 'blackout_periods visible to authenticated despite deny policy';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'advisor lints: ok'
