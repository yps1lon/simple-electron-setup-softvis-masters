import { interpolateRgb } from "d3";
import type { FolderMetrics, FolderPath, Level } from "../../shared/types";
import type { ColourBy } from "./state";

/**
 * How the metrics become colour.
 *
 * Single-metric mode: red means worse, neutral surface means fine.
 * - offence (I): sum of steepness of the folder's uphill links at or above
 *   the slider, divided by the largest sum on the level (worst folder = 1)
 * - cohesion (H): 0 at H >= 1.5, rising to 1 as H falls to 0
 * - semantic:  1 - score; null score has no colour (drawn hatched)
 *
 * Bivariate mode (2 metrics, Observable / Joshua Stevens 3x3 choropleth adapted
 * for a dark canvas, kept on cool blue/purple so crimson/green arrows stay distinct):
 * - Metric 1 worse -> Cerulean Blue (#2b82c9)
 * - Metric 2 worse -> Vivid Purple (#7e3af2)
 * - Both equally high -> Bright Ice-Lavender (#e2d4ff)
 * - Both clean -> Neutral surface (#1d2024)
 *
 * Amber is kept for cycles (ADP). Crimson = outgoing imports (leaving a folder),
 * green = incoming imports (entering a folder), blue = "changed in this PR".
 * Values must match tokens.css.
 */

export const COLOUR = {
  surface: "#1a1d22",
  red: "#9e2f36",
  amber: "#f5a524",
  blue: "#38bdf8",
  crimson: "#ff5277",
  green: "#4ade80",
  text: "#e6e8eb",
  muted: "#8b9099",
} as const;

export const COLOUR_LABEL: Record<ColourBy, string> = {
  offence: "Offence (I)",
  cohesion: "Cohesion (H)",
  semantic: "Semantic",
};

/**
 * 3x3 dark-mode bivariate choropleth palette indexed as `BIVARIATE_GRID[bin2][bin1]`:
 * Kept low-to-mid luminance so white folder labels and bright Crimson/Green arrows
 * stay razor-sharp on top (figure-ground separation, Munzner Ch. 10).
 * - col (bin1 = 0..2): Metric 1 badness (low -> steel blue)
 * - row (bin2 = 0..2): Metric 2 badness (low -> deep plum)
 * - diagonal (1,1) dusty slate-violet, (2,2) bright soft lavender = both equally offending
 */
export const BIVARIATE_GRID: readonly [
  readonly [string, string, string],
  readonly [string, string, string],
  readonly [string, string, string],
] = [
  ["#1a1d22", "#1c3554", "#245b8f"],
  ["#31234a", "#3e3a63", "#475f96"],
  ["#5b2f82", "#6c4b9e", "#8270bd"],
];

const ramp = interpolateRgb(COLOUR.surface, COLOUR.red);

/** Single-metric badness 0..1 to a fill. */
export function fillFor(badnessValue: number | null): string {
  if (badnessValue === null) return "url(#hatch)";
  return ramp(Math.max(0, Math.min(1, badnessValue)));
}

/** Fixed 3-tier bin (0 = low, 1 = medium, 2 = high) so colours stay stable across PR commits. */
export function bin3(badnessValue: number): 0 | 1 | 2 {
  const clamped = Math.max(0, Math.min(1, badnessValue));
  if (clamped < 1 / 3) return 0;
  if (clamped < 2 / 3) return 1;
  return 2;
}

/** Bivariate 3x3 choropleth fill for two badness values in 0..1 (hatched if either is null). */
export function fillForBivariate(b1: number | null, b2: number | null): string {
  if (b1 === null || b2 === null) return "url(#hatch)";
  return BIVARIATE_GRID[bin3(b2)][bin3(b1)];
}

/** H below this counts as weakly wired (secondary sources quote 1.5 to 4.0 as healthy). */
export const H_HEALTHY = 1.5;

/**
 * Offence per folder: for each link from the folder with
 * steepness >= minSteepness, add its steepness. Then divide every folder's
 * sum by the largest one on the level (if the largest is 0, all are 0).
 * Lives here, not in the engine, so moving the slider needs no new review.
 */
export function offenceByFolder(level: Level, minSteepness: number): Map<FolderPath, number> {
  const sums = new Map<FolderPath, number>();
  let maxSum = 0;

  for (const link of level.links) {
    if (link.steepness <= 0 || link.steepness < minSteepness) continue;
    const next = (sums.get(link.from) ?? 0) + link.steepness;
    sums.set(link.from, next);
    if (next > maxSum) maxSum = next;
  }

  const normalized = new Map<FolderPath, number>();
  for (const folder of Object.keys(level.folders)) {
    const sum = sums.get(folder) ?? 0;
    normalized.set(folder, maxSum === 0 ? 0 : sum / maxSum);
  }
  return normalized;
}

/** Badness of one folder under the chosen mode. */
export function badness(
  folder: FolderPath,
  metrics: FolderMetrics,
  colourBy: ColourBy,
  offence: Map<FolderPath, number>,
  cohesionThreshold: number = H_HEALTHY,
): number | null {
  switch (colourBy) {
    case "offence":
      return offence.get(folder) ?? 0;
    case "cohesion":
      if (cohesionThreshold <= 0) return 0;
      return metrics.relationalCohesion >= cohesionThreshold
        ? 0
        : 1 - metrics.relationalCohesion / cohesionThreshold;
    case "semantic":
      return metrics.semanticCohesion === null ? null : 1 - metrics.semanticCohesion;
  }
}

/** Resolve either single-metric or 2-metric bivariate fill for one folder. */
export function fillForSelection(
  folder: FolderPath,
  metrics: FolderMetrics,
  colourBy: ColourBy,
  colourBySecond: ColourBy | null,
  offence: Map<FolderPath, number>,
  cohesionThreshold: number = H_HEALTHY,
): string {
  const b1 = badness(folder, metrics, colourBy, offence, cohesionThreshold);
  if (colourBySecond === null || colourBySecond === colourBy) {
    return fillFor(b1);
  }
  const b2 = badness(folder, metrics, colourBySecond, offence, cohesionThreshold);
  return fillForBivariate(b1, b2);
}

/** Short tooltip summary explaining which metric dominates in bivariate mode. */
export function describeBivariate(
  folder: FolderPath,
  metrics: FolderMetrics,
  colourBy: ColourBy,
  colourBySecond: ColourBy,
  offence: Map<FolderPath, number>,
  cohesionThreshold: number = H_HEALTHY,
): string {
  const b1 = badness(folder, metrics, colourBy, offence, cohesionThreshold);
  const b2 = badness(folder, metrics, colourBySecond, offence, cohesionThreshold);
  const l1 = COLOUR_LABEL[colourBy];
  const l2 = COLOUR_LABEL[colourBySecond];
  const v1 = b1 === null ? "n/a" : b1.toFixed(2);
  const v2 = b2 === null ? "n/a" : b2.toFixed(2);

  if (b1 === null || b2 === null) {
    return `${l1}: ${v1} | ${l2}: ${v2} (incomplete)`;
  }
  const t1 = bin3(b1);
  const t2 = bin3(b2);
  let verdict: string;
  if (t1 === 0 && t2 === 0) verdict = "both low";
  else if (t1 === t2) verdict = t1 === 2 ? "both high (equally offending)" : "both moderate";
  else if (t1 > t2) verdict = `${l1} worse`;
  else verdict = `${l2} worse`;

  return `${l1}: ${v1} | ${l2}: ${v2} (${verdict})`;
}
