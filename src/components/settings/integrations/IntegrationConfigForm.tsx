"use client";

import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ERROR_LEVELS,
  TICKET_PRIORITIES,
  type ErrorLevel,
  type TicketPriority,
} from "@/lib/domain/enums";
import type {
  LogsConfig,
  SentryConfig,
  SnsConfig,
} from "@/lib/errors/integration-config";
import { DEFAULT_PRIORITY_RULES } from "@/lib/errors/priority";
import { updateIntegration } from "@/server/actions/integrations";
import type { IntegrationDetail } from "@/server/queries/integrations";
import type { ProjectOption } from "./CreateIntegrationDialog";

export type MemberChoice = { id: string; displayName: string };

type RuleDraft = {
  key: number;
  levels: ErrorLevel[];
  environments: string;
  priority: TicketPriority;
};

const UNASSIGNED = "__none__";

function splitList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Keys start at `firstKey` so server and client render the same ids. */
function toDrafts(
  rules: {
    levels?: ErrorLevel[];
    environments?: string[];
    priority: TicketPriority;
  }[],
  firstKey: number,
): RuleDraft[] {
  return rules.map((r, i) => ({
    key: firstKey + i,
    levels: r.levels ?? [],
    environments: (r.environments ?? []).join(", "),
    priority: r.priority,
  }));
}

/**
 * design §8.2 / §8.5: general fields plus the per-type config, including the
 * ordered priority-rule editor seeded with the §8.5 defaults. The server
 * validates the whole config with the zod schema of the integration type.
 */
export function IntegrationConfigForm({
  orgId,
  integration,
  projects,
  members,
}: {
  orgId: string;
  integration: IntegrationDetail;
  projects: ProjectOption[];
  members: MemberChoice[];
}) {
  const t = useTranslations("integrations");
  const tCommon = useTranslations("common");
  const tPriority = useTranslations("tickets.priority");
  const tLevel = useTranslations("errorsPanel.level");
  const { pending, run } = useActionRunner();
  const config = integration.config;

  const [name, setName] = useState(integration.name);
  const [projectId, setProjectId] = useState(integration.projectId);
  const [defaultPriority, setDefaultPriority] = useState(
    integration.defaultPriority,
  );
  const [assignee, setAssignee] = useState(
    integration.defaultAssigneeId ?? UNASSIGNED,
  );
  const [rules, setRules] = useState(() => toDrafts(config.priorityRules, 0));
  const nextKey = useRef(config.priorityRules.length);
  const takeKeys = (count: number) => {
    const first = nextKey.current;
    nextKey.current += count;
    return first;
  };
  const [windowMinutes, setWindowMinutes] = useState(
    String(config.occurrenceCommentWindowMinutes),
  );
  const [ignoreEnvironments, setIgnoreEnvironments] = useState(
    config.ignoreEnvironments.join(", "),
  );
  const [labels, setLabels] = useState(config.ticketLabels.join(", "));
  const sentry = config as SentryConfig;
  const sns = config as SnsConfig;
  const logs = config as LogsConfig;
  const [sentryBaseUrl, setSentryBaseUrl] = useState(
    sentry.sentryBaseUrl ?? "https://sentry.io",
  );
  const [sentryOrgSlug, setSentryOrgSlug] = useState(
    sentry.sentryOrgSlug ?? "",
  );
  const [topicArns, setTopicArns] = useState(
    (sns.allowedTopicArns ?? []).join("\n"),
  );
  const [insufficientData, setInsufficientData] = useState(
    sns.ticketInsufficientData ?? false,
  );
  const [minLevel, setMinLevel] = useState<ErrorLevel>(
    logs.minLevel ?? "error",
  );

  const updateRule = (key: number, patch: Partial<RuleDraft>) =>
    setRules((list) =>
      list.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    );
  const moveRule = (index: number, delta: number) =>
    setRules((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item!);
      return next;
    });

  function buildConfig(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      priorityRules: rules.map((r) => {
        const envs = splitList(r.environments);
        return {
          ...(r.levels.length > 0 ? { levels: r.levels } : {}),
          ...(envs.length > 0 ? { environments: envs } : {}),
          priority: r.priority,
        };
      }),
      occurrenceCommentWindowMinutes: Number(windowMinutes),
      ignoreEnvironments: splitList(ignoreEnvironments),
      ticketLabels: splitList(labels),
    };
    if (integration.type === "sentry") {
      out.sentryBaseUrl = sentryBaseUrl.trim();
      if (sentryOrgSlug.trim()) out.sentryOrgSlug = sentryOrgSlug.trim();
    } else if (integration.type === "cloudwatch_sns") {
      out.allowedTopicArns = splitList(topicArns);
      out.ticketInsufficientData = insufficientData;
    } else if (integration.type === "cloudwatch_logs") {
      out.minLevel = minLevel;
    }
    return out;
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    run(
      () =>
        updateIntegration({
          orgId,
          integrationId: integration.id,
          name,
          projectId,
          defaultPriority,
          defaultAssigneeId: assignee === UNASSIGNED ? null : assignee,
          config: buildConfig(),
        }),
      { onSuccess: () => toast.success(t("config.saved")) },
    );
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-6"
      noValidate
      data-testid="integration-config-form"
    >
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="cfg-name">{t("fields.name")}</Label>
          <Input
            id="cfg-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="cfg-project">{t("fields.project")}</Label>
          <Select value={projectId} onValueChange={setProjectId}>
            <SelectTrigger id="cfg-project">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {`${p.key} · ${p.name}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="cfg-priority">{t("fields.defaultPriority")}</Label>
          <Select
            value={defaultPriority}
            onValueChange={(v) => setDefaultPriority(v as TicketPriority)}
          >
            <SelectTrigger id="cfg-priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TICKET_PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {tPriority(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="cfg-assignee">{t("fields.defaultAssignee")}</Label>
          <Select value={assignee} onValueChange={setAssignee}>
            <SelectTrigger id="cfg-assignee">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED}>
                {t("fields.unassigned")}
              </SelectItem>
              {members.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      <section className="grid gap-3" data-testid="priority-rules">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid gap-0.5">
            <h3 className="text-sm font-medium">{t("config.rules")}</h3>
            <p className="text-xs text-muted-foreground">
              {t("config.rulesHint")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setRules(
                toDrafts(
                  DEFAULT_PRIORITY_RULES,
                  takeKeys(DEFAULT_PRIORITY_RULES.length),
                ),
              )
            }
          >
            <RotateCcw className="size-4" />
            {t("config.resetRules")}
          </Button>
        </div>
        <ol className="grid gap-3">
          {rules.map((rule, index) => (
            <li key={rule.key} className="grid gap-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {t("config.rule", { n: index + 1 })}
                </span>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={index === 0}
                    aria-label={t("config.moveUp")}
                    onClick={() => moveRule(index, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={index === rules.length - 1}
                    aria-label={t("config.moveDown")}
                    onClick={() => moveRule(index, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-destructive"
                    aria-label={t("config.removeRule")}
                    onClick={() =>
                      setRules((list) => list.filter((r) => r.key !== rule.key))
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-xs text-muted-foreground">
                  {t("config.ruleLevels")}
                </legend>
                <div className="flex flex-wrap gap-3">
                  {ERROR_LEVELS.map((level) => (
                    <label
                      key={level}
                      className="flex items-center gap-1.5 text-sm"
                    >
                      <Checkbox
                        checked={rule.levels.includes(level)}
                        onCheckedChange={(checked) =>
                          updateRule(rule.key, {
                            levels: checked
                              ? [...rule.levels, level]
                              : rule.levels.filter((l) => l !== level),
                          })
                        }
                      />
                      {tLevel(level)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                <div className="grid gap-1">
                  <Label
                    htmlFor={`rule-env-${rule.key}`}
                    className="text-xs text-muted-foreground"
                  >
                    {t("config.ruleEnvironments")}
                  </Label>
                  <Input
                    id={`rule-env-${rule.key}`}
                    value={rule.environments}
                    placeholder={t("config.listPlaceholder")}
                    onChange={(e) =>
                      updateRule(rule.key, { environments: e.target.value })
                    }
                  />
                </div>
                <div className="grid gap-1">
                  <Label
                    htmlFor={`rule-priority-${rule.key}`}
                    className="text-xs text-muted-foreground"
                  >
                    {t("config.rulePriority")}
                  </Label>
                  <Select
                    value={rule.priority}
                    onValueChange={(v) =>
                      updateRule(rule.key, { priority: v as TicketPriority })
                    }
                  >
                    <SelectTrigger id={`rule-priority-${rule.key}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TICKET_PRIORITIES.map((p) => (
                        <SelectItem key={p} value={p}>
                          {tPriority(p)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={rules.length >= 20}
            onClick={() =>
              setRules((list) => [
                ...list,
                {
                  key: takeKeys(1),
                  levels: [],
                  environments: "",
                  priority: defaultPriority,
                },
              ])
            }
          >
            <Plus className="size-4" />
            {t("config.addRule")}
          </Button>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="cfg-window">{t("config.commentWindow")}</Label>
          <Input
            id="cfg-window"
            type="number"
            min={5}
            max={10080}
            value={windowMinutes}
            onChange={(e) => setWindowMinutes(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("config.commentWindowHint")}
          </p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="cfg-ignore">{t("config.ignoreEnvironments")}</Label>
          <Input
            id="cfg-ignore"
            value={ignoreEnvironments}
            placeholder={t("config.listPlaceholder")}
            onChange={(e) => setIgnoreEnvironments(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("config.listHint")}
          </p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="cfg-labels">{t("config.labels")}</Label>
          <Input
            id="cfg-labels"
            value={labels}
            onChange={(e) => setLabels(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("config.listHint")}
          </p>
        </div>

        {integration.type === "sentry" ? (
          <>
            <div className="grid gap-2">
              <Label htmlFor="cfg-sentry-url">
                {t("config.sentryBaseUrl")}
              </Label>
              <Input
                id="cfg-sentry-url"
                value={sentryBaseUrl}
                onChange={(e) => setSentryBaseUrl(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cfg-sentry-org">
                {t("config.sentryOrgSlug")}
              </Label>
              <Input
                id="cfg-sentry-org"
                value={sentryOrgSlug}
                maxLength={64}
                onChange={(e) => setSentryOrgSlug(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("config.sentryOrgSlugHint")}
              </p>
            </div>
          </>
        ) : null}

        {integration.type === "cloudwatch_sns" ? (
          <>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="cfg-topics">{t("config.allowedTopicArns")}</Label>
              <Textarea
                id="cfg-topics"
                rows={3}
                value={topicArns}
                className="font-mono text-xs"
                placeholder="arn:aws:sns:us-east-1:123456789012:alarms"
                onChange={(e) => setTopicArns(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("config.allowedTopicArnsHint")}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={insufficientData}
                onCheckedChange={(v) => setInsufficientData(v === true)}
              />
              {t("config.ticketInsufficientData")}
            </label>
          </>
        ) : null}

        {integration.type === "cloudwatch_logs" ? (
          <div className="grid gap-2">
            <Label htmlFor="cfg-min-level">{t("config.minLevel")}</Label>
            <Select
              value={minLevel}
              onValueChange={(v) => setMinLevel(v as ErrorLevel)}
            >
              <SelectTrigger id="cfg-min-level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ERROR_LEVELS.map((level) => (
                  <SelectItem key={level} value={level}>
                    {tLevel(level)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </section>

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={pending || !name.trim()}
          data-testid="save-integration"
        >
          {pending ? tCommon("saving") : tCommon("save")}
        </Button>
      </div>
    </form>
  );
}
