// Keeps one GitHub issue titled "Collector stale" in step with the health check: opened (assigned to
// the repo's owner, so GitHub notifies them) when the collector is stale or can't be checked, its body
// replaced with the latest report while that lasts, and closed with a comment once data is fresh
// again. Only an open issue with exactly that title that the workflow itself opened counts, so an
// issue anyone else opens in the public repo is never edited or closed. Errors name the request and
// its HTTP status only, never the token.

export const ISSUE_TITLE = "Collector stale";
/** Who opens issues with the workflow's GITHUB_TOKEN. */
export const BOT_LOGIN = "github-actions[bot]";

const PER_PAGE = 100;
const MAX_PAGES = 10;

export class GitHubError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly status: number,
  ) {
    super(`GitHub API ${method} ${path} answered ${status}`);
    this.name = "GitHubError";
  }
}

export interface GitHubOptions {
  token: string;
  /** "owner/repo". */
  repository: string;
  apiUrl?: string;
  fetch?: typeof fetch;
}

interface IssueRow {
  number: number;
  title: string;
  user: { login: string } | null;
  /** Set when the row is a pull request: the issues API lists both. */
  pull_request?: unknown;
}

/** The few issue requests the sync needs. */
export interface IssueClient {
  /** The oldest open issue the workflow opened with the title, or null. */
  findOpen(): Promise<number | null>;
  create(body: string, assignees: string[]): Promise<number>;
  setBody(issue: number, body: string): Promise<void>;
  comment(issue: number, body: string): Promise<void>;
  close(issue: number): Promise<void>;
}

export function gitHubIssues({ token, repository, apiUrl = "https://api.github.com", fetch: get = fetch }: GitHubOptions): IssueClient {
  async function call<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await get(`${apiUrl}/repos/${repository}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new GitHubError(method, path.split("?")[0], response.status);
    return (await response.json()) as T;
  }

  return {
    async findOpen() {
      const found: number[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const rows = await call<IssueRow[]>("GET", `/issues?state=open&per_page=${PER_PAGE}&page=${page}`);
        for (const r of rows) if (!r.pull_request && r.title === ISSUE_TITLE && r.user?.login === BOT_LOGIN) found.push(r.number);
        if (rows.length < PER_PAGE) break;
      }
      return found.length ? Math.min(...found) : null;
    },
    async create(body, assignees) {
      const issue = await call<{ number: number }>("POST", "/issues", { title: ISSUE_TITLE, body, assignees });
      return issue.number;
    },
    async setBody(issue, body) {
      await call("PATCH", `/issues/${issue}`, { body });
    },
    async comment(issue, body) {
      await call("POST", `/issues/${issue}/comments`, { body });
    },
    async close(issue) {
      await call("PATCH", `/issues/${issue}`, { state: "closed", state_reason: "completed" });
    },
  };
}

export type SyncResult = { action: "none" } | { action: "opened" | "updated" | "closed"; issue: number };

export const FRESH_AGAIN = "Fresh again, so this issue is closed.";

/**
 * - stale or unknown, no open issue: opens one with `report`, assigned to `assignee`.
 * - stale or unknown, an open issue: replaces its body with `report` (no notification).
 * - fresh, an open issue: comments `report` and closes it as completed.
 * - fresh, none: nothing.
 * A check that couldn't run never closes the issue.
 */
export async function syncStaleIssue(
  client: IssueClient,
  { status, report, assignee }: { status: "fresh" | "stale" | "unknown"; report: string; assignee: string | null },
): Promise<SyncResult> {
  const open = await client.findOpen();
  if (status === "fresh") {
    if (open === null) return { action: "none" };
    await client.comment(open, `${FRESH_AGAIN}\n\n${report}`);
    await client.close(open);
    return { action: "closed", issue: open };
  }
  if (open === null) return { action: "opened", issue: await client.create(report, assignee ? [assignee] : []) };
  await client.setBody(open, report);
  return { action: "updated", issue: open };
}
