-- Custom SQL migration file, put your code below! --
-- M3 PR 3: email queue and backups (CLAUDE.md §5.4, §6.5; ADR-009).
--   * claim_notification_emails(): the lock that keeps two overlapping runs of
--     the email job from sending the same notification twice
--   * private bucket `backups` for the weekly JSON export (service role only)
-- Idempotent: it can be applied again.

-- Marks as emailed the given notifications that are still unread and not yet
-- emailed, and returns only those: a concurrent run gets none of them back.
-- The caller sends the emails of the returned ids, and nothing else.
CREATE OR REPLACE FUNCTION public.claim_notification_emails(p_ids uuid[])
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SET search_path = ''
AS $$
  UPDATE public.notifications n
     SET emailed_at = now()
   WHERE n.id = ANY (p_ids)
     AND n.emailed_at IS NULL
     AND n.read_at IS NULL
  RETURNING n.id
$$;
--> statement-breakpoint
-- Only the email job (service role) may call it: it is not a client operation.
REVOKE ALL ON FUNCTION public.claim_notification_emails(uuid[]) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_notification_emails(uuid[]) TO service_role;
--> statement-breakpoint

-- Weekly exports. No policy on storage.objects for this bucket: clients cannot
-- read or write it, only the service role used by the daily job can.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'storage schema not found: bucket backups skipped';
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public)
  VALUES ('backups', 'backups', false)
  ON CONFLICT (id) DO UPDATE SET public = false;
END
$$;
