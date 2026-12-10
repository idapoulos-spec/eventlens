import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubAccessEnv } from "@/lib/auth/test-helpers";
import { DEMO_PATH } from "@/lib/demo/paths";
import LoginPage from "./page";

vi.mock("server-only", () => ({}));
// A visitor who isn't signed in; isSignedIn() reads cookies, which need Next's request scope.
vi.mock("@/lib/auth/server", () => ({ isSignedIn: vi.fn(async () => false) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
});

const render = async () => renderToStaticMarkup(await LoginPage({ searchParams: Promise.resolve({}) } as PageProps<"/login">));

describe("the sign-in page", () => {
  it("offers the demo with made-up data to anyone without the password", async () => {
    stubAccessEnv();
    const html = await render();
    expect(html).toContain(`href="${DEMO_PATH}"`);
    expect(html).toContain("Try the demo with made-up data");
    // The form itself is still there.
    expect(html).toContain('name="password"');
  });

  it("offers it even when sign-in isn't set up", async () => {
    vi.stubEnv("ACCESS_PASSWORD", "");
    vi.stubEnv("AUTH_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = await render();
    expect(html).toContain("Sign-in isn&#x27;t set up");
    expect(html).toContain(`href="${DEMO_PATH}"`);
  });
});
