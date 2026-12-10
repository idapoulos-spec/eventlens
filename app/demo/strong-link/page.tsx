import type { Metadata } from "next";
import { DemoScenario } from "@/components/demo/DemoScenario";

export const metadata: Metadata = { title: "A strong link" };

export default function StrongLinkPage() {
  return <DemoScenario slug="strong-link" />;
}
