import { z } from "zod";
import {
  ORG_ROLES,
  STATUS_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_TYPES,
} from "./enums";
import { projectKeySchema } from "./project-key";
import { slugSchema } from "./slug";

// design §12: input schemas shared by client forms, server actions, and (later)
// MCP tools. No custom message text: the UI translates issues by structure.

export const LOCALES = ["es", "en"] as const;

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(8).max(72);
const displayName = z.string().trim().min(1).max(80);

export const signInSchema = z.object({
  email,
  password: z.string().min(1).max(72),
  next: z.string().max(512).optional(),
});

export const magicLinkSchema = z.object({
  email,
  next: z.string().max(512).optional(),
});

export const signUpSchema = z.object({
  displayName,
  email,
  password,
  next: z.string().max(512).optional(),
});

export const forgotPasswordSchema = z.object({ email });

export const updatePasswordSchema = z
  .object({ password, confirm: z.string().min(1).max(72) })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    params: { i18nKey: "validation.passwords_mismatch" },
    message: "Passwords do not match",
  });

export const accountSchema = z.object({
  displayName,
  avatarUrl: z.union([
    z.literal(""),
    z.url({ protocol: /^https?$/ }).max(2048),
  ]),
  locale: z.enum(LOCALES),
});

export const createOrgSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: slugSchema,
});

const uuid = z.uuid();
const nullableUuid = z.uuid().nullable();

export const createProjectSchema = z.object({
  orgId: uuid,
  key: projectKeySchema,
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(5000).optional(),
});

export const updateProjectSchema = z.object({
  orgId: uuid,
  projectId: uuid,
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(5000),
  defaultAssigneeId: nullableUuid,
});

export const ticketTitle = z.string().trim().min(1).max(255);
export const ticketDescription = z.string().max(100_000);
export const ticketLabels = z.array(z.string().trim().min(1).max(50)).max(20);
export const dueDate = z.iso.date();

export const createTicketSchema = z
  .object({
    orgId: uuid,
    projectId: uuid,
    type: z.enum(TICKET_TYPES),
    title: ticketTitle,
    description: ticketDescription.optional(),
    priority: z.enum(TICKET_PRIORITIES),
    assigneeId: nullableUuid,
    parentId: nullableUuid,
    dueDate: dueDate.nullable(),
    labels: ticketLabels,
  })
  .refine((v) => v.type !== "subtask" || v.parentId !== null, {
    path: ["parentId"],
    params: { i18nKey: "validation.subtask_parent_required" },
    message: "A subtask needs a parent ticket",
  });

/** One field per call, mirroring update_ticket's allowed patch keys (§4.8). */
export const ticketPatchSchema = z.discriminatedUnion("field", [
  z.object({ field: z.literal("title"), value: ticketTitle }),
  z.object({
    field: z.literal("description"),
    value: ticketDescription.nullable(),
  }),
  z.object({ field: z.literal("priority"), value: z.enum(TICKET_PRIORITIES) }),
  z.object({ field: z.literal("type"), value: z.enum(TICKET_TYPES) }),
  z.object({ field: z.literal("assignee_id"), value: nullableUuid }),
  z.object({ field: z.literal("parent_id"), value: nullableUuid }),
  z.object({ field: z.literal("due_date"), value: dueDate.nullable() }),
]);

export type TicketPatch = z.infer<typeof ticketPatchSchema>;

export const projectRefSchema = z.object({ orgId: uuid, projectId: uuid });

// Custom project statuses (admins, project settings).
const statusName = z.string().trim().min(1).max(40);
const statusCategory = z.enum(STATUS_CATEGORIES);

export const createStatusSchema = z.object({
  orgId: uuid,
  projectId: uuid,
  name: statusName,
  category: statusCategory,
});
export type CreateStatusInput = z.input<typeof createStatusSchema>;

export const updateStatusSchema = z.object({
  orgId: uuid,
  statusId: uuid,
  /** null keeps the current name (a default status keeps its translation). */
  name: statusName.nullable(),
  category: statusCategory,
});

export const reorderStatusesSchema = z.object({
  orgId: uuid,
  projectId: uuid,
  statusIds: z.array(uuid).min(1).max(20),
});

export const statusRefSchema = z.object({ orgId: uuid, statusId: uuid });

export const deleteStatusSchema = z.object({
  orgId: uuid,
  statusId: uuid,
  targetStatusId: nullableUuid,
});
export const ticketRefSchema = z.object({ orgId: uuid, ticketId: uuid });

/** Subtask parent picker search (bug/task/story of the project). */
export const searchParentsSchema = z.object({
  orgId: uuid,
  projectId: uuid,
  q: z.string().trim().min(1).max(100),
  exceptId: uuid.nullable().optional(),
});

export const updateTicketSchema = z.object({
  orgId: uuid,
  ticketId: uuid,
  patch: ticketPatchSchema,
});

export const setTicketLabelsSchema = z.object({
  orgId: uuid,
  ticketId: uuid,
  labels: ticketLabels,
});

/** §12 board move: both neighbor keys are required and differ from the ticket. */
export const moveTicketSchema = z
  .object({
    orgId: uuid,
    ticketId: uuid,
    statusKey: z.string().min(1).max(50),
    afterId: nullableUuid,
    beforeId: nullableUuid,
  })
  .refine((v) => v.afterId !== v.ticketId && v.beforeId !== v.ticketId, {
    path: ["ticketId"],
    message: "A neighbor cannot be the moved ticket",
  });

export const commentBody = z
  .string()
  .max(20_000)
  .refine((v) => v.trim().length > 0, {
    params: { i18nKey: "validation.required" },
    message: "Required",
  });

export const createCommentSchema = z.object({
  orgId: uuid,
  ticketId: uuid,
  body: commentBody,
});

export const editCommentSchema = z.object({
  orgId: uuid,
  commentId: uuid,
  body: commentBody,
});

export const commentRefSchema = z.object({ orgId: uuid, commentId: uuid });

export const watchTicketSchema = z.object({
  orgId: uuid,
  ticketId: uuid,
  watch: z.boolean(),
});

/** Marks the given notifications read, or all of the org when `ids` is absent. */
export const markNotificationsReadSchema = z.object({
  orgId: uuid,
  ids: z.array(z.number().int().positive()).min(1).max(200).optional(),
});

export const registerAttachmentSchema = z.object({
  orgId: uuid,
  ticketId: uuid,
  path: z.string().min(1).max(512),
  fileName: z.string().min(1).max(255),
  size: z.number().int().min(1),
  mimeType: z.string().max(255),
});

export const attachmentRefSchema = z.object({
  orgId: uuid,
  attachmentId: uuid,
});

export const errorEventRefSchema = z.object({ orgId: uuid, eventId: uuid });

export const updateOrgSchema = z.object({
  orgId: uuid,
  name: z.string().trim().min(2).max(80),
  slug: slugSchema,
  defaultLocale: z.enum(LOCALES),
});

export const deleteOrgSchema = z.object({
  orgId: uuid,
  confirmSlug: z.string().trim().min(1).max(40),
});

export const orgRefSchema = z.object({ orgId: uuid });

export const memberRoleSchema = z.object({
  orgId: uuid,
  userId: uuid,
  role: z.enum(ORG_ROLES),
});

export const memberRefSchema = z.object({ orgId: uuid, userId: uuid });

export const INVITABLE_ROLES = ["viewer", "member", "admin"] as const;

export const createInvitationSchema = z.object({
  orgId: uuid,
  email,
  role: z.enum(INVITABLE_ROLES),
});

export const invitationRefSchema = z.object({
  orgId: uuid,
  invitationId: uuid,
});

/** TOK-1: preset lifetimes offered by the create dialog (null = no expiry). */
export const TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;

const tokenName = z.string().trim().min(1).max(80);

export const createTokenSchema = z.object({
  orgId: uuid,
  name: tokenName,
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
});

export const renameTokenSchema = z.object({
  orgId: uuid,
  tokenId: uuid,
  name: tokenName,
});

export const tokenRefSchema = z.object({ orgId: uuid, tokenId: uuid });
