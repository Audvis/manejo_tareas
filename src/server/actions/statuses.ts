"use server";

import {
  createStatusSchema,
  deleteStatusSchema,
  reorderStatusesSchema,
  statusRefSchema,
  updateStatusSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { withAction } from "./_with-action";

// Custom project statuses: admins only. requireOrgRole is the UX check; the
// security-definer RPCs (…1600_custom_statuses.sql) check the role, the
// project and its archived state again and stay authoritative.

export const createStatus = withAction(
  "createStatus",
  createStatusSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_project_status", {
      p_org_id: input.orgId,
      p_project_id: input.projectId,
      p_name: input.name,
      p_category: input.category,
    });
    if (error) throw toAppError(error);
    if (!data) throw new AppError("internal_error");
    return { id: data.id, key: data.key };
  },
);

export const updateStatus = withAction(
  "updateStatus",
  updateStatusSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { error } = await supabase.rpc("update_project_status", {
      p_org_id: input.orgId,
      p_status_id: input.statusId,
      // The SQL function keeps the current name on null.
      p_name: input.name as string,
      p_category: input.category,
    });
    if (error) throw toAppError(error);
    return { updated: true };
  },
);

export const reorderStatuses = withAction(
  "reorderStatuses",
  reorderStatusesSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { error } = await supabase.rpc("reorder_project_statuses", {
      p_org_id: input.orgId,
      p_project_id: input.projectId,
      p_status_ids: input.statusIds,
    });
    if (error) throw toAppError(error);
    return { reordered: true };
  },
);

export const setInitialStatus = withAction(
  "setInitialStatus",
  statusRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_initial_project_status", {
      p_org_id: input.orgId,
      p_status_id: input.statusId,
    });
    if (error) throw toAppError(error);
    return { updated: true };
  },
);

/** Moves the status's tickets to `targetStatusId` (when it has any), then deletes it. */
export const deleteStatus = withAction(
  "deleteStatus",
  deleteStatusSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("delete_project_status", {
      p_org_id: input.orgId,
      p_status_id: input.statusId,
      // The SQL function accepts null when the status has no tickets.
      p_target_status_id: input.targetStatusId as string,
    });
    if (error) throw toAppError(error);
    return { moved: data ?? 0 };
  },
);
