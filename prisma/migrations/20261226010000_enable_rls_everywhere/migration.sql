-- Supabase serves every table in "public" through its own web API, readable by
-- anyone with the project's public key unless row-level security is on. The app
-- never uses that API, so: security on for every table, no policies, no access.
--
-- The app is unaffected only if it connects as the tables' owner (or a role
-- that bypasses RLS). CHECK FIRST, using the app's own connection string:
--   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, current_user,
--          (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass
--   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--   WHERE n.nspname = 'public' AND c.relkind = 'r';
-- Every row must show owner = current_user, or bypass = true.
--
-- Undo for one table: ALTER TABLE "Name" DISABLE ROW LEVEL SECURITY;
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
