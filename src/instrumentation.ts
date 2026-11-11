// Next.js startup hook. Mirrors env settings into the database once per
// server instance (see src/server/app-settings.ts).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { syncAppSettings } = await import("@/server/app-settings");
  const { log } = await import("@/server/log");
  try {
    await syncAppSettings();
    log.info("app_settings.synced");
  } catch (err) {
    log.error("app_settings.sync_failed", {
      outcome: err instanceof Error ? err.message : "unknown",
    });
  }
}
