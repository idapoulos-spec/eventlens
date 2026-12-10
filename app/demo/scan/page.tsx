import type { Metadata } from "next";
import { DemoScan } from "@/components/demo/DemoScan";
import { DEMO_SCAN_DATA } from "@/lib/demo/data";
import { DEMO_SCAN } from "@/lib/demo/scenarios";

export const metadata: Metadata = { title: "A scan" };

export default function DemoScanPage() {
  return (
    <>
      <div className="mb-5 sm:mb-6">
        <h1 className="text-xl font-semibold tracking-tight">
          A scan: <span className="font-mono">{DEMO_SCAN.stock}</span> against {DEMO_SCAN_DATA.candidates.length} made-up markets and events
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-ink-secondary">
          A scan runs each candidate’s main test at once and corrects for testing many, so luck alone rarely makes a lead. Only the
          made-up Fed decision was built to move with Made-up Company A; the seven yes/no markets about Demoville weren’t.
        </p>
      </div>
      <DemoScan candidates={DEMO_SCAN_DATA.candidates} />
    </>
  );
}
