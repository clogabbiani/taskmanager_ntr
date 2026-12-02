"use client";

/**
 * Attachments of an issue (CLAUDE.md §5.3): list with type icon, name, size,
 * author and date; inline preview of images (lightbox) and PDFs (frame) through
 * a one-hour signed URL; download; deletion by the uploader or an admin.
 */
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  Download,
  ExternalLink,
  File as FileIconGeneric,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  Loader2,
  Music,
  Paperclip,
  Trash2,
} from "lucide-react";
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@/components/app-shell/app-context";
import { toastError, unwrap, useMembers } from "@/features/issues/hooks";
import { queryKeys } from "@/features/issues/queries";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { EMPTY } from "@/lib/empty";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { cn } from "@/lib/utils";
import { deleteAttachment } from "../actions";
import { attachmentUrl, fileKind, formatBytes, previewKind, type FileKind } from "../files";
import { canDeleteAttachment, type AttachmentRow } from "../model";
import { attachmentKeys, fetchAttachments, fetchSignedUrl, SIGNED_URL_STALE_MS } from "../queries";
import type { Uploader } from "../use-upload";

const ICONS: Record<FileKind, typeof FileText> = {
  image: FileImage,
  pdf: FileText,
  text: FileText,
  sheet: FileSpreadsheet,
  document: FileText,
  archive: FileArchive,
  video: Film,
  audio: Music,
  other: FileIconGeneric,
};

export function useAttachments(issueId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: attachmentKeys.list(issueId ?? ""),
    queryFn: () => fetchAttachments(supabase, issueId!),
    enabled: Boolean(issueId),
  });
}

function useSignedUrl(path: string, enabled: boolean) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: attachmentKeys.signedUrl(path),
    queryFn: () => fetchSignedUrl(supabase, path),
    enabled,
    staleTime: SIGNED_URL_STALE_MS,
    gcTime: SIGNED_URL_STALE_MS,
    retry: 1,
  });
}

function FileBadge({ attachment, className }: { attachment: AttachmentRow; className?: string }) {
  const kind = fileKind(attachment.mime_type, attachment.file_name);
  const Icon = ICONS[kind];
  return (
    <span
      title={it.attachments.kinds[kind]}
      className={cn(
        "bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md",
        className,
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className="sr-only">{it.attachments.kinds[kind]}</span>
    </span>
  );
}

/** Small picture of an image attachment; the type icon until it loads (or if it cannot). */
function Thumbnail({ attachment }: { attachment: AttachmentRow }) {
  const isImage = previewKind(attachment.mime_type, attachment.file_name) === "image";
  const { data: url } = useSignedUrl(attachment.storage_path, isImage);
  const [broken, setBroken] = useState(false);
  if (!isImage || !url || broken) return <FileBadge attachment={attachment} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL of a private bucket
    <img
      src={url}
      alt=""
      loading="lazy"
      onError={() => setBroken(true)}
      className="bg-muted size-9 shrink-0 rounded-md object-cover"
    />
  );
}

/** Lightbox for images, frame for PDFs. */
export function AttachmentPreview({ attachment, onClose }: { attachment: AttachmentRow | null; onClose: () => void }) {
  const kind = attachment ? previewKind(attachment.mime_type, attachment.file_name) : null;
  const { data: url, isLoading, isError } = useSignedUrl(attachment?.storage_path ?? "", Boolean(attachment && kind));

  return (
    <Dialog open={Boolean(attachment)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 sm:max-w-4xl" data-testid="attachment-preview">
        {attachment ? (
          <>
            <DialogHeader>
              <DialogTitle className="truncate pr-8 text-base">{attachment.file_name}</DialogTitle>
              <DialogDescription>
                {formatBytes(attachment.size_bytes)} · {formatDateTime(attachment.created_at)}
              </DialogDescription>
            </DialogHeader>
            <div className="bg-muted/40 flex min-h-40 flex-1 items-center justify-center overflow-auto rounded-md">
              {isLoading ? (
                <p className="text-muted-foreground flex items-center gap-2 text-sm">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  {it.attachments.previewLoading}
                </p>
              ) : isError || !url || !kind ? (
                <p className="text-muted-foreground text-sm">{it.attachments.previewUnavailable}</p>
              ) : kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL of a private bucket
                <img src={url} alt={attachment.file_name} className="max-h-[70dvh] max-w-full object-contain" />
              ) : (
                <iframe src={url} title={attachment.file_name} className="h-[70dvh] w-full rounded-md border-0" />
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm" asChild>
                <a href={attachmentUrl(attachment.id)} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  {t(it.attachments.open, { name: "" }).trim()}
                </a>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a href={attachmentUrl(attachment.id, true)}>
                  <Download />
                  {it.attachments.download}
                </a>
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Opens the preview for what can be previewed, the file itself otherwise. */
function OpenButton({
  attachment,
  onPreview,
  className,
  children,
}: {
  attachment: AttachmentRow;
  onPreview: (attachment: AttachmentRow) => void;
  className?: string;
  children: React.ReactNode;
}) {
  if (previewKind(attachment.mime_type, attachment.file_name)) {
    return (
      <button
        type="button"
        className={className}
        aria-label={t(it.attachments.preview, { name: attachment.file_name })}
        onClick={() => onPreview(attachment)}
      >
        {children}
      </button>
    );
  }
  return (
    <a
      className={className}
      href={attachmentUrl(attachment.id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t(it.attachments.open, { name: attachment.file_name })}
    >
      {children}
    </a>
  );
}

/** Compact chips, used under a comment for the files sent with it. */
export function AttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: readonly AttachmentRow[];
  /** Shows a remove button on each chip (files not sent yet). */
  onRemove?: (attachment: AttachmentRow) => void;
}) {
  const [preview, setPreview] = useState<AttachmentRow | null>(null);
  if (attachments.length === 0) return null;
  return (
    <>
      <ul className="flex flex-wrap gap-1.5">
        {attachments.map((attachment) => {
          const Icon = ICONS[fileKind(attachment.mime_type, attachment.file_name)];
          return (
            <li
              key={attachment.id}
              data-testid="attachment-chip"
              className="bg-muted/60 flex max-w-full items-center gap-1 rounded-md border py-0.5 pr-1 pl-2 text-xs"
            >
              <OpenButton
                attachment={attachment}
                onPreview={setPreview}
                className="focus-visible:ring-ring flex min-w-0 items-center gap-1.5 rounded-sm py-0.5 outline-none hover:underline focus-visible:ring-2"
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{attachment.file_name}</span>
                <span className="text-muted-foreground shrink-0">{formatBytes(attachment.size_bytes)}</span>
              </OpenButton>
              {onRemove ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-5"
                  aria-label={t(it.comments.removePending, { name: attachment.file_name })}
                  onClick={() => onRemove(attachment)}
                >
                  <Trash2 className="size-3" />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <AttachmentPreview attachment={preview} onClose={() => setPreview(null)} />
    </>
  );
}

/** "Allega file" and, on phones, "Scatta foto": two inputs, the second opens the camera. */
export function AttachButtons({
  onFiles,
  disabled,
  compact,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  /** Icon-only buttons (editor toolbar). */
  compact?: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) onFiles(files);
  };
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="attachment-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onChange}
      />
      {/* `capture` makes phones open the camera; desktops ignore it, so the button is phone-only. */}
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={onChange}
      />
      <Button
        type="button"
        variant={compact ? "ghost" : "outline"}
        size={compact ? "icon-sm" : "sm"}
        disabled={disabled}
        aria-label={it.attachments.add}
        title={compact ? it.attachments.add : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => fileInput.current?.click()}
      >
        <Paperclip />
        {compact ? null : it.attachments.add}
      </Button>
      <Button
        type="button"
        variant={compact ? "ghost" : "outline"}
        size={compact ? "icon-sm" : "sm"}
        className="md:hidden"
        disabled={disabled}
        aria-label={it.attachments.camera}
        title={compact ? it.attachments.camera : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => cameraInput.current?.click()}
      >
        <Camera />
        {compact ? null : it.attachments.camera}
      </Button>
    </>
  );
}

export function IssueAttachments({
  issueId,
  canEdit,
  uploader,
}: {
  issueId: string;
  canEdit: boolean;
  uploader: Uploader;
}) {
  const { member } = useApp();
  const qc = useQueryClient();
  const { data: attachments = EMPTY, isLoading } = useAttachments(issueId);
  const { data: members = EMPTY } = useMembers();
  const [preview, setPreview] = useState<AttachmentRow | null>(null);
  const [confirm, setConfirm] = useState<AttachmentRow | null>(null);

  const remove = useMutation({
    mutationFn: (attachment: AttachmentRow) => unwrap(deleteAttachment(attachment.id)),
    onSuccess: () => {
      toast.success(it.attachments.deleted);
      setConfirm(null);
    },
    onError: toastError,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: attachmentKeys.list(issueId) });
      void qc.invalidateQueries({ queryKey: queryKeys.activity(issueId) });
    },
  });

  const author = (id: string) => members.find((m) => m.id === id)?.display_name ?? it.comments.unknownAuthor;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="attachments-title">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="attachments-title" className="flex-1 text-sm font-semibold">
          {it.attachments.title}
          {attachments.length > 0 ? (
            <span className="text-muted-foreground ml-1.5 font-normal">{attachments.length}</span>
          ) : null}
        </h3>
        {canEdit ? <AttachButtons onFiles={(files) => void uploader.upload(files)} /> : null}
      </div>

      {isLoading ? (
        <p className="text-muted-foreground text-sm">{it.issue.loading}</p>
      ) : attachments.length === 0 && uploader.pending.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {it.attachments.empty}
          {canEdit ? <span className="hidden md:inline"> {it.attachments.limit}.</span> : null}
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-md border" data-testid="attachment-list">
          {attachments.map((attachment) => (
            <li key={attachment.id} data-testid="attachment-row" className="flex items-center gap-2.5 p-2">
              <OpenButton
                attachment={attachment}
                onPreview={setPreview}
                className="focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2"
              >
                <Thumbnail attachment={attachment} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{attachment.file_name}</span>
                  <span className="text-muted-foreground truncate text-xs">
                    {t(it.attachments.meta, {
                      size: formatBytes(attachment.size_bytes),
                      author: author(attachment.uploaded_by),
                      date: formatRelative(attachment.created_at),
                    })}
                    {attachment.comment_id ? ` · ${it.attachments.fromComment}` : ""}
                  </span>
                </span>
              </OpenButton>
              <Button variant="ghost" size="icon-sm" asChild>
                <a
                  href={attachmentUrl(attachment.id, true)}
                  aria-label={t(it.attachments.downloadFile, { name: attachment.file_name })}
                  title={it.attachments.download}
                >
                  <Download />
                </a>
              </Button>
              {canEdit && canDeleteAttachment(member, attachment) ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t(it.attachments.deleteFile, { name: attachment.file_name })}
                  title={it.attachments.delete}
                  onClick={() => setConfirm(attachment)}
                >
                  <Trash2 />
                </Button>
              ) : null}
            </li>
          ))}
          {uploader.pending.map((file) => (
            <li key={file.key} className="text-muted-foreground flex items-center gap-2.5 p-2 text-sm" role="status">
              <span className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-md">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              </span>
              <span className="truncate">{t(it.comments.uploading, { name: file.name })}</span>
            </li>
          ))}
        </ul>
      )}

      <AttachmentPreview attachment={preview} onClose={() => setPreview(null)} />

      <AlertDialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(it.attachments.deleteTitle, { name: confirm?.file_name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{it.attachments.deleteBody}</AlertDialogDescription>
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
              {it.attachments.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
