// What every demo page has around it (app/demo/layout.tsx): the banner, a header whose links stay in
// the demo, and a footer that says everything is made up.

import Link from "next/link";
import { LogoMark } from "../brand/LogoMark";
import { Disclaimer } from "../Disclaimer";
import { DEMO_PATH } from "@/lib/demo/paths";
import { DEMO_NOW } from "@/lib/demo/scenarios";
import { formatDateTime } from "@/lib/format";

export const DEMO_BANNER = "Demo with made-up data. Not real markets, not advice.";

/** The demo's pages, in the header's order. */
export const DEMO_PAGES = [
  { href: DEMO_PATH, label: "Overview" },
  { href: `${DEMO_PATH}/strong-link`, label: "A strong link" },
  { href: `${DEMO_PATH}/no-link`, label: "No link" },
  { href: `${DEMO_PATH}/scan`, label: "A scan" },
] as const;

export function DemoBanner() {
  return (
    <div role="note" className="sticky top-0 z-20 border-b border-warn/50 bg-surface-raised px-4 py-2 text-center text-sm font-semibold text-ink">
      {DEMO_BANNER}
    </div>
  );
}

export function DemoHeader() {
  return (
    <header className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <Link href={DEMO_PATH} className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-ink">
        <LogoMark decorative />
        EventLens
        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold tracking-normal text-ink-secondary">Demo</span>
      </Link>
      <nav aria-label="Demo pages" className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {DEMO_PAGES.slice(1).map((p) => (
          <Link key={p.href} href={p.href} className="text-sm text-ink-secondary hover:text-ink">
            {p.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function DemoFooter() {
  return (
    <footer className="mt-10 grid gap-1.5 border-t border-border pt-4">
      <p className="text-xs text-ink-muted">
        Every price, chance, and ticker here is made up, fixed at {formatDateTime(DEMO_NOW, { withYear: true })} New York time. No real
        market, company, or fund is shown, and nothing here is about one.
      </p>
      <Disclaimer />
    </footer>
  );
}

/** In place of the real page's sources note. */
export function DemoSourcesNote() {
  return (
    <p className="text-xs text-ink-muted">
      Sources: made-up data, fixed at {formatDateTime(DEMO_NOW, { withYear: true })}. All times are New York time.
    </p>
  );
}
