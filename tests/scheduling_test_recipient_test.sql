\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'paperpal_retrieval_test' THEN
  RAISE EXCEPTION 'Requires disposable database'; END IF; END $$;
BEGIN;
INSERT INTO auth.users(id) VALUES
 ('10000000-0000-0000-0000-000000004201'), ('10000000-0000-0000-0000-000000004202');
INSERT INTO public.members(name,email,auth_user_id)
 VALUES ('Test recipient','acceptance-recipient@example.org','10000000-0000-0000-0000-000000004201') RETURNING id AS test_member_id \gset
INSERT INTO public.members(name,email,auth_user_id)
 VALUES ('Other member','acceptance-other@example.org','10000000-0000-0000-0000-000000004202');
INSERT INTO public.meetings(type,status,test_recipient_id)
 VALUES ('reading_group','prep',:test_member_id) RETURNING id AS test_meeting_id \gset
INSERT INTO public.meetings(type,status)
 VALUES ('reading_group','prep') RETURNING id AS normal_meeting_id \gset
SELECT set_config('wids.test_meeting_id', :'test_meeting_id', true);
SELECT set_config('wids.normal_meeting_id', :'normal_meeting_id', true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000004201',true);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.meetings WHERE id=current_setting('wids.test_meeting_id')::int)
     OR NOT EXISTS (SELECT 1 FROM public.meetings WHERE id=current_setting('wids.normal_meeting_id')::int) THEN
    RAISE EXCEPTION 'Test recipient must see test and ordinary meetings';
  END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000004202',true);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.meetings WHERE id=current_setting('wids.test_meeting_id')::int)
     OR NOT EXISTS (SELECT 1 FROM public.meetings WHERE id=current_setting('wids.normal_meeting_id')::int) THEN
    RAISE EXCEPTION 'Other members must see only the ordinary meeting';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'scheduling test recipient isolation: ok'
