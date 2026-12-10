import type { Metadata } from "next";
import { DemoScenario } from "@/components/demo/DemoScenario";

export const metadata: Metadata = { title: "No link" };

export default function NoLinkPage() {
  return <DemoScenario slug="no-link" />;
}
