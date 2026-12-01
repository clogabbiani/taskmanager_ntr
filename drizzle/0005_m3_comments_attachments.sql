-- Custom SQL migration file, put your code below! --
-- M3 PR 1: comments and attachments (CLAUDE.md §3.4, §3.5, §5.3; ADR-010).
--   * comments: issue and author of a comment never change
--   * attach_to_comment(): links files uploaded while writing to the new comment
--   * Storage: private bucket `attachments` and policies on storage.objects that
--     follow the issue named in the object path
--   * Realtime: comments and attachments join the publication
-- Idempotent: it can be applied again.

CREATE OR REPLACE FUNCTION private.comments_guard()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.issue_id IS DISTINCT FROM OLD.issue_id OR NEW.author_id IS DISTINCT FROM OLD.author_id THEN
    RAISE EXCEPTION 'a comment cannot change issue or author' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS comments_guard ON public.comments;
--> statement-breakpoint
CREATE TRIGGER comments_guard
BEFORE UPDATE ON public.comments
FOR EACH ROW EXECUTE FUNCTION private.comments_guard();
--> statement-breakpoint

-- Files dropped or pasted in the comment editor are uploaded (and get their
-- attachments row) before the comment exists. Once it is saved, its author
-- links them: only their own files, of the same issue, not linked yet.
CREATE OR REPLACE FUNCTION public.attach_to_comment(p_comment_id uuid, p_attachment_ids uuid[])
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_issue uuid;
  v_author uuid;
  v_count integer;
BEGIN
  SELECT c.issue_id, c.author_id INTO v_issue, v_author FROM public.comments c WHERE c.id = p_comment_id;
  IF v_issue IS NULL
     OR v_author IS DISTINCT FROM (SELECT auth.uid())
     OR NOT private.can_write_issue(v_issue) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.attachments a
     SET comment_id = p_comment_id
   WHERE a.id = ANY (p_attachment_ids)
     AND a.issue_id = v_issue
     AND a.uploaded_by = v_author
     AND a.comment_id IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.attach_to_comment(uuid, uuid[]) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.attach_to_comment(uuid, uuid[]) TO authenticated, service_role;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Storage. Object path (ADR-010): workspace/<workspace>/issue/<issue>/<uuid>-<file name>
-- ---------------------------------------------------------------------------

-- Issue named in an object path; NULL when the path has another shape or the
-- workspace in it is not the one of the issue.
CREATE OR REPLACE FUNCTION private.attachment_path_issue(p_name text)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_issue uuid;
BEGIN
  IF p_name IS NULL OR p_name !~ ('^workspace/' || v_uuid || '/issue/' || v_uuid || '/[^/]+$') THEN
    RETURN NULL;
  END IF;
  v_issue := split_part(p_name, '/', 4)::uuid;
  IF private.project_workspace(private.issue_project(v_issue)) IS DISTINCT FROM split_part(p_name, '/', 2)::uuid THEN
    RETURN NULL;
  END IF;
  RETURN v_issue;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.can_read_attachment_object(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(private.can_read_issue(private.attachment_path_issue(p_name)), false)
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.can_write_attachment_object(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(private.can_write_issue(private.attachment_path_issue(p_name)), false)
$$;
--> statement-breakpoint

-- Who removes a file: whoever uploaded it (also when the upload was never
-- confirmed with a row) and the admins of the project.
CREATE OR REPLACE FUNCTION private.can_delete_attachment_object(p_name text, p_owner_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT private.can_write_attachment_object(p_name)
     AND (
       p_owner_id = (SELECT auth.uid())::text
       OR private.can_admin_issue(private.attachment_path_issue(p_name))
       OR EXISTS (
         SELECT 1 FROM public.attachments a
         WHERE a.storage_path = p_name AND a.uploaded_by = (SELECT auth.uid())
       )
     )
$$;
--> statement-breakpoint

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated, service_role;
--> statement-breakpoint

-- Bucket and policies exist only where Supabase Storage does (not in a plain Postgres).
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage schema not found: bucket and storage policies skipped';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit)
  VALUES ('attachments', 'attachments', false, 26214400)
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 26214400;

  EXECUTE 'DROP POLICY IF EXISTS attachments_objects_select ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS attachments_objects_insert ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS attachments_objects_delete ON storage.objects';

  EXECUTE $policy$
    CREATE POLICY attachments_objects_select ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'attachments' AND private.can_read_attachment_object(name))
  $policy$;
  EXECUTE $policy$
    CREATE POLICY attachments_objects_insert ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'attachments' AND private.can_write_attachment_object(name))
  $policy$;
  EXECUTE $policy$
    CREATE POLICY attachments_objects_delete ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'attachments' AND private.can_delete_attachment_object(name, owner_id))
  $policy$;
END
$$;
--> statement-breakpoint

-- Realtime (ADR-006): new comments and files show up without reloading.
DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  FOREACH t IN ARRAY ARRAY['comments', 'attachments'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END
$$;
