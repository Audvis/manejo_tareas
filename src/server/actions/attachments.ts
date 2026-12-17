"use server";

import {
  isBlockedFile,
  isValidAttachmentPath,
  MIB,
} from "@/lib/domain/attachments";
import {
  attachmentRefSchema,
  registerAttachmentSchema,
} from "@/lib/domain/schemas";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { withAction } from "./_with-action";

// design §10 Attachments (COL-2/3, AC 21/22). The browser uploads to
// Storage first; registerAttachment re-validates and removes the object on
// any rejection.

const BUCKET = "attachments";
const SIGNED_URL_TTL_S = 60;

async function removeObject(
  supabase: ServerSupabase,
  orgId: string,
  path: string,
) {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) {
    log.warn("attachments.remove_failed", {
      orgId,
      path,
      outcome: error.name,
    });
  }
}

/**
 * True when an attachment row already points at `path` (a repeated
 * registerAttachment call). Unknown (lookup failed) counts as registered, so a
 * rejection never deletes a file that a row may still reference.
 */
async function isRegistered(
  supabase: ServerSupabase,
  orgId: string,
  path: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("attachments")
    .select("id")
    .eq("organization_id", orgId)
    .eq("storage_path", path)
    .maybeSingle();
  if (error) {
    log.warn("attachments.registered_check_failed", {
      orgId,
      path,
      outcome: error.code,
    });
    return true;
  }
  return data !== null;
}

export const registerAttachment = withAction(
  "registerAttachment",
  registerAttachmentSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    try {
      if (!isValidAttachmentPath(input.path, input.orgId, input.ticketId)) {
        throw new AppError("validation_failed");
      }
      if (input.size > env.NEXT_PUBLIC_ATTACHMENT_MAX_MB * MIB) {
        throw new AppError("file_too_large");
      }
      if (isBlockedFile(input.fileName, input.mimeType)) {
        throw new AppError("file_type_blocked");
      }
      // The declared size comes from the browser; check the stored object.
      const { data: info, error: infoError } = await supabase.storage
        .from(BUCKET)
        .info(input.path);
      if (infoError || !info || typeof info.size !== "number") {
        throw new AppError("upload_failed");
      }
      if (info.size > env.NEXT_PUBLIC_ATTACHMENT_MAX_MB * MIB) {
        throw new AppError("file_too_large");
      }
      // uploaded_by is forced to auth.uid() by the prepare_attachment trigger.
      const row = {
        organization_id: input.orgId,
        ticket_id: input.ticketId,
        storage_path: input.path,
        file_name: input.fileName,
        mime_type: input.mimeType || "application/octet-stream",
        size_bytes: info.size,
      } as TablesInsert<"attachments">;
      const { data, error } = await supabase
        .from("attachments")
        .insert(row)
        .select("id")
        .single();
      if (error) throw toAppError(error);
      return data;
    } catch (err) {
      // Keep the object when a row already references it: removing it would
      // leave that attachment without its file.
      if (!(await isRegistered(supabase, input.orgId, input.path))) {
        await removeObject(supabase, input.orgId, input.path);
      }
      throw err;
    }
  },
);

/** Short-lived signed URL for previews and downloads (60 s). */
export const getSignedUrl = withAction(
  "getSignedUrl",
  attachmentRefSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const { data: row, error } = await supabase
      .from("attachments")
      .select("storage_path, file_name")
      .eq("organization_id", input.orgId)
      .eq("id", input.attachmentId)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!row) throw new AppError("not_found");
    const { data, error: signError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(row.storage_path, SIGNED_URL_TTL_S);
    if (signError || !data) throw new AppError("not_found");
    return { url: data.signedUrl };
  },
);

/** Uploader or admin (RLS + storage policy). Row first, then the object. */
export const deleteAttachment = withAction(
  "deleteAttachment",
  attachmentRefSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("attachments")
      .delete()
      .eq("organization_id", input.orgId)
      .eq("id", input.attachmentId)
      .select("storage_path");
    if (error) throw toAppError(error);
    const row = data?.[0];
    if (!row) throw new AppError("forbidden");
    await removeObject(supabase, input.orgId, row.storage_path);
    return { deleted: true };
  },
);
