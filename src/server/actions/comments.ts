"use server";

import {
  commentRefSchema,
  createCommentSchema,
  editCommentSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import {
  createComment as createCommentService,
  deleteComment as deleteCommentService,
  editComment as editCommentService,
} from "@/server/services/comments";
import { withAction } from "./_with-action";

// COL-1: create, edit own, delete own (or any for admins). RLS decides.

const userCtx = (orgId: string) => ({ orgId, actorKind: "user" as const });

export const createComment = withAction(
  "createComment",
  createCommentSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    return createCommentService(supabase, userCtx(input.orgId), {
      ticketId: input.ticketId,
      body: input.body,
    });
  },
);

export const editComment = withAction(
  "editComment",
  editCommentSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    await editCommentService(supabase, userCtx(input.orgId), {
      commentId: input.commentId,
      body: input.body,
    });
    return { edited: true };
  },
);

export const deleteComment = withAction(
  "deleteComment",
  commentRefSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    await deleteCommentService(supabase, userCtx(input.orgId), input.commentId);
    return { deleted: true };
  },
);
