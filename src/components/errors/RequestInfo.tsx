"use client";

import { useTranslations } from "next-intl";
import { MASKED, type RequestInfoData } from "@/lib/errors/event-view";
import { cn } from "@/lib/utils";

function pretty(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2) ?? "";
}

/** Method + URL, query, masked header table and body (ING-11). */
export function RequestInfo({ request }: { request: RequestInfoData }) {
  const t = useTranslations("errorsPanel.request");
  return (
    <div className="grid gap-3 text-xs" data-testid="request-info">
      {request.url || request.method ? (
        <p className="font-mono break-all">
          {request.method ? (
            <span className="mr-2 rounded-sm bg-muted px-1.5 py-0.5 font-semibold">
              {request.method}
            </span>
          ) : null}
          {request.url}
        </p>
      ) : null}
      {request.query &&
      (typeof request.query === "string" ||
        Object.keys(request.query).length > 0) ? (
        <div className="grid gap-1">
          <span className="font-medium text-muted-foreground">
            {t("query")}
          </span>
          <pre className="overflow-x-auto rounded-md bg-muted/60 p-2">
            {pretty(request.query)}
          </pre>
        </div>
      ) : null}
      {request.headers.length > 0 ? (
        <div className="grid gap-1">
          <span className="font-medium text-muted-foreground">
            {t("headers")}
          </span>
          <table className="w-full table-fixed overflow-hidden rounded-md border">
            <tbody className="divide-y">
              {request.headers.map(([name, value]) => (
                <tr key={name} data-testid={`header-${name.toLowerCase()}`}>
                  <th
                    scope="row"
                    className="w-1/3 truncate bg-muted/40 px-2 py-1 text-left font-mono font-medium"
                  >
                    {name}
                  </th>
                  <td
                    className={cn(
                      "px-2 py-1 font-mono break-all",
                      value === MASKED && "text-muted-foreground italic",
                    )}
                  >
                    {value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {request.data !== null && request.data !== undefined ? (
        <div className="grid gap-1">
          <span className="font-medium text-muted-foreground">{t("body")}</span>
          <pre className="max-h-60 overflow-auto rounded-md bg-muted/60 p-2">
            {pretty(request.data)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
