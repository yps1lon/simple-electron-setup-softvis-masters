import { interpolateRgb } from "d3";
import type { FolderMetrics, FolderPath, Level } from "../../shared/types";
import type { ColourBy } from "./state";

/**
 * How the metrics become colour. One rule for every mode: red means worse,
 * the neutral surface means fine. So switching mode never flips the meaning.
 *
 * - offence (I): sum of steepness of the folder's uphill links at or above
 *   the slider, divided by the largest sum on the level (worst folder = 1)
 * - cohesion (H): 0 at H >= 1.5, rising to 1 as H falls to 0
 * - semantic:  1 - score; null score has no colour (drawn hatched)
 *
 * Amber is kept for one thing only: cycles (ADP). Blue only for selection,
 * "changed in this PR" and what a selected folder imports; violet for what
 * depends on a selected folder. Values must match tokens.css.
 */

export const COLOUR = {
  surface: "#1d2024",
  red: "#e5484d",
  amber: "#f5a524",
  blue: "#4c8dff",
  violet: "#a78bfa",
  text: "#e6e8eb",
  muted: "#8b9099",
} as const;

const ramp = interpolateRgb(COLOUR.surface, COLOUR.red);

/** Badness 0..1 to a fill. */
export function fillFor(badness: number | null): string {
  if (badness === null) return "url(#hatch)";
  return ramp(Math.max(0, Math.min(1, badness)));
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
): number | null {
  switch (colourBy) {
    case "offence":
      return offence.get(folder) ?? 0;
    case "cohesion":
      return metrics.relationalCohesion >= H_HEALTHY ? 0 : 1 - metrics.relationalCohesion / H_HEALTHY;
    case "semantic":
      return metrics.semanticCohesion === null ? null : 1 - metrics.semanticCohesion;
  }
}
