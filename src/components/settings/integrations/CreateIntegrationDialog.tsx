"use client";

import { Plug } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import {
  INTEGRATION_TYPES,
  TICKET_PRIORITIES,
  type IntegrationType,
  type TicketPriority,
} from "@/lib/domain/enums";
import { publicEnv } from "@/lib/env-public";
import { ingestionUrl } from "@/lib/errors/integration-config";
import { createIntegration } from "@/server/actions/integrations";
import {
  IntegrationSecretDialog,
  type ShownSecret,
} from "./IntegrationSecretDialog";

export type ProjectOption = { id: string; key: string; name: string };

/** ING-1: type, name, target project and default priority. */
export function CreateIntegrationDialog({
  orgId,
  orgSlug,
  projects,
}: {
  orgId: string;
  orgSlug: string;
  projects: ProjectOption[];
}) {
  const t = useTranslations("integrations");
  const tCommon = useTranslations("common");
  const tPriority = useTranslations("tickets.priority");
  const router = useRouter();
  const { pending, run } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<IntegrationType>("sentry");
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [shown, setShown] = useState<ShownSecret | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const detailHref = (id: string) => `/${orgSlug}/settings/integrations/${id}`;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    run(
      () =>
        createIntegration({
          orgId,
          type,
          name,
          projectId,
          defaultPriority: priority,
        }),
      {
        refresh: false,
        onSuccess: (created) => {
          setOpen(false);
          setName("");
          toast.success(t("created"));
          if (created.signingSecret) {
            setCreatedId(created.integrationId);
            setShown({
              name: created.name,
              secret: created.signingSecret,
              ingestionUrl: ingestionUrl(
                publicEnv.appUrl,
                created.type,
                created.integrationId,
              ),
            });
          } else {
            router.push(detailHref(created.integrationId));
          }
        },
      },
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            size="sm"
            disabled={projects.length === 0}
            data-testid="new-integration"
          >
            <Plug className="size-4" />
            {t("create")}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("createTitle")}</DialogTitle>
            <DialogDescription>{t("createDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4" noValidate>
            <div className="grid gap-2">
              <Label htmlFor="integration-type">{t("type.label")}</Label>
              <Select
                value={type}
                onValueChange={(v) => setType(v as IntegrationType)}
              >
                <SelectTrigger
                  id="integration-type"
                  data-testid="integration-type"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INTEGRATION_TYPES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`type.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t(`setup.${type}`)}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="integration-name">{t("fields.name")}</Label>
              <Input
                id="integration-name"
                value={name}
                maxLength={80}
                required
                autoFocus
                placeholder={t("fields.namePlaceholder")}
                onChange={(e) => setName(e.target.value)}
                data-testid="integration-name"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="integration-project">{t("fields.project")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger id="integration-project">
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
              <Label htmlFor="integration-priority">
                {t("fields.defaultPriority")}
              </Label>
              <Select
                value={priority}
                onValueChange={(v) => setPriority(v as TicketPriority)}
              >
                <SelectTrigger id="integration-priority">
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
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                {tCommon("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={pending || !name.trim() || !projectId}
                data-testid="create-integration-submit"
              >
                {pending ? tCommon("creating") : t("submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <IntegrationSecretDialog
        shown={shown}
        onClose={() => {
          setShown(null);
          if (createdId) router.push(detailHref(createdId));
        }}
      />
    </>
  );
}
