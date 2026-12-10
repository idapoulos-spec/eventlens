// Where the public demo lives. Pure, so the proxy, the sign-in page, and the demo share it.

/** The demo's root: every demo page is this path or under it (app/demo). */
export const DEMO_PATH = "/demo";

/**
 * /demo, or a path under it made of plain segments: letters, digits, "-", "_", and "." (not first),
 * so no "." or ".." segment, encoded character ("%2f"), or backslash can lead anywhere else.
 */
const DEMO_PAGE = /^\/demo(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*\/?$/;

/**
 * A demo page's path. Only the path decides, never a query, cookie, or header, and it's
 * case-sensitive as routes are, so /Demo, /demo-x, and /api/demo aren't the demo.
 */
export const isDemoPath = (pathname: string) => DEMO_PAGE.test(pathname);
