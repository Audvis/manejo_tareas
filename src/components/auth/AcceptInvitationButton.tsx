"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/FormAlert";
import { Button } from "@/components/ui/button";
import { acceptInvitation } from "@/server/actions/invitations";

export function AcceptInvitationButton({ token }: { token: string }) {
  const t = useTranslations("invitations");
  const tCommon = useTranslations("common");
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);

  function accept() {
    setErrorKey(null);
    startTransition(async () => {
      const result = await acceptInvitation({ token });
      if (result.ok) {
        toast.success(t("accepted"));
        window.location.assign(result.data.redirectTo);
        return;
      }
      setErrorKey(result.error.messageKey);
    });
  }

  return (
    <div className="grid gap-3">
      <FormAlert messageKey={errorKey} />
      <Button
        onClick={accept}
        disabled={pending}
        data-testid="accept-invitation"
      >
        {pending ? tCommon("loading") : t("accept")}
      </Button>
    </div>
  );
}
