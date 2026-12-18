import { publicEnv } from "@/lib/env-public";
import { cn } from "@/lib/utils";

/** Branding from NEXT_PUBLIC_APP_NAME / NEXT_PUBLIC_APP_LOGO_URL (PORT-4). */
export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "flex items-center gap-2.5 font-semibold tracking-tight",
        className,
      )}
    >
      {publicEnv.appLogoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={publicEnv.appLogoUrl} alt="" className="size-8 rounded-lg" />
      ) : (
        <span
          aria-hidden
          className="relative flex size-8 items-center justify-center overflow-hidden rounded-lg bg-brand text-white shadow-md ring-1 shadow-primary/30 ring-white/20 ring-inset"
        >
          {/* Three stacked cards, the top one checked. */}
          <svg viewBox="0 0 24 24" className="size-[18px]" fill="none">
            <rect
              x="5"
              y="14"
              width="14"
              height="5"
              rx="1.6"
              fill="currentColor"
              opacity=".45"
            />
            <rect
              x="4"
              y="9.5"
              width="16"
              height="5"
              rx="1.6"
              fill="currentColor"
              opacity=".7"
            />
            <rect
              x="3"
              y="4"
              width="18"
              height="6.5"
              rx="1.8"
              fill="currentColor"
            />
            <path
              d="m8.5 7.2 1.6 1.6 3.4-3.2"
              stroke="var(--brand-via)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
      <span className="truncate text-[0.95rem]">{publicEnv.appName}</span>
    </span>
  );
}
