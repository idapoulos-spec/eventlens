// Test helpers (never imported by the app): render every demo page inside the demo's layout as the
// build prerenders it, every Suspense boundary resolved, with the Research panel's background parts
// run at once. Each test file mocks what the pages must never touch before using these.

import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { renderToReadableStream } from "react-dom/server";

const ROOT = path.resolve(__dirname, "../..");

/** Every demo page file (app/demo/**\/page.tsx), so a new page is covered without listing it. */
export function demoPageFiles(dir = "app/demo"): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) return demoPageFiles(rel);
    return name === "page.tsx" ? [rel] : [];
  });
}

/** The path a page file is served at. */
export const routeOf = (file: string) => `/${path.dirname(file).replace(/^app\//, "")}`;

export async function renderHtml(element: React.ReactNode): Promise<string> {
  const stream = await renderToReadableStream(element, {
    onError: (err) => {
      throw err;
    },
  });
  await stream.allReady;
  return await new Response(stream).text();
}

/**
 * A demo page in the demo's layout, given whatever a request could carry: Next passes a page its
 * params and searchParams (a demo page reads neither, and the build fails if one does).
 */
export async function renderDemoPage(file: string, searchParams: Record<string, string> = {}): Promise<string> {
  const { default: Layout } = (await import(/* @vite-ignore */ path.join(ROOT, "app/demo/layout.tsx"))) as { default: (props: { children: React.ReactNode; params: Promise<object> }) => React.ReactNode };
  const { default: Page } = (await import(/* @vite-ignore */ path.join(ROOT, file))) as { default: (props: unknown) => React.ReactNode };
  const props = { params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) };
  return renderHtml(<Layout params={props.params}>{await Page(props)}</Layout>);
}

/** Every href and src in a page's markup. */
export const linksIn = (html: string) => [...html.matchAll(/\b(?:href|src|action|formAction)="([^"]*)"/gi)].map((m) => m[1].replace(/&amp;/g, "&"));

/** The page's words, tags dropped. */
export const textOf = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "’")
    .replace(/\s+/g, " ");
