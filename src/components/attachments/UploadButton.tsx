"use client";

import { Paperclip } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useErrorMessage } from "@/components/forms/use-action-runner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { attachmentPath, isBlockedFile, MIB } from "@/lib/domain/attachments";
import { publicEnv } from "@/lib/env-public";
import { createClient } from "@/lib/supabase/client";
import { registerAttachment } from "@/server/actions/attachments";

/**
 * COL-2: client-side size and type checks, browser upload to Storage, then
 * registerAttachment (which re-validates and removes the object on rejection,
 * unless a row already references it).
 */
export function UploadButton({
  orgId,
  ticketId,
}: {
  orgId: string;
  ticketId: string;
}) {
  const t = useTranslations("attachments");
  const tErrors = useTranslations("errors");
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const maxMb = publicEnv.attachmentMaxMb;

  async function upload(file: File) {
    if (file.size > maxMb * MIB) {
      toast.error(tErrors("file_too_large"), {
        description: t("maxSize", { max: maxMb }),
      });
      return;
    }
    if (file.size === 0 || isBlockedFile(file.name, file.type)) {
      toast.error(tErrors("file_type_blocked"));
      return;
    }
    setBusy(true);
    try {
      const path = attachmentPath(
        orgId,
        ticketId,
        crypto.randomUUID(),
        file.name,
      );
      const contentType = file.type || "application/octet-stream";
      const { error } = await createClient()
        .storage.from("attachments")
        .upload(path, file, { contentType, upsert: false });
      if (error) {
        console.warn("attachment upload failed", error.message);
        toast.error(tErrors("upload_failed"));
        return;
      }
      const result = await registerAttachment({
        orgId,
        ticketId,
        path,
        fileName: file.name.slice(0, 255),
        size: file.size,
        mimeType: contentType,
      });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(t("uploaded", { name: file.name }));
      router.refresh();
    } catch (err) {
      // Network drop or a stale action after a deploy. The registration may
      // have committed anyway, so keep the object and refresh the list.
      console.warn("attachment upload or registration failed", err);
      toast.error(tErrors("upload_failed"));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
        data-testid="attachment-input"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => input.current?.click()}
        data-testid="attachment-upload"
      >
        <Paperclip className="size-4" />
        {busy ? t("uploading") : t("upload")}
      </Button>
    </>
  );
}
