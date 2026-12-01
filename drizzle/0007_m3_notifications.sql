-- Custom SQL migration file, put your code below! --
-- M3 PR 2: followers and in-app notifications (CLAUDE.md §3.4, §5.4; ADR-008).
--   * issue_followers: RLS, automatic rows (creator, assignees, commenters), backfill
--   * notify_issue_event(): the only way notifications are created
--   * notifications: direct inserts from clients are no longer allowed
--   * Realtime: notifications join the publication
-- Idempotent: it can be applied again.

ALTER TABLE public.issue_followers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP TRIGGER IF EXISTS set_updated_at ON public.issue_followers;
--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.issue_followers
FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
--> statement-breakpoint

-- Everyone manages only their own row: following, or muting an issue they were
-- added to automatically. Rows are never deleted by clients (a muted row is what
-- keeps the user from being added again).
DROP POLICY IF EXISTS issue_followers_select ON public.issue_followers;
--> statement-breakpoint
CREATE POLICY issue_followers_select ON public.issue_followers FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
--> statement-breakpoint
DROP POLICY IF EXISTS issue_followers_insert ON public.issue_followers;
--> statement-breakpoint
CREATE POLICY issue_followers_insert ON public.issue_followers FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.can_read_issue(issue_id));
--> statement-breakpoint
DROP POLICY IF EXISTS issue_followers_update ON public.issue_followers;
--> statement-breakpoint
CREATE POLICY issue_followers_update ON public.issue_followers FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.can_read_issue(issue_id));
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Automatic followers. An existing row is left alone, muted or not.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.follow_issue(p_issue_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  INSERT INTO public.issue_followers (issue_id, user_id)
  SELECT p_issue_id, p_user_id
  WHERE p_issue_id IS NOT NULL AND p_user_id IS NOT NULL
  ON CONFLICT (issue_id, user_id) DO NOTHING
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.issues_follow_creator()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.follow_issue(NEW.id, NEW.created_by);
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS issues_follow_creator ON public.issues;
--> statement-breakpoint
CREATE TRIGGER issues_follow_creator AFTER INSERT ON public.issues
FOR EACH ROW EXECUTE FUNCTION private.issues_follow_creator();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.assignees_follow()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.follow_issue(NEW.issue_id, NEW.user_id);
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS assignees_follow ON public.issue_assignees;
--> statement-breakpoint
CREATE TRIGGER assignees_follow AFTER INSERT ON public.issue_assignees
FOR EACH ROW EXECUTE FUNCTION private.assignees_follow();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.commenters_follow()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.follow_issue(NEW.issue_id, NEW.author_id);
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS commenters_follow ON public.comments;
--> statement-breakpoint
CREATE TRIGGER commenters_follow AFTER INSERT ON public.comments
FOR EACH ROW EXECUTE FUNCTION private.commenters_follow();
--> statement-breakpoint

-- Issues that exist already: creators, assignees and commenters follow them.
INSERT INTO public.issue_followers (issue_id, user_id)
SELECT i.id, i.created_by FROM public.issues i WHERE i.created_by IS NOT NULL
UNION
SELECT a.issue_id, a.user_id FROM public.issue_assignees a
UNION
SELECT c.issue_id, c.author_id FROM public.comments c
ON CONFLICT (issue_id, user_id) DO NOTHING;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- notify_issue_event (ADR-008): called by the server actions after a mutation.
-- Who is notified, by kind:
--   mention         the people in p_recipients (they also start following)
--   assigned        the people in p_recipients (new assignees; they follow already)
--   comment         followers that have not muted the issue, except who is
--                   mentioned in that same comment (they get the mention)
--   status_changed  followers that have not muted the issue
--   due_soon        the assignees; only without a user session (daily job)
-- Never the actor. Only people who can read the issue. An unread notification
-- with the same (user, kind, issue, comment) is not created twice.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_issue_event(
  p_issue_id uuid,
  p_kind public.notification_kind,
  p_comment_id uuid DEFAULT NULL,
  p_recipients uuid[] DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_project uuid;
  v_workspace uuid;
  v_private boolean;
  v_count integer;
BEGIN
  SELECT i.project_id, p.workspace_id, p.is_private
    INTO v_project, v_workspace, v_private
  FROM public.issues i JOIN public.projects p ON p.id = i.project_id
  WHERE i.id = p_issue_id;
  IF v_project IS NULL THEN
    RETURN 0;
  END IF;

  IF v_actor IS NULL THEN
    -- No user session: the daily job (service role). Nothing else may act for nobody.
    IF p_kind <> 'due_soon' THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_kind = 'due_soon' OR NOT private.can_write_issue(p_issue_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_comment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.comments c WHERE c.id = p_comment_id AND c.issue_id = p_issue_id
  ) THEN
    RAISE EXCEPTION 'comment does not belong to the issue' USING ERRCODE = '22023';
  END IF;

  WITH candidates AS (
    SELECT DISTINCT u AS user_id
    FROM unnest(
      CASE
        WHEN p_kind IN ('mention', 'assigned') THEN coalesce(p_recipients, '{}'::uuid[])
        WHEN p_kind = 'due_soon' THEN ARRAY(
          SELECT a.user_id FROM public.issue_assignees a WHERE a.issue_id = p_issue_id)
        ELSE ARRAY(
          SELECT f.user_id FROM public.issue_followers f WHERE f.issue_id = p_issue_id AND NOT f.muted)
      END
    ) AS u
  ),
  readers AS (
    SELECT c.user_id
    FROM candidates c
    WHERE c.user_id IS DISTINCT FROM v_actor
      AND EXISTS (
        SELECT 1 FROM public.workspace_members wm
        WHERE wm.workspace_id = v_workspace AND wm.user_id = c.user_id)
      AND (
        NOT v_private
        OR EXISTS (
          SELECT 1 FROM public.project_members pm
          WHERE pm.project_id = v_project AND pm.user_id = c.user_id)
      )
  ),
  followed AS (
    INSERT INTO public.issue_followers (issue_id, user_id)
    SELECT p_issue_id, r.user_id FROM readers r WHERE p_kind IN ('mention', 'assigned')
    ON CONFLICT (issue_id, user_id) DO NOTHING
  )
  INSERT INTO public.notifications (user_id, kind, issue_id, comment_id, actor_id)
  SELECT r.user_id, p_kind, p_issue_id, p_comment_id, v_actor
  FROM readers r
  WHERE NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = r.user_id AND n.kind = p_kind AND n.issue_id = p_issue_id
        AND n.comment_id IS NOT DISTINCT FROM p_comment_id AND n.read_at IS NULL)
    AND NOT (
      p_kind = 'comment' AND p_comment_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = r.user_id AND n.kind = 'mention' AND n.comment_id = p_comment_id)
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notify_issue_event(uuid, public.notification_kind, uuid, uuid[]) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notify_issue_event(uuid, public.notification_kind, uuid, uuid[])
  TO authenticated, service_role;
--> statement-breakpoint

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated, service_role;
--> statement-breakpoint

-- Notifications are written by notify_issue_event only: a client could
-- otherwise invent notifications for a colleague.
DROP POLICY IF EXISTS notifications_insert ON public.notifications;
--> statement-breakpoint

-- Realtime (ADR-006): the bell counts new notifications as they arrive.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END
$$;
