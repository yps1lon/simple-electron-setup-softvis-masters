import type { FolderLink, FolderPath, Step } from "../../../shared/types";
import { COLOUR } from "../colour";

/**
 * Dependency arrows on top of the treemap. Old code to read first: the
 * "Arrows" section of uphill-review/src/renderer/offender-map.js
 * (everyDependencyArrow, whatThePullRequestDidToLink, chooseArrowsToShow,
 * drawDependencyArrow).
 *
 * How to read them:
 * - every folder link is one straight arrow between the middles of two
 *   rectangles, thicker with more file imports, the count written on it
 * - colour: red = uphill at or above the slider, amber = inside a cycle,
 *   grey = everything else (only visible with the slider at 0)
 * - click a folder: only arrows crossing its border stay; blue leaves it
 *   (what it imports), violet arrives (what depends on it)
 * - white glow = the PR made this link uphill: solid when a new import did
 *   it, dashed for drift (the import was there, the instabilities moved)
 *
 * Split: choosing WHICH arrows is logic (everyArrow, chooseArrowsToShow, yours
 * to write); drawing them is SVG plumbing (written below).
 */

/** One laid-out treemap rectangle, as treemap.ts hands it over. */
export interface Box {
  folder: FolderPath;
  /** The depth this rectangle is measured at (its own path segments). */
  depth: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** True when subfolders are drawn inside it. */
  hasChildren: boolean;
}

export type Direction = "plain" | "out" | "in";
export type PullRequestStory = "new import" | "drift" | null;

export interface Arrow {
  link: FolderLink;
  source: Box;
  target: Box;
  direction: Direction;
  story: PullRequestStory;
}

const ROUNDING_NOISE = 1e-9;

// ---------------------------------------------------------------------------
// Choosing arrows (yours to write)

/**
 * Every link as an arrow, each import drawn once. For each box WITHOUT
 * children: take the level at box.depth (step.levels[box.depth - 1]), and
 * for every link whose `from` is box.folder, find the target box with
 * boxFor(link.to, box.depth). Skip when there is no target or it is the box
 * itself. Direction starts as "plain"; story = whatThePullRequestDid(link, minSteepness).
 *
 * Why only childless boxes: a parent's links are its subfolders' links
 * merged, so drawing both would draw every import twice.
 */
export function everyArrow(
  boxes: Box[],
  step: Step,
  boxFor: (folder: FolderPath, depth: number) => Box | undefined,
  minSteepness: number,
): Arrow[] {
  const arrows: Arrow[] = [];

  for (const box of boxes) {
    if (box.hasChildren) continue;
    const levelIndex = Math.max(0, Math.min(box.depth, step.levels.length) - 1);
    const level = step.levels[levelIndex];
    if (!level) continue;

    for (const link of level.links) {
      if (link.from !== box.folder) continue;
      const target = boxFor(link.to, box.depth);
      if (!target || target === box) continue;

      arrows.push({
        link,
        source: box,
        target,
        direction: "plain",
        story: whatThePullRequestDid(link, minSteepness),
      });
    }
  }

  return arrows;
}

/**
 * Which arrows to draw:
 * - slider above 0: drop arrows whose link.steepness is below it
 * - nothing selected: keep the rest as they are
 * - a folder selected: keep only arrows with exactly one end inside it
 *   (isInside); direction "out" when the source is inside, "in" otherwise
 * - a link selected: keep only that link's arrow
 */
export function chooseArrowsToShow(
  all: Arrow[],
  options: { minSteepness: number; selectedFolder: Box | null; selectedLink: { from: FolderPath; to: FolderPath } | null },
): Arrow[] {
  const { minSteepness, selectedFolder, selectedLink } = options;

  const visible =
    minSteepness > 0
      ? all.filter((arrow) => arrow.link.steepness >= minSteepness - ROUNDING_NOISE)
      : all;

  if (selectedLink !== null) {
    return visible.filter(
      (arrow) => arrow.link.from === selectedLink.from && arrow.link.to === selectedLink.to,
    );
  }

  if (selectedFolder !== null) {
    const crossing: Arrow[] = [];
    for (const arrow of visible) {
      const sourceIn = isInside(arrow.source, selectedFolder);
      const targetIn = isInside(arrow.target, selectedFolder);
      if (sourceIn === targetIn) continue;
      crossing.push({ ...arrow, direction: sourceIn ? "out" : "in" });
    }
    return crossing;
  }

  return visible;
}

/**
 * "new import" or "drift" when the link counts as uphill now but did not at
 * step 0; null otherwise. Written, because the two counts must match the
 * engine exactly: compare with this when the glows look wrong.
 */
export function whatThePullRequestDid(link: FolderLink, minSteepness: number): PullRequestStory {
  const countsNow = link.steepness > ROUNDING_NOISE && link.steepness >= minSteepness - ROUNDING_NOISE;
  if (!countsNow) return null;
  const countedBefore =
    link.steepnessAtStart !== null &&
    link.steepnessAtStart > ROUNDING_NOISE &&
    link.steepnessAtStart >= minSteepness - ROUNDING_NOISE;
  if (countedBefore) return null;
  return link.importsAdded > 0 ? "new import" : "drift";
}

/** True when `box` is `ancestor` or sits inside it. */
export function isInside(box: Box, ancestor: Box): boolean {
  if (ancestor.folder === ".") return true;
  return box.folder === ancestor.folder || box.folder.startsWith(ancestor.folder + "/");
}

// ---------------------------------------------------------------------------
// Drawing arrows (written)

const SVG = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** Arrowheads, one per colour. Append the result to the svg once per draw. */
export function arrowDefs(): SVGDefsElement {
  const defs = svgEl("defs");
  const heads: Record<string, string> = {
    "arrow-plain": COLOUR.muted,
    "arrow-uphill": COLOUR.red,
    "arrow-cycle": COLOUR.amber,
    "arrow-out": COLOUR.blue,
    "arrow-in": COLOUR.violet,
  };
  for (const [id, fill] of Object.entries(heads)) {
    const marker = svgEl("marker", {
      id,
      viewBox: "0 0 10 10",
      refX: 5,
      refY: 5,
      // Sized in line widths, so a thick arrow gets a big enough head.
      markerWidth: 4,
      markerHeight: 4,
      markerUnits: "strokeWidth",
      orient: "auto",
    });
    marker.append(svgEl("path", { d: "M 0 0 L 10 5 L 0 10 z", fill }));
    defs.append(marker);
  }
  return defs;
}

/** Which colour class an arrow gets. Selection direction wins, then cycle, then uphill. */
function kindOf(arrow: Arrow, minSteepness: number, showCycles: boolean): "out" | "in" | "cycle" | "uphill" | "plain" {
  if (arrow.direction !== "plain") return arrow.direction;
  if (showCycles && arrow.link.inCycle) return "cycle";
  if (arrow.link.steepness > ROUNDING_NOISE && arrow.link.steepness >= minSteepness) return "uphill";
  return "plain";
}

/**
 * Draw the chosen arrows into `layer` (a <g> above the rectangles). Thin
 * arrows go first so thick ones stay on top and readable.
 */
export function drawArrows(
  layer: SVGGElement,
  arrows: Arrow[],
  minSteepness: number,
  onSelectLink: (link: FolderLink) => void,
  showCycles = true,
): void {
  layer.replaceChildren();
  const mostImports = Math.max(1, ...arrows.map((a) => a.link.imports));

  for (const arrow of [...arrows].sort((a, b) => a.link.imports - b.link.imports)) {
    const line = shorten(middleOf(arrow.source), middleOf(arrow.target), 14);
    const ends = { x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2 };
    const width = 1.25 + (arrow.link.imports / mostImports) * 4;
    const kind = kindOf(arrow, minSteepness, showCycles);

    if (arrow.story !== null) {
      layer.append(
        svgEl("line", {
          ...ends,
          class: `arrow-glow ${arrow.story === "drift" ? "drift" : "new-import"}`,
          "stroke-width": width + 5,
        }),
      );
    }

    layer.append(
      svgEl("line", {
        ...ends,
        class: `arrow ${kind}`,
        "stroke-width": width,
        "marker-end": `url(#arrow-${kind})`,
      }),
    );

    // A wide invisible line on top, so thin arrows are easy to hover and click.
    const hit = svgEl("line", { ...ends, class: "arrow-hit" });
    const tip = svgEl("title");
    tip.textContent =
      `${arrow.link.from} → ${arrow.link.to}\n` +
      `${arrow.link.imports} file imports` +
      (arrow.link.importsAdded > 0 ? ` (+${arrow.link.importsAdded} in this PR)` : "") +
      `\nsteepness ${arrow.link.steepness.toFixed(2)}` +
      (arrow.story ? `\nbecame uphill in this PR by ${arrow.story}` : "") +
      (showCycles && arrow.link.inCycle ? "\npart of a cycle" : "");
    hit.append(tip);
    hit.addEventListener("click", (event) => {
      event.stopPropagation();
      onSelectLink(arrow.link);
    });
    layer.append(hit);

    // Import count on the line, only where there is room for it.
    if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) >= 46) {
      const label = svgEl("text", {
        class: `arrow-count ${kind}`,
        x: line.x1 + (line.x2 - line.x1) * 0.55,
        y: line.y1 + (line.y2 - line.y1) * 0.55,
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      label.textContent = String(arrow.link.imports);
      layer.append(label);
    }
  }
}

function middleOf(box: Box): { x: number; y: number } {
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
}

/** The line between two points with `by` pixels cut off each end, so heads do not hide under labels. */
function shorten(a: { x: number; y: number }, b: { x: number; y: number }, by: number) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length <= by * 2) return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  return { x1: a.x + ux * by, y1: a.y + uy * by, x2: b.x - ux * by, y2: b.y - uy * by };
}
