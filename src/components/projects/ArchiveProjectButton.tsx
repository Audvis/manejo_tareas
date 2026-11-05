"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { archiveProject, unarchiveProject } from "@/server/actions/projects";

export function ArchiveProjectButton({
  orgId,
  projectId,
  archived,
}: {
  orgId: string;
  projectId: string;
  archived: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const action = archived ? unarchiveProject : archiveProject;
      const result = await action({ orgId, projectId });
      if (result.ok) {
        toast.success(
          t(
            archived
              ? "projects.settings.unarchived"
              : "projects.settings.archived",
          ),
        );
        router.refresh();
        return;
      }
      toast.error(t(result.error.messageKey));
    });
  }

  return (
    <Button
      variant={archived ? "default" : "outline"}
      onClick={toggle}
      disabled={pending}
      data-testid="archive-project"
    >
      {archived ? (
        <ArchiveRestore className="size-4" />
      ) : (
        <Archive className="size-4" />
      )}
      {t(
        archived ? "projects.settings.unarchive" : "projects.settings.archive",
      )}
    </Button>
  );
}
