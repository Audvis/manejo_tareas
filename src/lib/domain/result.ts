// The only definition of the server action result contract (design §11).
import type { AppErrorCode } from "./codes";

export type FieldError = {
  key: string;
  values?: Record<string, string | number>;
};

export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: AppErrorCode;
        messageKey: string;
        fieldErrors?: Record<string, FieldError[]>;
      };
    };
