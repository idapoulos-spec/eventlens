import type { Metadata } from "next";
import { DemoBanner, DemoFooter, DemoHeader } from "@/components/demo/DemoChrome";
import { DemoProvider } from "@/components/demo/DemoProvider";

// The public demo: made-up data only, open without signing in (proxy.ts lets GET and HEAD through
// for /demo paths). Every page is prerendered once at build time from lib/demo/data, and must stay
// that way: "error" fails the build if a demo page ever reads a cookie, a header, or the query, or
// loads uncached data. There are no route handlers here, so the demo has no server endpoint.
export const dynamic = "error";

export const metadata: Metadata = {
  title: { default: "EventLens demo", template: "%s · EventLens demo" },
  description: "Try EventLens on made-up data. Not real markets, not advice.",
  robots: { index: false, follow: false },
};

// The only place demo mode is turned on: DemoProvider, around the demo's pages and nothing else.
export default function DemoLayout({ children }: LayoutProps<"/demo">) {
  return (
    <DemoProvider>
      <DemoBanner />
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:py-10">
        <DemoHeader />
        <main>{children}</main>
        <DemoFooter />
      </div>
    </DemoProvider>
  );
}
