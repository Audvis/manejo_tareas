"use server";

import {
  createProjectSchema,
  projectRefSchema,
  updateProjectSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireOrgRole } from "@/server/auth/require";
import {
  createProject as createProjectService,
  setProjectArchived,
  updateProject as updateProjectService,
} from "@/server/services/projects";
import { withAction } from "./_with-action";

// design §4.3 / PROJ-1…4: admins create, edit, archive, and unarchive projects.
// requireOrgRole is the UX check; RLS and column grants stay authoritative.

const userCtx = (orgId: string) => ({ orgId, actorKind: "user" as const });

export const createProject = withAction(
  "createProject",
  createProjectSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const project = await createProjectService(supabase, userCtx(input.orgId), {
      key: input.key,
      name: input.name,
      description: input.description,
    });
    return { key: project.key };
  },
);

export const updateProject = withAction(
  "updateProject",
  updateProjectSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const project = await updateProjectService(
      supabase,
      userCtx(input.orgId),
      input.projectId,
      {
        name: input.name,
        description: input.description || null,
        default_assignee_id: input.defaultAssigneeId,
      },
    );
    return { key: project.key };
  },
);

export const archiveProject = withAction(
  "archiveProject",
  projectRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    await setProjectArchived(
      supabase,
      userCtx(input.orgId),
      input.projectId,
      true,
    );
    return { archived: true };
  },
);

export const unarchiveProject = withAction(
  "unarchiveProject",
  projectRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    await setProjectArchived(
      supabase,
      userCtx(input.orgId),
      input.projectId,
      false,
    );
    return { archived: false };
  },
);
