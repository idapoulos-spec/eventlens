import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signedInCookie, stubAccessEnv } from "@/lib/auth/test-helpers";
import { config, proxy } from "./proxy";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function request(path: string, init: { method?: string; cookie?: string } = {}) {
  return new NextRequest(new URL(path, "https://eventlens.example"), {
    method: init.method,
    headers: init.cookie ? { cookie: init.cookie } : {},
  });
}

/** NextResponse.next() marks the response with this header; a redirect or a 401 doesn't. */
const passedThrough = (res: Response) => res.headers.get("x-middleware-next") === "1";
const redirectedTo = (res: Response) => res.headers.get("location");

describe("proxy matcher", () => {
  it.each(["/", "/?stock=NVDA", "/login", "/api/search/stocks", "/api/benchmark", "/some/new/page", "/_next/image", "/scan/icon.svg", "/icon.svg.map"])(
    "runs on %s",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
    },
  );

  // Next.js links the icons with a content hash in the query, e.g. /icon.svg?<hash>.
  it.each(["/_next/static/chunks/main.js", "/_next/static/media/font.woff2", "/favicon.ico", "/icon.svg", "/icon.svg?a1b2c3d4", "/apple-icon.png"])(
    "skips the build asset or app icon %s",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
    },
  );
});

describe("proxy without a session", () => {
  it("sends a page visit to sign in, and back to the same page afterwards", async () => {
    stubAccessEnv();
    expect(redirectedTo(await proxy(request("/")))).toBe("https://eventlens.example/login");
    const res = await proxy(request("/?stock=NVDA&kalshi=KXFED-26OCT-H25"));
    expect(res.status).toBe(307);
    const login = new URL(redirectedTo(res)!);
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("next")).toBe("/?stock=NVDA&kalshi=KXFED-26OCT-H25");
  });

  it("answers API routes with a 401 in the error envelope", async () => {
    stubAccessEnv();
    for (const path of ["/api/search/stocks?q=nvda", "/api/search/kalshi?q=fed", "/api/benchmark?symbol=SPY", "/api"]) {
      const res = await proxy(request(path));
      expect(res.status).toBe(401);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    }
  });

  it("turns away other methods with a 401", async () => {
    stubAccessEnv();
    const res = await proxy(request("/", { method: "POST" }));
    expect(res.status).toBe(401);
    expect(passedThrough(res)).toBe(false);
  });

  it("lets the sign-in page and its action through", async () => {
    stubAccessEnv();
    expect(passedThrough(await proxy(request("/login?next=%2F")))).toBe(true);
    expect(passedThrough(await proxy(request("/login", { method: "POST" })))).toBe(true);
  });

  it("treats a forged or expired cookie as no session", async () => {
    const cookie = await signedInCookie();
    const forged = cookie.replace(/\.[^.]+$/, `.${"A".repeat(43)}`);
    expect((await proxy(request("/", { cookie: forged }))).status).toBe(307);
    expect((await proxy(request("/api/benchmark", { cookie: forged }))).status).toBe(401);
  });
});

describe("proxy with a session", () => {
  it("lets pages and API routes through", async () => {
    const cookie = await signedInCookie();
    for (const path of ["/", "/?stock=NVDA&kalshi=KXFED-26OCT-H25", "/api/search/stocks?q=nvda"]) {
      expect(passedThrough(await proxy(request(path, { cookie })))).toBe(true);
    }
  });

  it("rejects the cookie once the password changes", async () => {
    const cookie = await signedInCookie();
    vi.stubEnv("ACCESS_PASSWORD", "a brand-new passphrase");
    expect((await proxy(request("/", { cookie }))).status).toBe(307);
  });
});

/** A request with any headers, e.g. a cookie, Referer, or x-demo. */
function requestWith(path: string, headers: Record<string, string>, method = "GET") {
  return new NextRequest(new URL(path, "https://eventlens.example"), { method, headers });
}

describe("the public demo", () => {
  it("runs the proxy on the demo's paths too, so the exemption below is the only way in", () => {
    for (const url of ["/demo", "/demo/strong-link", "/demo/scan"]) expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it.each(["/demo", "/demo/", "/demo/strong-link", "/demo/no-link", "/demo/scan?x=1", "/demo/no-link?stock=NVDA&kalshi=KXFED-26OCT-H25", "/demo/scan?_rsc=abc12"])(
    "lets %s through without a session",
    async (path) => {
      stubAccessEnv();
      expect(passedThrough(await proxy(request(path)))).toBe(true);
      expect(passedThrough(await proxy(request(path, { method: "HEAD" })))).toBe(true);
    },
  );

  it("lets only reads through: any other method on a demo path still needs a session", async () => {
    stubAccessEnv();
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const res = await proxy(request("/demo", { method }));
      expect(res.status).toBe(401);
      expect(passedThrough(res)).toBe(false);
    }
  });

  it.each([
    "/demox",
    "/demo-a",
    "/demo.txt",
    "/Demo",
    "/DEMO/scan",
    "/%64emo",
    "/x/demo",
    "/scan?demo=1",
    "/?next=/demo",
    "/demo/..%2fscan",
    "/demo/%2e%2e%2fscan",
    "/demo/.%2e/scan",
    "/demo/..%5cscan",
    "/demo/.hidden",
    "/demo//scan",
  ])("keeps %s behind the gate", async (path) => {
    stubAccessEnv();
    const res = await proxy(request(path));
    expect(passedThrough(res)).toBe(false);
    expect(res.status).toBe(307);
    expect(new URL(redirectedTo(res)!).pathname).toBe("/login");
  });

  it.each(["/api/demo", "/api/demo/benchmark", "/demo/../api/benchmark?symbol=SPY", "/demo/%2e%2e/api/benchmark", "/api/benchmark?symbol=SPY&demo=1"])(
    "answers the API path %s with a 401",
    async (path) => {
      stubAccessEnv();
      expect((await proxy(request(path))).status).toBe(401);
    },
  );

  // The user's rule (2026-12-10): no query, cookie, or header turns demo mode on, so none opens the gated app either.
  it("doesn't open the gated app for a demo query, cookie, or header", async () => {
    stubAccessEnv();
    const tries: Record<string, string>[] = [
      { cookie: "demo=1" },
      { cookie: "eventlens_demo=1; demo=true" },
      { "x-demo": "1" },
      { referer: "https://eventlens.example/demo/strong-link" },
      { "x-forwarded-uri": "/demo", "x-original-url": "/demo", "x-rewrite-url": "/demo" },
      { "next-url": "/demo", "next-router-state-tree": "%5B%22%22%2C%7B%22children%22%3A%5B%22demo%22%5D%7D%5D" },
    ];
    for (const headers of tries) {
      for (const page of ["/", "/?demo=1", "/scan?demo=1", "/studies", "/?stock=NVDA&kalshi=KXFED-26OCT-H25&demo=1"]) {
        const res = await proxy(requestWith(page, headers));
        expect(res.status, `${page} ${JSON.stringify(headers)}`).toBe(307);
        expect(new URL(redirectedTo(res)!).pathname).toBe("/login");
      }
      for (const api of ["/api/benchmark?symbol=SPY", "/api/scan/prices?stock=NVDA&demo=1", "/api/search/stocks?q=demo"]) {
        expect((await proxy(requestWith(api, headers))).status, `${api} ${JSON.stringify(headers)}`).toBe(401);
      }
    }
  });
});

describe("proxy configuration", () => {
  it("lets everything through under next dev without a password", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ACCESS_PASSWORD", "");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(passedThrough(await proxy(request("/")))).toBe(true);
    expect(passedThrough(await proxy(request("/api/benchmark?symbol=SPY")))).toBe(true);
  });

  it("locks everything when production is missing a setting, even with an old cookie", async () => {
    const cookie = await signedInCookie();
    vi.stubEnv("AUTH_SECRET", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await proxy(request("/", { cookie }))).status).toBe(307);
    expect((await proxy(request("/api/benchmark", { cookie }))).status).toBe(401);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("AUTH_SECRET isn't set"));
  });
});
