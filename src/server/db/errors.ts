import { APP_ERROR_CODES, type AppErrorCode } from "@/lib/domain/codes";
import type { FieldError } from "@/lib/domain/result";

// design §11: Postgres / PostgREST error → stable app code + message key.

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly messageKey: string;
  readonly fieldErrors?: Record<string, FieldError[]>;

  constructor(
    code: AppErrorCode,
    options: {
      messageKey?: string;
      fieldErrors?: Record<string, FieldError[]>;
      cause?: unknown;
    } = {},
  ) {
    super(code, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.messageKey = options.messageKey ?? `errors.${code}`;
    this.fieldErrors = options.fieldErrors;
  }
}

/** Shape shared by PostgrestError and raw pg errors. */
export type DbErrorLike = {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
};

const P0001_CODES = new Set<string>([
  "last_owner",
  "invalid_parent",
  "epic_cannot_have_parent",
  "epic_has_children",
  "subtask_requires_parent",
  "invalid_subtask_parent",
  "subtask_type_change",
  "has_subtasks",
  "immutable_field",
  "assignee_not_member",
  "status_not_in_project",
  "transition_not_allowed",
  "invalid_status_name",
  "status_name_taken",
  "status_limit_reached",
  "status_is_initial",
  "invalid_target_status",
  "invalid_status_order",
  "invitation_invalid",
  "invitation_expired",
  "invitation_email_mismatch",
  "email_not_confirmed",
  "invalid_rank",
  "actor_required",
  "project_not_found",
  "project_archived",
  "org_creation_disabled",
  "not_found",
  "not_a_member",
  "invalid_target",
  "invalid_patch",
  "forbidden",
]);

const UNIQUE_CONSTRAINTS: Record<string, AppErrorCode> = {
  projects_organization_id_key_key: "project_key_taken",
  organizations_slug_key: "slug_taken",
  labels_org_lower_name_idx: "label_exists",
  invitations_live_email_idx: "invitation_exists",
};

const CHECK_CONSTRAINTS: Record<string, AppErrorCode> = {
  organizations_slug_not_reserved: "slug_reserved",
};

function constraintName(err: DbErrorLike): string | null {
  const text = `${err.message ?? ""} ${err.details ?? ""}`;
  return /constraint "([^"]+)"/.exec(text)?.[1] ?? null;
}

function isAppErrorCode(value: string): value is AppErrorCode {
  return (APP_ERROR_CODES as readonly string[]).includes(value);
}

/** True for codes that callers should log at `error` (unexpected failures). */
export function isUnexpected(error: AppError): boolean {
  return error.code === "internal_error" || error.code === "actor_required";
}

export function toAppError(err: DbErrorLike): AppError {
  const code = err.code ?? "";
  const message = (err.message ?? "").trim();
  const options = { cause: err };

  if (code === "P0001") {
    if (P0001_CODES.has(message) && isAppErrorCode(message)) {
      return new AppError(message, options);
    }
    return new AppError("internal_error", options);
  }
  if (code === "23505") {
    const name = constraintName(err);
    return new AppError(
      (name && UNIQUE_CONSTRAINTS[name]) || "conflict",
      options,
    );
  }
  if (code === "23514") {
    const name = constraintName(err);
    return new AppError(
      (name && CHECK_CONSTRAINTS[name]) || "validation_failed",
      options,
    );
  }
  if (code === "42501") return new AppError("forbidden", options);
  if (code === "23503") return new AppError("invalid_reference", options);
  if (code === "PGRST116") return new AppError("not_found", options);
  // Invalid enum/uuid/date text from a client value.
  if (code === "22P02" || code === "22007" || code === "22008") {
    return new AppError("validation_failed", options);
  }
  return new AppError("internal_error", options);
}
