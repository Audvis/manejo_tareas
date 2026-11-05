import { z } from "zod";
import { TICKET_PRIORITIES, TICKET_TYPES } from "./enums";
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

export const createTicketSchema = z.object({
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
export const ticketRefSchema = z.object({ orgId: uuid, ticketId: uuid });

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
