"use client";

/**
 * Comments of an issue (CLAUDE.md §5.3): chronological list, Markdown editor
 * with @mentions, files dropped or pasted in the editor, edit and delete of
 * one's own comments (admins: of all). No nested threads in Phase 1.
 */
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/components/app-shell/app-context";
import { deleteAttachment } from "@/features/attachments/actions";
import { AttachButtons, AttachmentChips } from "@/features/attachments/components/attachments";
import { DropZone } from "@/features/attachments/components/drop-zone";
import { attachmentUrl } from "@/features/attachments/files";
import type { AttachmentRow } from "@/features/attachments/model";
import { attachmentKeys } from "@/features/attachments/queries";
import type { Uploader } from "@/features/attachments/use-upload";
import { UserAvatar } from "@/features/issues/components/bits";
import { editorExtensions, MarkdownView, PROSE, Toolbar } from "@/features/issues/components/description-editor";
import { toastError, unwrap, useMembers } from "@/features/issues/hooks";
import { queryKeys } from "@/features/issues/queries";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { EMPTY } from "@/lib/empty";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { cn } from "@/lib/utils";
import { createComment, deleteComment, updateComment } from "../actions";
import type { MentionSource } from "../mention-extension";
import { canManageComment, type CommentRow } from "../model";
import { commentKeys, fetchComments } from "../queries";

const imagesOf = (files: FileList | null | undefined) =>
  Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));

/**
 * Markdown editor of a comment. Ctrl/Cmd+Enter submits. With `upload`, images
 * pasted from the clipboard and files dropped on it are sent as attachments;
 * a pasted image also leaves a link where the cursor is.
 */
function CommentEditor({
  initial = "",
  label,
  submitLabel,
  mentions,
  busy,
  autoFocus,
  upload,
  onAttached,
  onSubmit,
  onCancel,
  children,
}: {
  initial?: string;
  label: string;
  submitLabel: string;
  mentions: MentionSource;
  /** Disables the submit button (request or upload in flight). */
  busy: boolean;
  autoFocus?: boolean;
  upload?: Uploader["upload"];
  onAttached?: (attachments: AttachmentRow[]) => void;
  /** Resolves to true when the comment was saved (the editor is then cleared). */
  onSubmit: (markdown: string) => Promise<boolean>;
  onCancel?: () => void;
  /** Rendered between the text and the buttons (files waiting to be sent). */
  children?: React.ReactNode;
}) {
  const [empty, setEmpty] = useState(!initial.trim());
  // The editor is configured once: its handlers reach the latest props through this ref.
  const latest = useRef({ upload, onAttached });
  useEffect(() => {
    latest.current = { upload, onAttached };
  });

  const editor = useEditor({
    extensions: editorExtensions(mentions),
    content: initial,
    contentType: "markdown",
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    onCreate: ({ editor: e }) => setEmpty(e.isEmpty),
    onUpdate: ({ editor: e }) => setEmpty(e.isEmpty),
    editorProps: {
      attributes: {
        class: cn(PROSE, "min-h-20 p-3 outline-none"),
        "aria-label": label,
        "aria-multiline": "true",
      },
      handlePaste: (_view, event) => {
        const images = imagesOf(event.clipboardData?.files);
        if (images.length === 0 || !latest.current.upload) return false;
        event.preventDefault();
        void attach(images, true);
        return true;
      },
      // Files dropped on the text are handled by the DropZone around the editor.
      handleDrop: (_view, event) => Array.from(event.dataTransfer?.types ?? []).includes("Files"),
    },
  });

  const attach = async (files: File[], link: boolean) => {
    const uploadFiles = latest.current.upload;
    if (!uploadFiles) return;
    const done = await uploadFiles(files, { silent: true });
    if (done.length === 0) return;
    latest.current.onAttached?.(done);
    if (link && editor && !editor.isDestroyed) {
      editor
        .chain()
        .focus()
        .insertContent(
          done.flatMap((a) => [
            { type: "text", text: a.file_name, marks: [{ type: "link", attrs: { href: attachmentUrl(a.id) } }] },
            { type: "text", text: " " },
          ]),
        )
        .run();
    }
  };

  const submit = async () => {
    if (!editor || editor.isEmpty || busy) return;
    const markdown = editor.getMarkdown().trim();
    if (!markdown) return;
    if ((await onSubmit(markdown)) && !editor.isDestroyed) {
      editor.commands.clearContent();
      setEmpty(true);
    }
  };

  if (!editor) return <div className="h-32 rounded-md border" aria-hidden="true" />;

  const body = (
    <div
      className="focus-within:ring-ring/50 bg-background rounded-md border focus-within:ring-3"
      data-testid="comment-editor"
      onKeyDown={(e) => {
        // Keys typed in a popover (portalled outside this element) are not for the editor.
        if (!e.currentTarget.contains(e.target as Node)) return;
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void submit();
        }
        if (e.key === "Escape" && !e.defaultPrevented && onCancel) {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <Toolbar editor={editor} label={label}>
        {upload ? <AttachButtons compact onFiles={(files) => void attach(files, false)} /> : null}
      </Toolbar>
      <div className="relative">
        <EditorContent editor={editor} className="relative" />
        {empty ? (
          <p aria-hidden="true" className="text-muted-foreground pointer-events-none absolute top-3 left-3 text-sm">
            {it.comments.placeholder}
          </p>
        ) : null}
      </div>
      {children ? <div className="px-3 pb-2">{children}</div> : null}
      <div className="flex items-center justify-end gap-2 border-t p-2">
        <span className="text-muted-foreground mr-auto hidden text-xs sm:inline">{it.comments.sendHint}</span>
        {onCancel ? (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {it.issue.cancel}
          </Button>
        ) : null}
        <Button type="button" size="sm" disabled={empty || busy} onClick={() => void submit()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {submitLabel}
        </Button>
      </div>
    </div>
  );

  return upload ? (
    <DropZone hint={it.attachments.dropHintComment} onFiles={(files) => void attach(files, false)}>
      {body}
    </DropZone>
  ) : (
    body
  );
}

function CommentItem({
  comment,
  author,
  attachments,
  canManage,
  mentions,
  onDelete,
}: {
  comment: CommentRow;
  author: { display_name: string; avatar_url: string | null } | undefined;
  attachments: readonly AttachmentRow[];
  canManage: boolean;
  mentions: MentionSource;
  onDelete: (comment: CommentRow) => void;
}) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const name = author?.display_name ?? it.comments.unknownAuthor;

  const save = useMutation({
    mutationFn: (body_md: string) => unwrap(updateComment({ id: comment.id, body_md })),
    onSuccess: () => {
      toast.success(it.comments.saved);
      setEditing(false);
    },
    onError: toastError,
    onSettled: () => void qc.invalidateQueries({ queryKey: commentKeys.list(comment.issue_id) }),
  });

  return (
    <li className="flex gap-2.5" data-testid="comment" data-comment={comment.id}>
      <UserAvatar user={author ?? { display_name: name, avatar_url: null }} className="mt-0.5 size-7" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="font-medium">{name}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <time dateTime={comment.created_at} className="text-muted-foreground text-xs" tabIndex={0}>
                {formatRelative(comment.created_at)}
              </time>
            </TooltipTrigger>
            <TooltipContent>{formatDateTime(comment.created_at)}</TooltipContent>
          </Tooltip>
          {comment.edited_at ? (
            <span
              className="text-muted-foreground text-xs"
              title={t(it.comments.editedAt, { date: formatDateTime(comment.edited_at) })}
            >
              · {it.comments.edited}
            </span>
          ) : null}
          {canManage && !editing ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto size-6"
                  aria-label={t(it.comments.menu, { name })}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <Pencil />
                  {it.comments.edit}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(comment)}>
                  <Trash2 />
                  {it.comments.delete}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {editing ? (
          <CommentEditor
            initial={comment.body_md}
            label={it.comments.editLabel}
            submitLabel={it.issue.save}
            mentions={mentions}
            busy={save.isPending}
            autoFocus
            onCancel={() => setEditing(false)}
            onSubmit={async (markdown) => {
              try {
                await save.mutateAsync(markdown);
              } catch {
                // Reported by the mutation; the editor stays open with the text.
              }
              return false;
            }}
          />
        ) : (
          <MarkdownView markdown={comment.body_md} className="break-words" />
        )}
        <AttachmentChips attachments={attachments} />
      </div>
    </li>
  );
}

export function IssueComments({
  issueId,
  canComment,
  mentions,
  attachments,
  uploader,
}: {
  issueId: string;
  canComment: boolean;
  mentions: MentionSource;
  /** Attachments of the issue: those sent with a comment are shown under it. */
  attachments: readonly AttachmentRow[];
  uploader: Uploader;
}) {
  const { member } = useApp();
  const supabase = useSupabase();
  const qc = useQueryClient();
  const { data: comments = EMPTY, isLoading } = useQuery({
    queryKey: commentKeys.list(issueId),
    queryFn: () => fetchComments(supabase, issueId),
  });
  const { data: members = EMPTY } = useMembers();
  const [confirm, setConfirm] = useState<CommentRow | null>(null);
  /** Files uploaded from the editor, waiting for the comment they belong to. */
  const [draftFiles, setDraftFiles] = useState<AttachmentRow[]>([]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: commentKeys.list(issueId) });
    void qc.invalidateQueries({ queryKey: attachmentKeys.list(issueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.activity(issueId) });
  };

  const create = useMutation({
    mutationFn: (body_md: string) =>
      unwrap(createComment({ issue_id: issueId, body_md, attachment_ids: draftFiles.map((a) => a.id) })),
    onSuccess: (comment) => {
      setDraftFiles([]);
      qc.setQueryData<CommentRow[]>(commentKeys.list(issueId), (list = []) =>
        list.some((c) => c.id === comment.id) ? list : [...list, comment],
      );
    },
    onError: toastError,
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: (comment: CommentRow) => unwrap(deleteComment(comment.id)),
    onSuccess: () => {
      toast.success(it.comments.deleted);
      setConfirm(null);
    },
    onError: toastError,
    onSettled: refresh,
  });

  const removeDraftFile = (attachment: AttachmentRow) => {
    setDraftFiles((list) => list.filter((a) => a.id !== attachment.id));
    void deleteAttachment(attachment.id).then(refresh);
  };

  // Oldest first: the list opens on the latest comment and follows new ones.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [issueId, comments.length]);

  const memberById = new Map(members.map((m) => [m.id, m]));
  const draftIds = new Set(draftFiles.map((a) => a.id));

  return (
    <section className="flex flex-col gap-3" aria-labelledby="comments-title">
      <h3 id="comments-title" className="text-sm font-semibold">
        {it.comments.title}
        {comments.length > 0 ? (
          <span className="text-muted-foreground ml-1.5 font-normal">{comments.length}</span>
        ) : null}
      </h3>

      {isLoading ? (
        <p className="text-muted-foreground text-sm">{it.issue.loading}</p>
      ) : comments.length === 0 ? (
        <p className="text-muted-foreground text-sm">{it.comments.empty}</p>
      ) : (
        <ol
          ref={list}
          data-testid="comment-list"
          className="flex max-h-[32rem] flex-col gap-4 overflow-y-auto pr-1"
          aria-label={it.comments.title}
        >
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              author={memberById.get(comment.author_id)}
              attachments={attachments.filter((a) => a.comment_id === comment.id && !draftIds.has(a.id))}
              canManage={canComment && canManageComment(member, comment)}
              mentions={mentions}
              onDelete={setConfirm}
            />
          ))}
        </ol>
      )}

      {canComment ? (
        <CommentEditor
          label={it.comments.editorLabel}
          submitLabel={create.isPending ? it.comments.sending : it.comments.send}
          mentions={mentions}
          busy={create.isPending || uploader.pending.length > 0}
          upload={uploader.upload}
          onAttached={(done) => setDraftFiles((files) => [...files, ...done])}
          onSubmit={async (markdown) => {
            try {
              await create.mutateAsync(markdown);
              return true;
            } catch {
              return false;
            }
          }}
        >
          {draftFiles.length > 0 || uploader.pending.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <AttachmentChips attachments={draftFiles} onRemove={removeDraftFile} />
              {uploader.pending.map((file) => (
                <p key={file.key} role="status" className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  {t(it.comments.uploading, { name: file.name })}
                </p>
              ))}
            </div>
          ) : null}
        </CommentEditor>
      ) : (
        <p className="text-muted-foreground text-sm">{it.comments.readOnly}</p>
      )}

      <AlertDialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{it.comments.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{it.comments.deleteBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{it.issue.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (confirm) remove.mutate(confirm);
              }}
            >
              {it.comments.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
