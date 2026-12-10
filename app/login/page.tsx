import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { LogoMark } from "@/components/brand/LogoMark";
import { Notice } from "@/components/ui";
import { isSignedIn } from "@/lib/auth/server";
import { currentAccessConfig, safeNextPath } from "@/lib/auth/session";
import { DEMO_PATH } from "@/lib/demo/paths";

export const metadata: Metadata = {
  title: "Sign in · EventLens",
  robots: { index: false, follow: false },
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next: raw } = await searchParams;
  const next = safeNextPath(Array.isArray(raw) ? raw[0] : raw);
  // Also true while the gate is off.
  if (await isSignedIn()) redirect(next);
  const config = currentAccessConfig();

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-10">
      <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          <LogoMark decorative />
          EventLens
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          EventLens compares Kalshi prediction-market chances with stock-market data, to see whether they move together.
        </p>
        <p className="mt-2 text-sm text-ink-secondary">It’s private: enter the access password to continue.</p>
        {config.mode === "misconfigured" ? (
          <div className="mt-5">
            <Notice
              title="Sign-in isn't set up"
              message="This server is missing its access settings, so nobody can sign in yet. The server log says what to fix."
            />
          </div>
        ) : (
          <LoginForm next={next} />
        )}
      </div>
      <p className="mt-4 text-center text-sm text-ink-secondary">
        No password?{" "}
        <Link href={DEMO_PATH} className="text-ink underline decoration-border underline-offset-4 hover:decoration-ink">
          Try the demo with made-up data
        </Link>
      </p>
    </main>
  );
}
