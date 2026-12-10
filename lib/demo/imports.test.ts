// The demo has no way to reach the network's loaders or the database at all: following every value
// import from its runtime files (app/demo, components/demo, lib/demo, tests and test helpers left
// out) never arrives at a module that fetches upstream, opens a database connection, or reads the
// sign-in session. Type-only imports are erased when the app is built, so they're skipped.
//
// The shared client pieces the demo uses (useBenchmark, the scan runner, the stock search) still
// contain the real app's fetch to its own API routes; isolation.test.tsx and demo-mode.test.tsx show
// the demo never calls it.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const DEMO_DIRS = ["app/demo", "components/demo", "lib/demo"];

/** Repo modules (no extension) that make requests, read secrets, or open a connection, and the loaders over them. */
const FORBIDDEN_MODULES = [
  "lib/fetch-cache",
  "lib/store/db",
  "lib/store/sql",
  "lib/store/migrate",
  "lib/store/runs",
  "lib/store/watchlist",
  "lib/store/test-db",
  "lib/kalshi/client",
  "lib/kalshi/historical",
  "lib/kalshi/search",
  "lib/kalshi/index",
  "lib/market-data/twelve-data",
  "lib/market-data/benchmark",
  "lib/market-data/symbol-search",
  "lib/market-data/index",
  "lib/history/analysis",
  "lib/history/store",
  "lib/history/kalshi",
  "lib/history/stocks",
  "lib/history/market",
  "lib/expected/load",
  "lib/expected/store",
  "lib/expected/examples",
  "lib/scan/load",
  "lib/scan/prices",
  "lib/scan/candidates",
  "lib/scan/store",
  "lib/analysis-rate-limit",
  "lib/history/test-world",
  "lib/demo/test-upstream",
  "components/KalshiDataUpdated",
];
// The collector's health check and the app's "Kalshi data last updated" line read the store.
const FORBIDDEN_DIRS = ["lib/auth/", "lib/collector-health/"];
const FORBIDDEN_PACKAGES = ["@neondatabase/serverless", "@electric-sql/pglite", "next/headers", "vitest", "node:fs", "fs"];

const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx", ".json", ""];

function files(dir: string): string[] {
  const abs = path.join(ROOT, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).flatMap((name) => {
    const rel = path.join(dir, name);
    return statSync(path.join(ROOT, rel)).isDirectory() ? files(rel) : [rel];
  });
}

/** The demo's runtime files: every source file in its folders except tests and test helpers. */
const ENTRIES = DEMO_DIRS.flatMap(files).filter((f) => /\.tsx?$/.test(f) && !/test/.test(path.basename(f)));

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? path.join(path.dirname(from), spec) : null;
  if (base === null) return null;
  for (const ext of EXTENSIONS) {
    const candidate = path.normalize(base + ext);
    if (existsSync(path.join(ROOT, candidate)) && statSync(path.join(ROOT, candidate)).isFile()) return candidate;
  }
  throw new Error(`Can't resolve ${spec} from ${from}`);
}

/** The modules a file imports as values: import and export declarations that aren't type-only, and import() calls. */
export function valueImports(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const specs: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const typeOnly =
        clause !== undefined &&
        (clause.isTypeOnly ||
          (!clause.name && clause.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!typeOnly) specs.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      specs.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) {
      specs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return specs;
}

/** Every repo module and package reached from `entries`, with the first path to each. */
export function walk(entries: string[], read: (file: string) => string = (f) => readFileSync(path.join(ROOT, f), "utf8")) {
  const via = new Map<string, string[]>();
  const packages = new Map<string, string[]>();
  const queue: [file: string, trail: string[]][] = entries.map((e) => [e, [e]]);
  for (const e of entries) via.set(e, [e]);
  while (queue.length > 0) {
    const [file, trail] = queue.shift()!;
    if (file.endsWith(".json")) continue;
    for (const spec of valueImports(file, read(file))) {
      const target = resolve(file, spec);
      if (target === null) {
        if (!packages.has(spec)) packages.set(spec, [...trail, spec]);
        continue;
      }
      if (via.has(target)) continue;
      via.set(target, [...trail, target]);
      queue.push([target, [...trail, target]]);
    }
  }
  return { modules: via, packages };
}

/** What `walk` reached that the demo must never reach, each with how it got there. */
export function violations({ modules, packages }: ReturnType<typeof walk>): string[] {
  const bad: string[] = [];
  for (const [file, trail] of modules) {
    const bare = file.replace(/\.(tsx?|json)$/, "").replace(/\/index$/, "/index");
    if (FORBIDDEN_MODULES.includes(bare) || FORBIDDEN_DIRS.some((d) => file.startsWith(d))) bad.push(trail.join(" → "));
  }
  for (const [spec, trail] of packages) if (FORBIDDEN_PACKAGES.includes(spec)) bad.push(trail.join(" → "));
  return bad;
}

describe("the demo's imports", () => {
  const reached = walk(ENTRIES);

  it("start from every demo page and component, and reach the shared sections they show", () => {
    expect(ENTRIES).toEqual(expect.arrayContaining(["app/demo/layout.tsx", "app/demo/page.tsx", "app/demo/strong-link/page.tsx", "app/demo/no-link/page.tsx", "app/demo/scan/page.tsx", "components/demo/DemoProvider.tsx", "lib/demo/data.ts"]));
    expect(ENTRIES.some((f) => f.includes("test"))).toBe(false);
    for (const shared of ["components/event/EventSections.tsx", "components/research/ResearchPanel.tsx", "components/research/useBenchmark.ts", "components/scan/scanRunner.ts", "components/scan/ScanPage.tsx", "lib/demo/data/scan.json"]) {
      expect(reached.modules.has(shared), shared).toBe(true);
    }
  });

  it("never reach a module that fetches upstream, reads the session, or opens a database connection", () => {
    expect(violations(reached)).toEqual([]);
  });

  it("are caught when one does (a planted import)", () => {
    const planted = "components/demo/__planted__.tsx";
    const read = (f: string) =>
      f === planted ? `import type { Sql } from "@/lib/store/sql";\nimport { EventView } from "../event/EventSections";\nimport { getAppSql } from "@/lib/store/db";\n` : readFileSync(path.join(ROOT, f), "utf8");
    const found = violations(walk([planted], read));
    expect(found).toEqual(expect.arrayContaining([`${planted} → lib/store/db.ts`, `${planted} → lib/store/db.ts → @neondatabase/serverless`]));
    // A type-only import alone isn't one.
    const typeOnly = (f: string) => (f === planted ? `import type { Sql } from "@/lib/store/sql";\nimport { type Sql as S } from "@/lib/store/sql";\n` : readFileSync(path.join(ROOT, f), "utf8"));
    expect(violations(walk([planted], typeOnly))).toEqual([]);
    // The footer's "Kalshi data last updated" line, and the store reads behind it.
    const footer = (f: string) => (f === planted ? `import { KalshiDataUpdated } from "@/components/KalshiDataUpdated";\n` : readFileSync(path.join(ROOT, f), "utf8"));
    expect(violations(walk([planted], footer))).toEqual(
      expect.arrayContaining([
        `${planted} → components/KalshiDataUpdated.tsx`,
        `${planted} → components/KalshiDataUpdated.tsx → lib/collector-health/updated.ts`,
      ]),
    );
    // Nor through a dynamic import() or a re-export.
    const dynamic = (f: string) => (f === planted ? `export { x } from "@/lib/fetch-cache";\nconst y = () => import("@/lib/expected/load");\n` : readFileSync(path.join(ROOT, f), "utf8"));
    expect(violations(walk([planted], dynamic)).map((t) => t.split(" → ")[1])).toEqual(expect.arrayContaining(["lib/fetch-cache.ts", "lib/expected/load.ts"]));
  });

  it("make no request and read no secret in the demo's own code", () => {
    for (const f of ENTRIES) {
      const source = readFileSync(path.join(ROOT, f), "utf8");
      expect(source, f).not.toMatch(/\bfetch\s*\(|process\.env|XMLHttpRequest|WebSocket|EventSource|sendBeacon/);
    }
  });
});
