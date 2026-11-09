import { ArrowLeft, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { CopyField } from "@/components/settings/integrations/CopyField";
import { DeliveryLog } from "@/components/settings/integrations/DeliveryLog";
import { IntegrationConfigForm } from "@/components/settings/integrations/IntegrationConfigForm";
import { IntegrationSecretsCard } from "@/components/settings/integrations/IntegrationSecretsCard";
import {
  DeleteIntegrationButton,
  IntegrationEnabledToggle,
} from "@/components/settings/integrations/IntegrationStateControls";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { roleAtLeast } from "@/lib/domain/roles";
import { publicEnv } from "@/lib/env-public";
import { ingestionUrl } from "@/lib/errors/integration-config";
import { isRetryable } from "@/server/ingestion/retry";
import { getIntegration, listDeliveries } from "@/server/queries/integrations";
import { getOrgContext } from "@/server/queries/org";
import { listMembers, listProjects } from "@/server/queries/projects";

// design §8.1: the retry server action (50 s budget) inherits this.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} · ${t("tabs.integrations")}` };
}

/** ING-7, ING-12: config, secrets, delivery log with retry. Admins only. */
export default async function IntegrationDetailPage({
  params,
}: {
  params: Promise<{ orgSlug: string; integrationId: string }>;
}) {
  const { orgSlug, integrationId } = await params;
  if (!UUID.test(integrationId)) notFound();
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const t = await getTranslations("integrations");

  const back = (
    <Button asChild variant="ghost" size="sm" className="justify-self-start">
      <Link href={`/${ctx.org.slug}/settings/integrations`}>
        <ArrowLeft className="size-4" />
        {t("back")}
      </Link>
    </Button>
  );

  if (!roleAtLeast(ctx.role, "admin")) {
    return (
      <div className="grid gap-4">
        {back}
        <Card>
          <CardHeader>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>{t("adminOnly")}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const integration = await getIntegration(ctx.org.id, integrationId);
  if (!integration) notFound();
  const [deliveries, projects, members] = await Promise.all([
    listDeliveries(ctx.org.id, integration.id),
    listProjects(ctx.org.id, true),
    listMembers(ctx.org.id),
  ]);
  const now = new Date();
  const url = ingestionUrl(publicEnv.appUrl, integration.type, integration.id);
  const projectOptions = projects
    .filter((p) => !p.archived_at || p.id === integration.projectId)
    .map((p) => ({ id: p.id, key: p.key, name: p.name }));

  return (
    <div className="grid gap-6">
      {back}
      {integration.projectArchived ? (
        <Alert variant="destructive" data-testid="archived-banner">
          <TriangleAlert className="size-4" />
          <AlertDescription>{t("archivedBanner")}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{integration.name}</CardTitle>
          <CardDescription>{t(`type.${integration.type}`)}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">
              {t("ingestionUrl")}
            </span>
            <CopyField value={url} testId="ingestion-url" />
            <p className="text-xs text-muted-foreground">
              {t(`setup.${integration.type}`)}
            </p>
          </div>
          <IntegrationEnabledToggle
            orgId={ctx.org.id}
            integrationId={integration.id}
            enabled={integration.enabled}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("config.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <IntegrationConfigForm
            orgId={ctx.org.id}
            integration={integration}
            projects={projectOptions}
            members={members.map((m) => ({
              id: m.id,
              displayName: m.displayName,
            }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("secrets.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <IntegrationSecretsCard
            orgId={ctx.org.id}
            integrationId={integration.id}
            name={integration.name}
            type={integration.type}
            ingestionUrl={url}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("deliveries.title")}</CardTitle>
          <CardDescription>{t("deliveries.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <DeliveryLog
            orgId={ctx.org.id}
            integrationId={integration.id}
            deliveries={deliveries.map((d) => ({
              ...d,
              retryable: isRetryable(
                {
                  status: d.status,
                  status_reason: d.statusReason,
                  received_at: d.receivedAt,
                },
                now,
              ),
            }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("danger.title")}</CardTitle>
          <CardDescription>{t("danger.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteIntegrationButton
            orgId={ctx.org.id}
            orgSlug={ctx.org.slug}
            integrationId={integration.id}
            name={integration.name}
          />
        </CardContent>
      </Card>
    </div>
  );
}
