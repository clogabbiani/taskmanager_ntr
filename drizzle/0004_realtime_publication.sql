-- Custom SQL migration file, put your code below! --
-- M2: Supabase Realtime (postgres_changes) on the tables the project views
-- listen to (ADR-006). Supabase creates the `supabase_realtime` publication on
-- every project; it is created here only where missing (plain Postgres, tests).
-- Idempotent: tables already in the publication are left alone.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
END
$$;
--> statement-breakpoint

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['issues', 'issue_assignees', 'issue_labels', 'statuses'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END
$$;
