import "server-only";
import { MIB } from "@/lib/domain/attachments";
import { adminBootstrap } from "@/server/db/bootstrap";
import { env } from "@/server/env";

/**
 * Pushes the env-driven settings the database enforces on its own:
 * ORG_CREATION_ENABLED (create_organization RPC) and
 * NEXT_PUBLIC_ATTACHMENT_MAX_MB (attachments bucket file_size_limit).
 * Runs at server startup (src/instrumentation.ts) and before org creation.
 */
export function syncAppSettings(): Promise<void> {
  return adminBootstrap.syncAppSettings({
    orgCreationEnabled: env.ORG_CREATION_ENABLED,
    attachmentMaxBytes: env.NEXT_PUBLIC_ATTACHMENT_MAX_MB * MIB,
  });
}
