"use server";

import { z } from "zod";
import { INTEGRATION_TYPES, TICKET_PRIORITIES } from "@/lib/domain/enums";
import {
  CONFIG_SCHEMAS,
  defaultIntegrationConfig,
} from "@/lib/errors/integration-config";
import { createClient } from "@/lib/supabase/server";
import { requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { retryDeliveries, type RetryResult } from "@/server/ingestion/retry";
import { checkConfiguredSentryUrl } from "@/server/ingestion/sentry-url-policy";
import { withAction } from "./_with-action";

// design §4.5, §8.2, §4.8 (ING-1, ING-7, ING-12): integrations are managed by
// admins with the user client (RLS + definer RPC checks). Secrets are
// write-only; generated ones are returned exactly once.

const uuid = z.uuid();
const name = z.string().trim().min(1).max(80);
const ref = z.object({ orgId: uuid, integrationId: uuid });

const createSchema = z.object({
  orgId: uuid,
  type: z.enum(INTEGRATION_TYPES),
  name,
  projectId: uuid,
  defaultPriority: z.enum(TICKET_PRIORITIES),
});

export type CreatedIntegration = {
  integrationId: string;
  type: (typeof INTEGRATION_TYPES)[number];
  name: string;
  /** Generated signing secret (generic, logs), shown once. */
  signingSecret: string | null;
};

export const createIntegration = withAction(
  "createIntegration",
  createSchema,
  async (input): Promise<CreatedIntegration> => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_integration", {
      p_org_id: input.orgId,
      p_type: input.type,
      p_name: input.name,
      p_project_id: input.projectId,
      p_config: defaultIntegrationConfig(input.type),
      p_default_priority: input.defaultPriority,
      p_default_assignee_id: null as unknown as string,
    });
    if (error) throw toAppError(error);
    const row = data?.[0];
    if (!row) throw new AppError("internal_error");
    return {
      integrationId: row.integration_id,
      type: input.type,
      name: input.name,
      signingSecret: row.signing_secret ?? null,
    };
  },
);

const updateSchema = ref.extend({
  name,
  projectId: uuid,
  defaultPriority: z.enum(TICKET_PRIORITIES),
  defaultAssigneeId: uuid.nullable(),
  config: z.record(z.string(), z.unknown()),
});

export const updateIntegration = withAction(
  "updateIntegration",
  updateSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data: current, error: readError } = await supabase
      .from("integrations")
      .select("type")
      .eq("organization_id", input.orgId)
      .eq("id", input.integrationId)
      .is("deleted_at", null)
      .maybeSingle();
    if (readError) throw toAppError(readError);
    if (!current) throw new AppError("not_found");

    // §8.2: the stored config is validated by the schema of its type.
    const parsed = CONFIG_SCHEMAS[current.type].safeParse(input.config);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new AppError("validation_failed", {
        fieldErrors: {
          [`config.${issue?.path.join(".") ?? ""}`]: [
            {
              key: "integrations.form.invalidConfig",
              values: { field: issue?.path.join(".") || "config" },
            },
          ],
        },
      });
    }
    // SSRF guard: the enrichment fetch goes to this origin with the API token.
    const baseUrl = (parsed.data as { sentryBaseUrl?: string }).sentryBaseUrl;
    if (baseUrl !== undefined && !checkConfiguredSentryUrl(baseUrl).ok) {
      throw new AppError("validation_failed", {
        fieldErrors: {
          "config.sentryBaseUrl": [
            {
              key: "integrations.form.invalidConfig",
              values: { field: "sentryBaseUrl" },
            },
          ],
        },
      });
    }
    const { data, error } = await supabase
      .from("integrations")
      .update({
        name: input.name,
        project_id: input.projectId,
        default_priority: input.defaultPriority,
        default_assignee_id: input.defaultAssigneeId,
        config: parsed.data as never,
      })
      .eq("organization_id", input.orgId)
      .eq("id", input.integrationId)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("forbidden");
    return { saved: true };
  },
);

const secretsSchema = ref.extend({
  /** Sentry client secret (32–128 chars); undefined keeps the current value. */
  signingSecret: z.string().trim().min(32).max(128).optional(),
  /** Sentry auth token (20–256 chars); "" clears it, undefined keeps it. */
  apiToken: z
    .union([z.literal(""), z.string().trim().min(20).max(256)])
    .optional(),
});

export const setIntegrationSecrets = withAction(
  "setIntegrationSecrets",
  secretsSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_integration_secrets", {
      p_integration_id: input.integrationId,
      p_signing_secret: (input.signingSecret ?? null) as string,
      p_api_token: (input.apiToken ?? null) as string,
      p_rotate: false,
    });
    if (error) throw toAppError(error);
    return { saved: true };
  },
);

/** Generic / logs: a new signing secret, returned once. */
export const rotateIntegrationSecret = withAction(
  "rotateIntegrationSecret",
  ref,
  async (input): Promise<{ signingSecret: string }> => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("set_integration_secrets", {
      p_integration_id: input.integrationId,
      p_signing_secret: null as unknown as string,
      p_api_token: null as unknown as string,
      p_rotate: true,
    });
    if (error) throw toAppError(error);
    if (!data) throw new AppError("internal_error");
    return { signingSecret: data };
  },
);

export const setIntegrationEnabled = withAction(
  "setIntegrationEnabled",
  ref.extend({ enabled: z.boolean() }),
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("integrations")
      .update({ enabled: input.enabled })
      .eq("organization_id", input.orgId)
      .eq("id", input.integrationId)
      .is("deleted_at", null)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("not_found");
    return { enabled: input.enabled };
  },
);

/** Soft delete: the principal and the history stay; the URL returns 404. */
export const deleteIntegration = withAction(
  "deleteIntegration",
  ref,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("integrations")
      .update({ deleted_at: new Date().toISOString(), enabled: false })
      .eq("organization_id", input.orgId)
      .eq("id", input.integrationId)
      .is("deleted_at", null)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("not_found");
    return { deleted: true };
  },
);

const retrySchema = ref.extend({
  deliveryIds: z.union([
    z.literal("all_retryable"),
    z.array(uuid).min(1).max(100),
  ]),
});

/** ING-7: admin check with the user client, then the service-role retry. */
export const retryIntegrationDeliveries = withAction(
  "retryIntegrationDeliveries",
  retrySchema,
  async (input): Promise<RetryResult[]> => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data } = await supabase
      .from("integrations")
      .select("id")
      .eq("organization_id", input.orgId)
      .eq("id", input.integrationId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!data) throw new AppError("not_found");
    return retryDeliveries({
      orgId: input.orgId,
      integrationId: input.integrationId,
      deliveryIds: input.deliveryIds,
    });
  },
);
