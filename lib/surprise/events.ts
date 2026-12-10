// The surprise study's events (docs/prereg/surprise-study.md): exactly the CPI and jobs events
// already studied under their own rules, fixed by name. Nothing is added later, not even events that
// finish after these lists were written (KXCPI-26NOV, released 2026-12-10, isn't one of them).

import type { LadderKind } from "@/lib/expected/series";

/** The 42 CPI events studied under docs/prereg/kxcpi-rules.md (section 6, "Included: yes"), oldest first. */
export const CPI_EVENTS = [
  "CPI-22MAR", "CPI-22APR", "CPI-22MAY", "CPI-22JUN", "CPI-22JUL", "CPI-22AUG", "CPI-22SEP", "CPI-22OCT",
  "CPI-22NOV", "CPI-22DEC", "CPI-23JAN", "CPI-23MAR", "CPI-23APR", "CPI-23DEC", "CPI-24MAR", "CPI-24APR",
  "CPI-24MAY", "CPI-24JUN", "CPI-24JUL", "CPI-24AUG", "CPI-24SEP", "KXCPI-24NOV", "KXCPI-24DEC", "KXCPI-25JAN",
  "KXCPI-25FEB", "KXCPI-25MAR", "KXCPI-25APR", "KXCPI-25MAY", "KXCPI-25JUN", "KXCPI-25JUL", "KXCPI-25AUG", "KXCPI-25SEP",
  "KXCPI-25DEC", "KXCPI-26JAN", "KXCPI-26FEB", "KXCPI-26MAR", "KXCPI-26APR", "KXCPI-26MAY", "KXCPI-26JUN", "KXCPI-26AUG",
  "KXCPI-26SEP", "KXCPI-26OCT",
] as const;

/**
 * The 37 jobs events studied under docs/prereg/kxpayrolls-rules.md (section 7, with the no-quote rule
 * added on 2026-12-07, which left out PROLLS-23JUN, -23JUL and -23AUG), oldest first.
 */
export const PAYROLLS_EVENTS = [
  "PROLLS-23MAR", "PROLLS-23APR", "PROLLS-23MAY", "PROLLS-23SEP", "PROLLS-23DECB", "PROLLS-24JAN", "PAYROLLS-24FEB", "PAYROLLS-24MAR",
  "PAYROLLS-24APR", "PAYROLLS-24MAY", "PAYROLLS-24JUN", "PAYROLLS-24JUL", "PAYROLLS-24AUG", "PAYROLLS-24SEP", "PAYROLLS-24OCT", "KXPAYROLLS-24NOV",
  "KXPAYROLLS-24DEC", "KXPAYROLLS-25JAN", "KXPAYROLLS-25FEB", "KXPAYROLLS-25MAR", "KXPAYROLLS-25APR", "KXPAYROLLS-25MAY", "KXPAYROLLS-25JUN", "KXPAYROLLS-25JUL",
  "KXPAYROLLS-25AUG", "KXPAYROLLS-25DEC", "KXPAYROLLS-26JAN", "KXPAYROLLS-26FEB", "KXPAYROLLS-26MAR", "KXPAYROLLS-26APR", "KXPAYROLLS-26MAY", "KXPAYROLLS-26JUN",
  "KXPAYROLLS-26JUL", "KXPAYROLLS-26AUG", "KXPAYROLLS-26SEP", "KXPAYROLLS-26OCT", "KXPAYROLLS-26NOV",
] as const;

/** Each series' events, by its ladder. */
export const STUDY_EVENTS: Record<LadderKind, readonly string[]> = { cpi: CPI_EVENTS, payrolls: PAYROLLS_EVENTS };
