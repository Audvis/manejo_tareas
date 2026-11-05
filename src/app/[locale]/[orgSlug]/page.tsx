import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

export default async function OrgHome({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  redirect({ href: `/${orgSlug}/projects`, locale: await getLocale() });
}
