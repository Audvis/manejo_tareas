import { ChevronLeft, ChevronRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/** Page size 50 with an exact total (§10). */
export async function Pagination({
  page,
  pageSize,
  total,
  hrefForPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  hrefForPage: (page: number) => string;
}) {
  const t = await getTranslations("list.pagination");
  const format = await getFormatter();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : Math.min((page - 1) * pageSize + 1, total);
  const to = Math.min(page * pageSize, total);

  return (
    <nav
      aria-label={t("label")}
      className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
      data-testid="pagination"
    >
      <span data-testid="pagination-summary">
        {t("summary", {
          from: format.number(from),
          to: format.number(to),
          total: format.number(total),
        })}
      </span>
      <div className="flex items-center gap-2">
        <span>{t("page", { page, pages })}</span>
        {page > 1 ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={hrefForPage(Math.min(page - 1, pages))} scroll={false}>
              <ChevronLeft className="size-4" />
              {t("previous")}
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <ChevronLeft className="size-4" />
            {t("previous")}
          </Button>
        )}
        {page < pages ? (
          <Button variant="outline" size="sm" asChild>
            <Link
              href={hrefForPage(page + 1)}
              scroll={false}
              data-testid="page-next"
            >
              {t("next")}
              <ChevronRight className="size-4" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            {t("next")}
            <ChevronRight className="size-4" />
          </Button>
        )}
      </div>
    </nav>
  );
}
