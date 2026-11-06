"use client";

import { Download, FileIcon, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  useActionRunner,
  useErrorMessage,
} from "@/components/forms/use-action-runner";
import { Button } from "@/components/ui/button";
import { deleteAttachment, getSignedUrl } from "@/server/actions/attachments";
import type { AttachmentView } from "@/server/queries/collaboration";
import { UploadButton } from "./UploadButton";

function isImage(mime: string) {
  return /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i.test(mime);
}

/** Inline preview through a 60 s signed URL (COL-3). */
function ImagePreview({
  orgId,
  attachment,
}: {
  orgId: string;
  attachment: AttachmentView;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getSignedUrl({ orgId, attachmentId: attachment.id }).then((r) => {
      if (active && r.ok) setUrl(r.data.url);
    });
    return () => {
      active = false;
    };
  }, [orgId, attachment.id]);
  if (!url) {
    return (
      <div className="aspect-video w-full animate-pulse rounded-md bg-muted" />
    );
  }
  return (
    // Signed Storage URLs are short-lived; next/image would cache them.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={attachment.fileName}
      className="max-h-64 w-full rounded-md border bg-muted object-contain"
      data-testid="attachment-preview"
    />
  );
}

export function AttachmentList({
  attachments,
  orgId,
  ticketId,
  currentUserId,
  canWrite,
  isAdmin,
}: {
  attachments: AttachmentView[];
  orgId: string;
  ticketId: string;
  currentUserId: string;
  canWrite: boolean;
  isAdmin: boolean;
}) {
  const t = useTranslations("attachments");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { pending, run } = useActionRunner();

  async function download(attachment: AttachmentView) {
    const result = await getSignedUrl({ orgId, attachmentId: attachment.id });
    if (!result.ok) {
      toast.error(errorMessage(result.error));
      return;
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="grid gap-3" data-testid="attachments">
      {attachments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {attachments.map((a) => {
            const canDelete =
              canWrite && (a.uploadedBy === currentUserId || isAdmin);
            return (
              <li
                key={a.id}
                className="grid gap-2 rounded-md border p-2"
                data-testid="attachment"
              >
                {isImage(a.mimeType) ? (
                  <ImagePreview orgId={orgId} attachment={a} />
                ) : null}
                <div className="flex items-center gap-2">
                  <FileIcon
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <div className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-medium">
                      {a.fileName}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {t("meta", {
                        size:
                          a.sizeBytes >= 1024 * 1024
                            ? format.number(a.sizeBytes / (1024 * 1024), {
                                style: "unit",
                                unit: "megabyte",
                                maximumFractionDigits: 1,
                              })
                            : format.number(a.sizeBytes / 1024, {
                                style: "unit",
                                unit: "kilobyte",
                                maximumFractionDigits: 1,
                              }),
                        who: a.uploaderName ?? "",
                      })}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t("download", { name: a.fileName })}
                    onClick={() => void download(a)}
                  >
                    <Download className="size-3.5" />
                  </Button>
                  {canDelete ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-destructive"
                      disabled={pending}
                      aria-label={t("remove", { name: a.fileName })}
                      onClick={() =>
                        run(() =>
                          deleteAttachment({ orgId, attachmentId: a.id }),
                        )
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canWrite ? (
        <div>
          <UploadButton orgId={orgId} ticketId={ticketId} />
        </div>
      ) : null}
    </div>
  );
}
