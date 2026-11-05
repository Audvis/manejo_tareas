import { publicEnv } from "@/lib/env-public";
import { cn } from "@/lib/utils";

/** Branding from NEXT_PUBLIC_APP_NAME / NEXT_PUBLIC_APP_LOGO_URL (PORT-4). */
export function Logo({ className }: { className?: string }) {
  const initials = publicEnv.appName
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className={cn("flex items-center gap-2 font-semibold", className)}>
      {publicEnv.appLogoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={publicEnv.appLogoUrl} alt="" className="size-7 rounded-md" />
      ) : (
        <span
          aria-hidden
          className="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground"
        >
          {initials || "MT"}
        </span>
      )}
      <span className="truncate">{publicEnv.appName}</span>
    </span>
  );
}
