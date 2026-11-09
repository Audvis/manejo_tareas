import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { CreateTokenDialog } from "@/components/settings/tokens/CreateTokenDialog";
import { TokenList } from "@/components/settings/tokens/TokenList";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { roleAtLeast } from "@/lib/domain/roles";
import { publicEnv } from "@/lib/env-public";
import { getOrgContext } from "@/server/queries/org";
import { listApiTokens } from "@/server/queries/tokens";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} · ${t("tabs.tokens")}` };
}

/** TOK-1…4: API tokens for MCP agents (admins only, §5.1). */
export default async function SettingsTokensPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const t = await getTranslations("tokens");
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const tokens = isAdmin ? await listApiTokens(ctx.org.id) : [];

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>
            {isAdmin ? t("description") : t("adminOnly")}
          </CardDescription>
          {isAdmin ? (
            <CardAction>
              <CreateTokenDialog orgId={ctx.org.id} />
            </CardAction>
          ) : null}
        </CardHeader>
        {isAdmin ? (
          <CardContent>
            <TokenList orgId={ctx.org.id} tokens={tokens} />
          </CardContent>
        ) : null}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("mcp.title")}</CardTitle>
          <CardDescription>{t("mcp.description")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <div className="grid gap-1">
            <span className="text-muted-foreground">{t("mcp.endpoint")}</span>
            <code
              className="rounded-md border bg-muted px-3 py-2 font-mono text-xs break-all"
              data-testid="mcp-endpoint"
            >
              {`${publicEnv.appUrl}/api/mcp`}
            </code>
          </div>
          <div className="grid gap-1">
            <span className="text-muted-foreground">{t("mcp.header")}</span>
            <code className="rounded-md border bg-muted px-3 py-2 font-mono text-xs break-all">
              {"Authorization: Bearer mt_…"}
            </code>
          </div>
          <p className="text-xs text-muted-foreground">{t("mcp.hint")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
