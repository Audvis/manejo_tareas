import { AUTH_ERROR_CODES, type AuthErrorCode } from "@/lib/domain/codes";
import { AppError } from "@/server/db/errors";
import { log } from "@/server/log";

// design §6.1: Supabase's English auth messages are never shown. Known codes
// map to auth.errors.<code>, everything else to auth.errors.unknown.

type AuthErrorLike = { code?: string | null; status?: number; name?: string };

export function authErrorCode(err: AuthErrorLike): AuthErrorCode {
  const code = err.code ?? "";
  return (AUTH_ERROR_CODES as readonly string[]).includes(code)
    ? (code as AuthErrorCode)
    : "unknown";
}

export function authErrorKey(err: AuthErrorLike): string {
  return `auth.errors.${authErrorCode(err)}`;
}

/** Logs the code only (never the message) and returns an AppError for withAction. */
export function toAuthAppError(err: AuthErrorLike, flow: string): AppError {
  log.info("auth.failed", {
    flow,
    outcome: err.code ?? "unknown",
    status: err.status,
  });
  return new AppError("auth_failed", { messageKey: authErrorKey(err) });
}
