import { Bot, Check, KanbanSquare, Siren } from "lucide-react";
import { getTranslations } from "next-intl/server";

/** Brand panel beside the auth forms on large screens. */
export async function AuthHero() {
  const t = await getTranslations("auth.hero");
  const points = [
    { icon: KanbanSquare, text: t("points.board") },
    { icon: Siren, text: t("points.errors") },
    { icon: Bot, text: t("points.agents") },
  ];
  return (
    <section className="relative hidden overflow-hidden rounded-[2rem] bg-brand p-10 text-white shadow-2xl shadow-primary/25 lg:flex lg:flex-col lg:justify-between">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-white/15 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-dots [mask-image:linear-gradient(to_bottom,black,transparent)] opacity-40 [--foreground:white]"
      />
      <div className="relative grid gap-5">
        <p className="w-fit rounded-full bg-white/15 px-3 py-1 text-xs font-medium tracking-wide ring-1 ring-white/25 backdrop-blur">
          {t("eyebrow")}
        </p>
        <h2 className="max-w-md text-4xl leading-[1.08] font-semibold tracking-tight text-balance">
          {t.rich("title", {
            em: (chunks) => (
              <span className="underline decoration-white/50 decoration-wavy decoration-2 underline-offset-[6px]">
                {chunks}
              </span>
            ),
          })}
        </h2>
        <p className="max-w-md text-base text-white/80">{t("subtitle")}</p>
        <ul className="grid gap-2.5 pt-2 text-sm">
          {points.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3">
              <span className="flex size-7 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20">
                <Icon aria-hidden className="size-4" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>

      {/* A small illustrative board, purely decorative. */}
      <div aria-hidden className="relative mt-10 grid grid-cols-3 gap-3">
        {[0, 1, 2].map((column) => (
          <div
            key={column}
            className="grid content-start gap-2 rounded-2xl bg-white/10 p-2.5 ring-1 ring-white/15 backdrop-blur-sm"
          >
            <div className="h-1.5 w-12 rounded-full bg-white/40" />
            {column === 0 ? (
              <div className="grid gap-2 rounded-xl bg-white p-3 text-[0.7rem] text-slate-800 shadow-lg">
                <span className="flex items-center gap-1.5 font-semibold text-rose-600">
                  <Siren className="size-3" />
                  {t("cardKey")}
                </span>
                <span className="leading-snug font-medium">
                  {t("cardTitle")}
                </span>
                <span className="text-slate-500">{t("cardMeta")}</span>
              </div>
            ) : null}
            {Array.from({
              length: column === 1 ? 2 : column === 2 ? 3 : 1,
            }).map((_, i) => (
              <div
                key={i}
                className="grid gap-1.5 rounded-xl bg-white/85 p-2.5 shadow-md"
              >
                <div className="h-1.5 w-4/5 rounded-full bg-slate-300" />
                <div className="flex items-center justify-between">
                  <div className="h-1.5 w-8 rounded-full bg-indigo-300" />
                  {column === 2 ? (
                    <Check className="size-3 text-emerald-600" />
                  ) : (
                    <div className="size-3 rounded-full bg-violet-300" />
                  )}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
