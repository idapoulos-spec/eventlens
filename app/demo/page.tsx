import Link from "next/link";
import { DEMO_PAGES } from "@/components/demo/DemoChrome";
import { DEMO_BENCHMARKS, DEMO_EVENT, DEMO_NOW, DEMO_SINGLE_MARKETS, SCENARIOS } from "@/lib/demo/scenarios";
import { formatDateTime } from "@/lib/format";

const CARDS = [
  ...SCENARIOS.map((s) => ({ href: DEMO_PAGES.find((p) => p.href.endsWith(`/${s.slug}`))!.href, title: s.title, tag: s.stock, text: s.summary })),
  {
    href: DEMO_PAGES.find((p) => p.href.endsWith("/scan"))!.href,
    title: "A scan",
    tag: `${DEMO_SINGLE_MARKETS.length + 1} candidates`,
    text: "Made-up Company A against the made-up Fed decision and seven made-up yes/no markets at once, corrected for testing many. It runs in your browser.",
  },
];

const MADE_UP = [
  ["The event", `${DEMO_EVENT}, a made-up Fed rate decision with five outcomes, from a cut of more than 25 bp to a hike of more than 25 bp. Its prices are read as chances and put together into one expected rate change.`],
  ["The stocks", "DEMO-A (Made-up Company A), built to move with the expected rate change, and DEMO-B (Made-up Company B), built not to."],
  ["The benchmarks", `${DEMO_BENCHMARKS.map((b) => `${b.symbol} (${b.name})`).join(" and ")}, for adjusting returns for market-wide moves.`],
  ["The other markets", "Seven yes/no markets about a made-up town, Demoville, linked to nothing."],
] as const;

export default function DemoHome() {
  return (
    <div className="grid gap-6 sm:gap-8">
      <section>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Try EventLens on made-up data</h1>
        <p className="mt-2 max-w-3xl text-sm text-ink-secondary sm:text-base">
          EventLens compares Kalshi prediction markets with stock prices. It reads a market’s prices as chances, or a whole event’s as
          one expected value, and asks whether a stock moved with it beyond what the whole market explains, and whether Kalshi moved
          first.
        </p>
        <p className="mt-2 max-w-3xl text-sm text-ink-secondary sm:text-base">
          Here the analysis is the real one, but every number is made up, fixed at {formatDateTime(DEMO_NOW, { withYear: true })} New
          York time.
        </p>
      </section>

      <ul className="grid gap-4 sm:grid-cols-3">
        {CARDS.map((c) => (
          <li key={c.href}>
            <Link href={c.href} className="flex h-full flex-col rounded-xl border border-border bg-surface p-5 transition hover:border-ink-muted hover:bg-surface-raised">
              <span className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold text-ink">{c.title}</span>
                <span className="font-mono text-xs text-ink-muted">{c.tag}</span>
              </span>
              <span className="mt-2 text-sm text-ink-secondary">{c.text}</span>
              <span className="mt-auto pt-3 text-sm text-series-kalshi">Open →</span>
            </Link>
          </li>
        ))}
      </ul>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="text-sm font-semibold tracking-wide text-ink">What’s made up</h2>
        <dl className="mt-3 grid gap-2 text-sm">
          {MADE_UP.map(([term, text]) => (
            <div key={term}>
              <dt className="inline font-medium text-ink">{term}: </dt>
              <dd className="inline text-ink-secondary">{text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-ink-muted">
          Left out of the demo: searching for markets and stocks, saved studies, frozen links, reports, CSV downloads, and the
          experimental signal’s track record, which comes from a replay on real market data.
        </p>
      </section>
    </div>
  );
}
