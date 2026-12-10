import { describe, expect, it } from "vitest";
import { BOT_LOGIN, FRESH_AGAIN, GitHubError, gitHubIssues, ISSUE_TITLE, syncStaleIssue } from "./issue";

const TOKEN = "test-token-not-real";
const REPO = "owner/eventlens";
const API = "https://api.github.test";

interface FakeIssue {
  number: number;
  title: string;
  user: { login: string };
  state: "open" | "closed";
  body: string;
  assignees: string[];
  pull_request?: object;
  state_reason?: string;
}

/** A GitHub issues API in memory, behind a stubbed fetch that records every request. */
function fakeGitHub(issues: Partial<FakeIssue>[] = [], { failWith }: { failWith?: number } = {}) {
  const store: FakeIssue[] = issues.map((i, n) => ({ number: n + 1, title: ISSUE_TITLE, user: { login: BOT_LOGIN }, state: "open", body: "", assignees: [], ...i }));
  const requests: { method: string; path: string; body?: Record<string, unknown>; auth: string | null }[] = [];
  const comments: { issue: number; body: string }[] = [];

  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    const auth = new Headers(init?.headers).get("authorization");
    const path = url.pathname.replace(`/repos/${REPO}`, "");
    requests.push({ method, path: `${path}${url.search}`, body, auth });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    if (failWith) return json({ message: "secret detail" }, failWith);

    if (method === "GET" && path === "/issues") {
      const per = Number(url.searchParams.get("per_page"));
      const page = Number(url.searchParams.get("page"));
      // Newest first, as GitHub lists them.
      const open = store.filter((i) => i.state === "open").sort((a, b) => b.number - a.number);
      return json(open.slice((page - 1) * per, page * per));
    }
    if (method === "POST" && path === "/issues") {
      const issue: FakeIssue = { number: store.length + 1, title: String(body!.title), user: { login: BOT_LOGIN }, state: "open", body: String(body!.body), assignees: body!.assignees as string[] };
      store.push(issue);
      return json(issue, 201);
    }
    const one = /^\/issues\/(\d+)(\/comments)?$/.exec(path);
    const issue = one && store.find((i) => i.number === Number(one[1]));
    if (!issue) return json({ message: "Not Found" }, 404);
    if (method === "POST" && one![2]) {
      comments.push({ issue: issue.number, body: String(body!.body) });
      return json({ id: comments.length }, 201);
    }
    if (method === "PATCH") {
      Object.assign(issue, body);
      return json(issue);
    }
    return json({ message: "Unexpected" }, 500);
  }) as typeof globalThis.fetch;

  const client = gitHubIssues({ token: TOKEN, repository: REPO, apiUrl: API, fetch });
  const writes = () => requests.filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.path}`);
  return { client, store, requests, comments, writes };
}

const REPORT = "**Collector stale.** Checked …";

describe("syncStaleIssue", () => {
  it("opens the issue, assigned to the owner, when the collector is stale and none is open", async () => {
    const gh = fakeGitHub([{ title: "Something else" }, { state: "closed" }]);
    expect(await syncStaleIssue(gh.client, { status: "stale", report: REPORT, assignee: "owner" })).toEqual({ action: "opened", issue: 3 });
    expect(gh.writes()).toEqual(["POST /issues"]);
    expect(gh.store[2]).toMatchObject({ title: "Collector stale", body: REPORT, assignees: ["owner"], state: "open" });
    expect(gh.requests.every((r) => r.auth === `Bearer ${TOKEN}`)).toBe(true);
  });

  it("only replaces the open issue's body while it stays stale, and while it can't be checked", async () => {
    for (const status of ["stale", "unknown"] as const) {
      const gh = fakeGitHub([{ body: "older report" }]);
      expect(await syncStaleIssue(gh.client, { status, report: REPORT, assignee: "owner" })).toEqual({ action: "updated", issue: 1 });
      expect(gh.writes()).toEqual(["PATCH /issues/1"]);
      expect(gh.store[0]).toMatchObject({ body: REPORT, state: "open" });
      expect(gh.comments).toEqual([]);
    }
  });

  it("comments, then closes the issue as completed, once the collector is fresh again", async () => {
    const gh = fakeGitHub([{ body: "older report" }]);
    const fresh = "**Collector current.** Checked …";
    expect(await syncStaleIssue(gh.client, { status: "fresh", report: fresh, assignee: "owner" })).toEqual({ action: "closed", issue: 1 });
    expect(gh.writes()).toEqual(["POST /issues/1/comments", "PATCH /issues/1"]);
    expect(gh.comments).toEqual([{ issue: 1, body: `${FRESH_AGAIN}\n\n${fresh}` }]);
    expect(gh.store[0]).toMatchObject({ state: "closed", state_reason: "completed", body: "older report" });
  });

  it("does nothing when the collector is fresh and no issue is open", async () => {
    const gh = fakeGitHub([{ state: "closed" }]);
    expect(await syncStaleIssue(gh.client, { status: "fresh", report: REPORT, assignee: "owner" })).toEqual({ action: "none" });
    expect(gh.writes()).toEqual([]);
  });

  it("opens an issue without an assignee when there's no owner to name", async () => {
    const gh = fakeGitHub();
    await syncStaleIssue(gh.client, { status: "unknown", report: REPORT, assignee: null });
    expect(gh.store[0].assignees).toEqual([]);
  });

  it("never touches a pull request, or an issue with that title that someone else opened", async () => {
    const gh = fakeGitHub([{ user: { login: "someone" } }, { pull_request: {} }, { title: "Collector stale (copy)" }]);
    expect(await syncStaleIssue(gh.client, { status: "stale", report: REPORT, assignee: "owner" })).toEqual({ action: "opened", issue: 4 });
    expect(gh.store.slice(0, 3).map((i) => [i.body, i.state])).toEqual([["", "open"], ["", "open"], ["", "open"]]);

    const fresh = fakeGitHub([{ user: { login: "someone" } }]);
    expect(await syncStaleIssue(fresh.client, { status: "fresh", report: REPORT, assignee: "owner" })).toEqual({ action: "none" });
    expect(fresh.writes()).toEqual([]);
  });

  it("keeps the oldest of two open issues, and finds one past the first page", async () => {
    expect(await fakeGitHub([{}, {}]).client.findOpen()).toBe(1);

    const many = fakeGitHub([{}, ...Array.from({ length: 150 }, () => ({ title: "Unrelated" }))]);
    expect(await many.client.findOpen()).toBe(1);
    expect(many.requests.map((r) => r.path)).toEqual(["/issues?state=open&per_page=100&page=1", "/issues?state=open&per_page=100&page=2"]);
  });
});

describe("GitHub errors", () => {
  it("name the request and status only, never the token or the response", async () => {
    const gh = fakeGitHub([], { failWith: 403 });
    const err = await syncStaleIssue(gh.client, { status: "stale", report: REPORT, assignee: "owner" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect((err as GitHubError).message).toBe("GitHub API GET /issues answered 403");
    expect((err as GitHubError).message).not.toContain(TOKEN);
    expect((err as GitHubError).message).not.toContain("secret detail");
  });
});
