/**
 * Attachment rules (CLAUDE.md §5.3, ADR-010): size limit, the name a file gets
 * in Storage and the object path. Pure: used by the client before uploading,
 * by the server actions (which never trust the client) and by the tests.
 */

/** 25 MB, the limit of CLAUDE.md §5.3 (same number as the bucket and the table check). */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const ATTACHMENTS_BUCKET = "attachments";

/** Signed download URLs last one hour (CLAUDE.md §3.5). */
export const SIGNED_URL_SECONDS = 3600;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^workspace/(${UUID})/issue/(${UUID})/(${UUID})-([^/]+)$`);

export type UploadProblem = "empty_file" | "file_too_large";

/** Why a file cannot be uploaded, or null when it can. */
export function uploadProblem(sizeBytes: number): UploadProblem | null {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return "empty_file";
  if (sizeBytes > MAX_ATTACHMENT_BYTES) return "file_too_large";
  return null;
}

/**
 * Name shown to people: the last path segment, without control characters,
 * at most 200 characters (the extension survives the cut).
 */
export function displayFileName(name: string): string {
  const base =
    name
      .split(/[\\/]/)
      .pop()!
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim() || "file";
  return clamp(base, 200);
}

/**
 * Name used in the Storage object key: ASCII letters, digits, dot, dash and
 * underscore only (Supabase Storage refuses most other characters), no leading
 * dot, at most 100 characters.
 */
export function storageFileName(name: string): string {
  const ascii = displayFileName(name)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[-.]+|[-.]+$/g, "");
  return clamp(ascii || "file", 100);
}

/** Shortens a file name keeping its extension. */
function clamp(name: string, max: number): string {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : "";
  return name.slice(0, max - ext.length) + ext;
}

/** `workspace/<workspace>/issue/<issue>/<uuid>-<file name>` (ADR-010). */
export function storagePath(workspaceId: string, issueId: string, objectId: string, fileName: string): string {
  const [workspace, issue, object] = [workspaceId, issueId, objectId].map((id) => id.toLowerCase());
  return `workspace/${workspace}/issue/${issue}/${object}-${storageFileName(fileName)}`;
}

/** Parts of an object path; null when it has another shape. */
export function parseStoragePath(
  path: string,
): { workspaceId: string; issueId: string; objectId: string; fileName: string } | null {
  const match = PATH.exec(path);
  if (!match) return null;
  return { workspaceId: match[1]!, issueId: match[2]!, objectId: match[3]!, fileName: match[4]! };
}

export type FileKind = "image" | "pdf" | "text" | "sheet" | "document" | "archive" | "video" | "audio" | "other";

const EXTENSIONS: Record<string, FileKind> = {
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  bmp: "image",
  svg: "image",
  heic: "image",
  pdf: "pdf",
  txt: "text",
  md: "text",
  log: "text",
  json: "text",
  xml: "text",
  csv: "sheet",
  xls: "sheet",
  xlsx: "sheet",
  ods: "sheet",
  doc: "document",
  docx: "document",
  odt: "document",
  ppt: "document",
  pptx: "document",
  zip: "archive",
  rar: "archive",
  "7z": "archive",
  gz: "archive",
  tar: "archive",
  mp4: "video",
  mov: "video",
  webm: "video",
  mp3: "audio",
  wav: "audio",
  m4a: "audio",
};

/** Family of a file, for its icon and for the inline preview. */
export function fileKind(mimeType: string | null | undefined, fileName: string): FileKind {
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  if (EXTENSIONS[ext]) return EXTENSIONS[ext];
  if (mime.startsWith("text/")) return "text";
  return "other";
}

/** Images a browser shows in an <img> (HEIC and friends are download-only). */
const INLINE_IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp"]);

/** How a file is previewed inside the app: lightbox, PDF frame or not at all. */
export function previewKind(mimeType: string | null | undefined, fileName: string): "image" | "pdf" | null {
  const kind = fileKind(mimeType, fileName);
  if (kind === "pdf") return "pdf";
  if (kind !== "image") return null;
  const mime = (mimeType ?? "").toLowerCase();
  if (mime) return INLINE_IMAGES.has(mime) ? "image" : null;
  return /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(fileName) ? "image" : null;
}

/** Content type stored for a file: the browser's, or a generic one. */
export function normaliseMimeType(mimeType: string | null | undefined): string {
  const mime = (mimeType ?? "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(mime) ? mime : "application/octet-stream";
}

/** 1536 → "1,5 KB" (Italian decimal comma). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = value >= 100 || Number.isInteger(Math.round(value * 10) / 10) ? 0 : 1;
  return `${value.toFixed(digits).replace(".", ",")} ${units[unit]}`;
}

/** App URL of an attachment: stable, unlike the signed URL it redirects to. */
export const attachmentUrl = (id: string, download = false) => `/api/attachments/${id}${download ? "?download=1" : ""}`;
