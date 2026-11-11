import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import i18next from "eslint-plugin-i18next";

// design §2.2: the service-role client may only be imported by the org-scoped
// wrapper, the bootstrap module, and local scripts.
const adminClientRestriction = {
  paths: [
    {
      name: "@/lib/supabase/admin",
      message:
        "Use scopedDb(orgId) (src/server/db/scoped.ts) or adminBootstrap (src/server/db/bootstrap.ts).",
    },
  ],
  patterns: [
    {
      group: ["**/supabase/admin", "**/lib/supabase/admin*"],
      message:
        "Use scopedDb(orgId) (src/server/db/scoped.ts) or adminBootstrap (src/server/db/bootstrap.ts).",
    },
  ],
};

// design §2.2: adminBootstrap is only for MCP auth, the ingestion pipeline, cron,
// and the env → DB settings sync (review fix #2).
const bootstrapRestriction = {
  paths: [
    {
      name: "@/server/db/bootstrap",
      message:
        "adminBootstrap is limited to src/server/mcp/auth.ts, src/server/ingestion/{pipeline,cron}.ts and src/server/app-settings.ts.",
    },
  ],
  patterns: [
    {
      group: ["**/server/db/bootstrap", "**/db/bootstrap"],
      message:
        "adminBootstrap is limited to src/server/mcp/auth.ts, src/server/ingestion/{pipeline,cron}.ts and src/server/app-settings.ts.",
    },
  ],
};

// design §2.4: pure modules stay framework-free (QUAL-3).
const pureLibRestriction = {
  paths: [...adminClientRestriction.paths, ...bootstrapRestriction.paths],
  patterns: [
    ...adminClientRestriction.patterns,
    ...bootstrapRestriction.patterns,
    {
      group: ["next", "next/*", "@/server", "@/server/**", "@supabase/*"],
      message:
        "src/lib/{domain,crypto,errors,markdown} must not import next/*, @/server/**, or Supabase.",
    },
  ],
};

const merge = (...restrictions) => ({
  paths: restrictions.flatMap((r) => r.paths),
  patterns: restrictions.flatMap((r) => r.patterns),
});

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "aws/log-forwarder/.aws-sam/**",
    "src/lib/supabase/database.types.ts",
  ]),
  {
    rules: {
      "no-restricted-imports": [
        "error",
        merge(adminClientRestriction, bootstrapRestriction),
      ],
    },
  },
  {
    files: [
      "src/server/db/scoped.ts",
      "src/server/db/bootstrap.ts",
      "scripts/**",
    ],
    rules: {
      "no-restricted-imports": ["error", merge(bootstrapRestriction)],
    },
  },
  {
    files: [
      "src/server/mcp/auth.ts",
      "src/server/ingestion/pipeline.ts",
      "src/server/ingestion/cron.ts",
      "src/server/app-settings.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", merge(adminClientRestriction)],
    },
  },
  {
    files: [
      "src/lib/domain/**",
      "src/lib/crypto/**",
      "src/lib/errors/**",
      "src/lib/markdown/**",
    ],
    rules: {
      "no-restricted-imports": ["error", pureLibRestriction],
    },
  },
  {
    // design §6.3: user-visible JSX text must come from messages/*.json.
    files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/**"],
    plugins: { i18next },
    rules: {
      "i18next/no-literal-string": ["error", { mode: "jsx-text-only" }],
    },
  },
]);
