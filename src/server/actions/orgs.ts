"use server";

import { cookies } from "next/headers";
import { LAST_ORG_COOKIE, LAST_ORG_MAX_AGE } from "@/lib/cookie-names";
import {
  createOrgSchema,
  deleteOrgSchema,
  updateOrgSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { syncAppSettings } from "@/server/app-settings";
import { requireActionUser, requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { withAction } from "./_with-action";

// design §6.1 signup gate (Q2) and §4.8 create_organization (MT-3).

/** Settings → General (admins): name, slug (old URLs break), default_locale. */
export const updateOrganization = withAction(
  "updateOrganization",
  updateOrgSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("organizations")
      .update({
        name: input.name,
        slug: input.slug,
        default_locale: input.defaultLocale,
      })
      .eq("id", input.orgId)
      .select("slug");
    if (error) throw toAppError(error);
    const row = data?.[0];
    if (!row) throw new AppError("forbidden");
    (await cookies()).set(LAST_ORG_COOKIE, row.slug, {
      path: "/",
      maxAge: LAST_ORG_MAX_AGE,
      sameSite: "lax",
    });
    return { slug: row.slug };
  },
);

const ATTACHMENTS_BUCKET = "attachments";

/**
 * Owner only, typed-slug confirmation. Removes the storage prefix
 * `<org_id>/` first (while policies still allow it), then the org; the
 * database cascades the rest.
 */
export const deleteOrganization = withAction(
  "deleteOrganization",
  deleteOrgSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "owner");
    const supabase = await createClient();
    const { data: org, error: orgError } = await supabase
      .from("organizations")
      .select("slug")
      .eq("id", input.orgId)
      .maybeSingle();
    if (orgError) throw toAppError(orgError);
    if (!org) throw new AppError("not_found");
    if (org.slug !== input.confirmSlug.toLowerCase()) {
      throw new AppError("validation_failed", {
        fieldErrors: {
          confirmSlug: [{ key: "validation.slug_confirm_mismatch" }],
        },
      });
    }

    const storage = supabase.storage.from(ATTACHMENTS_BUCKET);
    const { data: folders, error: listError } = await storage.list(
      input.orgId,
      { limit: 1000 },
    );
    if (listError) {
      log.warn("orgs.delete.storage_list_failed", {
        orgId: input.orgId,
        outcome: listError.name,
      });
    }
    for (const folder of folders ?? []) {
      const prefix = `${input.orgId}/${folder.name}`;
      const { data: files } = await storage.list(prefix, { limit: 1000 });
      const paths = (files ?? []).map((f) => `${prefix}/${f.name}`);
      if (paths.length === 0) continue;
      const { error: removeError } = await storage.remove(paths);
      if (removeError) {
        log.warn("orgs.delete.storage_remove_failed", {
          orgId: input.orgId,
          prefix,
          outcome: removeError.name,
        });
      }
    }

    const { data, error } = await supabase
      .from("organizations")
      .delete()
      .eq("id", input.orgId)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("forbidden");
    (await cookies()).delete(LAST_ORG_COOKIE);
    return { deleted: true };
  },
);
export const createOrganization = withAction(
  "createOrganization",
  createOrgSchema,
  async (input) => {
    if (!env.ORG_CREATION_ENABLED) throw new AppError("org_creation_disabled");
    await requireActionUser();
    // The RPC is closed unless the DB flag says otherwise; keep it in sync
    // (covers a `db reset` after startup).
    await syncAppSettings();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_organization", {
      p_name: input.name,
      p_slug: input.slug,
    });
    if (error) throw toAppError(error);
    if (!data) throw new AppError("internal_error");
    (await cookies()).set(LAST_ORG_COOKIE, data.slug, {
      path: "/",
      maxAge: LAST_ORG_MAX_AGE,
      sameSite: "lax",
    });
    return { slug: data.slug };
  },
);
