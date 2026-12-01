interface LogoMarkProps {
  /** Width and height in CSS pixels. 32 matches the headings' line height and puts the tile's edges on whole pixels. */
  size?: number;
  /** Hides the mark from screen readers where the visible "EventLens" text already names it. */
  decorative?: boolean;
}

/**
 * The EventLens mark: a focus frame (four corner brackets around a center dot) on a teal tile.
 * app/icon.svg is the tab-icon version, with heavier strokes so it stays readable at 16 px.
 */
export function LogoMark({ size = 32, decorative = false }: LogoMarkProps) {
  return (
    <svg
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": "EventLens" })}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className="block shrink-0"
    >
      <rect x="2" y="2" width="60" height="60" rx="14" fill="var(--series-correlation)" />
      <path
        d="M16 26 V16 H26 M38 16 H48 V26 M48 38 V48 H38 M26 48 H16 V38"
        fill="none"
        stroke="var(--page)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="6" fill="var(--page)" />
    </svg>
  );
}
