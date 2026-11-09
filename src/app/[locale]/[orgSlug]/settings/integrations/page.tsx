import { Plug, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { CopyField } from "@/components/settings/integrations/CopyField";
import { CreateIntegrationDialog } from "@/components/settings/integrations/CreateIntegrationDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { roleAtLeast } from "@/lib/domain/roles";
import { publicEnv } from "@/lib/env-public";
import { ingestionUrl } from "@/lib/errors/integration-config";
import { listIntegrations } from "@/server/queries/integrations";
import { getOrgContext } from "@/server/queries/org";
import { listProjects } from "@/server/queries/projects";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} · ${t("tabs.integrations")}` };
}

/** ING-1, ING-12: integrations list with ingestion URLs and setup hints. */
export default async function SettingsIntegrationsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const t = await getTranslations("integrations");
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const [integrations, projects] = await Promise.all([
    listIntegrations(ctx.org.id),
    isAdmin ? listProjects(ctx.org.id) : Promise.resolve([]),
  ]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>
          {isAdmin ? t("description") : t("adminOnly")}
        </CardDescription>
        {isAdmin ? (
          <CardAction>
            <CreateIntegrationDialog
              orgId={ctx.org.id}
              orgSlug={ctx.org.slug}
              projects={projects.map((p) => ({
                id: p.id,
                key: p.key,
                name: p.name,
              }))}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        {integrations.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
            <Plug className="size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          </div>
        ) : (
          <ul
            className="divide-y rounded-lg border"
            data-testid="integration-list"
          >
            {integrations.map((integration) => (
              <li
                key={integration.id}
                className="grid gap-3 px-4 py-4"
                data-testid={`integration-${integration.id}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{integration.name}</span>
                  <Badge variant="secondary" className="font-normal">
                    {t(`type.${integration.type}`)}
                  </Badge>
                  <Badge
                    variant={integration.enabled ? "default" : "outline"}
                    className="font-normal"
                  >
                    {integration.enabled ? t("enabled") : t("disabled")}
                  </Badge>
                  {integration.projectArchived ? (
                    <Badge variant="destructive" className="font-normal">
                      {t("projectArchived")}
                    </Badge>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {`→ ${integration.projectKey ?? ""} · ${integration.projectName ?? ""}`}
                  </span>
                  {isAdmin ? (
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className="ml-auto"
                    >
                      <Link
                        href={`/${ctx.org.slug}/settings/integrations/${integration.id}`}
                        data-testid={`configure-${integration.id}`}
                      >
                        <Settings2 className="size-4" />
                        {t("configure")}
                      </Link>
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-1">
                  <span className="text-xs text-muted-foreground">
                    {t("ingestionUrl")}
                  </span>
                  <CopyField
                    value={ingestionUrl(
                      publicEnv.appUrl,
                      integration.type,
                      integration.id,
                    )}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(`setup.${integration.type}`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
