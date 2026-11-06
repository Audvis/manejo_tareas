// design §12 Attachment row and §5.1 storage policies (COL-2/3). The same
// lists run in the browser (fast feedback) and in registerAttachment.

/** Mirrors private.blocked_extensions() in the storage migration. */
export const BLOCKED_EXTENSIONS = [
  "exe",
  "msi",
  "bat",
  "cmd",
  "com",
  "scr",
  "ps1",
  "vbs",
  "js",
  "jar",
  "sh",
  "app",
  "dmg",
  "apk",
  "dll",
  "so",
  "cpl",
  "hta",
  "lnk",
  "reg",
] as const;

export const BLOCKED_MIME_TYPES = [
  "application/x-msdownload",
  "application/x-sh",
  "application/x-executable",
  "application/vnd.microsoft.portable-executable",
  "application/java-archive",
  "application/x-msi",
] as const;

export const MIB = 1024 * 1024;

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

export function isBlockedFile(fileName: string, mimeType: string): boolean {
  const ext = extensionOf(fileName);
  return (
    (BLOCKED_EXTENSIONS as readonly string[]).includes(ext) ||
    (BLOCKED_MIME_TYPES as readonly string[]).includes(mimeType.toLowerCase())
  );
}

/** `[^\w.\-]` → `_`, at most 120 chars, keeping the extension. */
export function sanitizeFileName(fileName: string): string {
  const clean = fileName.replace(/[^\w.-]/g, "_");
  if (clean.length <= 120) return clean;
  const ext = extensionOf(clean);
  const tail = ext ? `.${ext.slice(0, 20)}` : "";
  return clean.slice(0, 120 - tail.length) + tail;
}

/** `<org>/<ticket>/<uuid>-<sanitized name>` (§4.4 attachments.storage_path). */
export function attachmentPath(
  orgId: string,
  ticketId: string,
  id: string,
  fileName: string,
): string {
  return `${orgId}/${ticketId}/${id}-${sanitizeFileName(fileName)}`;
}

const PATH_TAIL =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[\w.-]{1,120}$/i;

export function isValidAttachmentPath(
  path: string,
  orgId: string,
  ticketId: string,
): boolean {
  const prefix = `${orgId}/${ticketId}/`;
  return path.startsWith(prefix) && PATH_TAIL.test(path.slice(prefix.length));
}
