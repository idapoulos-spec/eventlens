import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LogoMark } from "./LogoMark";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));

/** The attributes of the first <tag …> in some SVG markup. */
function attrs(svg: string, tag: string): Record<string, string> {
  const element = svg.match(new RegExp(`<${tag}\\b([^>]*)>`))?.[1];
  if (element === undefined) throw new Error(`No <${tag}> in ${svg}`);
  return Object.fromEntries([...element.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
}

/** A color token's value in app/globals.css, e.g. token("page") → "#0d0d0d". */
function token(name: string): string {
  const value = read("../../app/globals.css").toString().match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
  if (!value) throw new Error(`No --${name} in app/globals.css`);
  return value.trim();
}

describe("LogoMark", () => {
  it("is an image named EventLens, 32 px square unless given a size", () => {
    const svg = attrs(renderToStaticMarkup(<LogoMark />), "svg");
    expect(svg).toMatchObject({ role: "img", "aria-label": "EventLens", width: "32", height: "32", viewBox: "0 0 64 64" });
    expect(svg).not.toHaveProperty("aria-hidden");
    expect(attrs(renderToStaticMarkup(<LogoMark size={20} />), "svg")).toMatchObject({ width: "20", height: "20" });
  });

  it("is hidden from screen readers when it's decorative, beside the visible EventLens text", () => {
    const svg = attrs(renderToStaticMarkup(<LogoMark decorative />), "svg");
    expect(svg["aria-hidden"]).toBe("true");
    expect(svg).not.toHaveProperty("role");
    expect(svg).not.toHaveProperty("aria-label");
  });

  it("draws the focus frame in the theme's color tokens, with no hard-coded colors", () => {
    const html = renderToStaticMarkup(<LogoMark />);
    expect(attrs(html, "rect")).toEqual({ x: "2", y: "2", width: "60", height: "60", rx: "14", fill: "var(--series-correlation)" });
    expect(attrs(html, "path")).toMatchObject({ stroke: "var(--page)", "stroke-width": "4.5", fill: "none" });
    expect(attrs(html, "circle")).toEqual({ cx: "32", cy: "32", r: "6", fill: "var(--page)" });
    expect(html).not.toContain("#");
  });
});

describe("the app icons", () => {
  it("app/icon.svg is the same mark with heavier strokes, in the tokens' current colors", () => {
    const mark = renderToStaticMarkup(<LogoMark />);
    const icon = read("../../app/icon.svg").toString();

    expect(attrs(icon, "svg").viewBox).toBe("0 0 64 64");
    expect(attrs(icon, "rect")).toEqual({ ...attrs(mark, "rect"), fill: token("series-correlation") });
    expect(attrs(icon, "path")).toEqual({ ...attrs(mark, "path"), stroke: token("page"), "stroke-width": "7" });
    expect(attrs(icon, "circle")).toEqual({ ...attrs(mark, "circle"), r: "7.5", fill: token("page") });
  });

  it("ship at the sizes browsers and iOS ask for", () => {
    // favicon.ico: a 16 px and a 32 px PNG frame.
    const ico = read("../../app/favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    const frames = [0, 1].map((i) => {
      const entry = 6 + 16 * i;
      const at = ico.readUInt32LE(entry + 12);
      return { size: ico.readUInt8(entry), png: ico.subarray(at, at + 8).toString("latin1") === "\x89PNG\r\n\x1a\n" };
    });
    expect(frames).toEqual([
      { size: 16, png: true },
      { size: 32, png: true },
    ]);

    // apple-icon.png: 180 × 180 with no alpha channel (color type 2), since iOS shows transparency as black.
    const png = read("../../app/apple-icon.png");
    expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20), colorType: png.readUInt8(25) }).toEqual({ width: 180, height: 180, colorType: 2 });
  });
});
