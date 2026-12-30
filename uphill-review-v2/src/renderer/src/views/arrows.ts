import * as d3 from "d3";
import type { FolderLink, FolderPath, Step } from "../../../shared/types";
import { COLOUR } from "../colour";

/**
 * Bundled dependency arrows on top of the treemap.
 *
 * How to read them:
 * - each folder link is a hierarchical edge bundle (Holten 2006) curved via
 *   d3.curveBundle along the shared folder ancestors, thicker with more imports
 * - overview: gradient from teal (outgoing / importer) to violet (incoming / target);
 *   amber = inside a cycle
 * - hover or click a folder: arrows leaving it turn solid teal, arrows entering
 *   it turn solid violet
 * - white glow = the PR made this link uphill: solid for a new import, dashed for drift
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
type VisualKind = "out" | "in" | "cycle" | "flow";

export interface Arrow {
  link: FolderLink;
  source: Box;
  target: Box;
  direction: Direction;
  story: PullRequestStory;
}

export interface ArrowLayerController {
  /** Highlight outgoing (teal) and incoming (violet) arrows for a hovered folder, or null to reset. */
  highlightFolder(folder: Box | null): void;
}

const ROUNDING_NOISE = 1e-9;
const DEFAULT_BUNDLE_BETA = 0.85;

// ---------------------------------------------------------------------------
// Choosing arrows

/**
 * Every link at `depth` as an arrow, matching `currentLevel(state).links` 1-to-1
 * with the Force-Directed Graph and the details panel.
 *
 * Includes folders that have both direct files and subfolders (e.g. `server` or
 * `server/models` at depth 3), because `step.levels[depth - 1]` already assigns
 * each file to exactly one folder with zero double-counting.
 */
export function everyArrow(
  step: Step,
  depth: number,
  boxFor: (folder: FolderPath) => Box | undefined,
  minSteepness: number,
): Arrow[] {
  const levelIndex = Math.max(0, Math.min(depth, step.levels.length) - 1);
  const level = step.levels[levelIndex];
  if (!level) return [];

  const arrows: Arrow[] = [];
  for (const link of level.links) {
    const source = boxFor(link.from);
    const target = boxFor(link.to);
    if (!source || !target || source === target) continue;

    arrows.push({
      link,
      source,
      target,
      direction: "plain",
      story: step.commit === null ? null : whatThePullRequestDid(link, minSteepness),
    });
  }

  return arrows;
}

/**
 * Which arrows to draw:
 * - a link selected: keep only that link's arrow
 * - a folder selected: keep all arrows crossing its border (outgoing = "out",
 *   incoming = "in"), regardless of slider so both directions are visible
 * - nothing selected: filter by minSteepness when slider > 0
 */
export function chooseArrowsToShow(
  all: Arrow[],
  options: {
    minSteepness: number;
    selectedFolder: Box | null;
    selectedLink: { from: FolderPath; to: FolderPath } | null;
  },
): Arrow[] {
  const { minSteepness, selectedFolder, selectedLink } = options;

  if (selectedLink !== null) {
    return all.filter(
      (arrow) => arrow.link.from === selectedLink.from && arrow.link.to === selectedLink.to,
    );
  }

  if (selectedFolder !== null) {
    const crossing: Arrow[] = [];
    for (const arrow of all) {
      const sourceIn = isInside(arrow.source, selectedFolder);
      const targetIn = isInside(arrow.target, selectedFolder);
      if (sourceIn === targetIn) continue;
      crossing.push({ ...arrow, direction: sourceIn ? "out" : "in" });
    }
    return crossing;
  }

  return minSteepness > 0
    ? all.filter((arrow) => arrow.link.steepness >= minSteepness - ROUNDING_NOISE)
    : all;
}

/**
 * "new import" or "drift" when the link counts as uphill now but did not at
 * step 0; null otherwise.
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
// Hierarchical edge bundling geometry

/** Ancestor chain from `folder` up to root ".". */
function ancestorsOf(folder: FolderPath): FolderPath[] {
  if (folder === ".") return ["."];
  const parts = folder.split("/");
  const chain: FolderPath[] = [];
  for (let i = parts.length; i >= 1; i--) {
    chain.push(parts.slice(0, i).join("/"));
  }
  chain.push(".");
  return chain;
}

/**
 * Shortest folder hierarchy path from `from` up to the lowest common ancestor
 * and down to `to` (mirrors D3's `sourceNode.path(targetNode)`).
 */
export function hierarchyPath(from: FolderPath, to: FolderPath): FolderPath[] {
  if (from === to) return [from];
  const fromAnc = ancestorsOf(from);
  const toAnc = ancestorsOf(to);
  const toSet = new Set(toAnc);

  const lcaIndexFrom = fromAnc.findIndex((f) => toSet.has(f));
  if (lcaIndexFrom === -1) return [from, ".", to];

  const lca = fromAnc[lcaIndexFrom];
  const lcaIndexTo = toAnc.indexOf(lca);

  return [...fromAnc.slice(0, lcaIndexFrom + 1), ...toAnc.slice(0, lcaIndexTo).reverse()];
}

/**
 * Control points for a bundled spline between `source` and `target`.
 * Intermediate hierarchy anchors are offset slightly to the right of travel so
 * bidirectional links (`A -> B` and `B -> A`) separate into two clean lanes.
 */
export function bundledControlPoints(
  source: Box,
  target: Box,
  boxByFolder: Map<FolderPath, Box>,
): Array<[number, number]> {
  const folderPath = hierarchyPath(source.folder, target.folder);
  const raw: Array<[number, number]> = [];

  for (let i = 0; i < folderPath.length; i++) {
    const folder = folderPath[i];
    const box = i === 0 ? source : i === folderPath.length - 1 ? target : boxByFolder.get(folder);
    if (!box) continue;
    const pt = middleOf(box);
    const prev = raw[raw.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.5) {
      raw.push(pt);
    }
  }

  if (raw.length < 2) {
    return [middleOf(source), middleOf(target)];
  }

  const start = raw[0];
  const end = raw[raw.length - 1];
  const chordLen = Math.hypot(end[0] - start[0], end[1] - start[1]);

  // Offset intermediate anchors perpendicular to the chord (right-hand lane).
  if (chordLen > 1 && raw.length > 2) {
    const nx = -(end[1] - start[1]) / chordLen;
    const ny = (end[0] - start[0]) / chordLen;
    const lane = Math.min(10, chordLen * 0.08);
    for (let i = 1; i < raw.length - 1; i++) {
      raw[i] = [raw[i][0] + nx * lane, raw[i][1] + ny * lane];
    }
  }

  // Pull endpoints slightly off box centers so arrowheads do not cover folder labels.
  raw[0] = moveToward(raw[0], raw[1], 12);
  raw[raw.length - 1] = moveToward(raw[raw.length - 1], raw[raw.length - 2], 12);

  return raw;
}

function middleOf(box: Box): [number, number] {
  return [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
}

function moveToward(a: [number, number], b: [number, number], maxBy: number): [number, number] {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (dist < 1) return a;
  const step = Math.min(maxBy, dist * 0.25);
  return [a[0] + ((b[0] - a[0]) / dist) * step, a[1] + ((b[1] - a[1]) / dist) * step];
}

// ---------------------------------------------------------------------------
// Drawing bundled arrows

const SVG = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number> = {},
) {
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
    "arrow-out": COLOUR.crimson,
    "arrow-in": COLOUR.green,
  };
  for (const [id, fill] of Object.entries(heads)) {
    const marker = svgEl("marker", {
      id,
      viewBox: "0 0 10 10",
      refX: 5,
      refY: 5,
      markerWidth: 3.2,
      markerHeight: 3.2,
      markerUnits: "strokeWidth",
      orient: "auto",
    });
    marker.append(svgEl("path", { d: "M 0 0 L 10 5 L 0 10 z", fill }));
    defs.append(marker);
  }
  return defs;
}

function baseKindOf(arrow: Arrow, showCycles: boolean): VisualKind {
  if (arrow.direction !== "plain") return arrow.direction;
  if (showCycles && arrow.link.inCycle) return "cycle";
  return "flow";
}

interface DrawnArrow {
  arrow: Arrow;
  pathEl: SVGPathElement;
  glowEl: SVGPathElement | null;
  labelEl: SVGTextElement | null;
  baseKind: VisualKind;
  gradId: string;
}

function applyVisual(rec: DrawnArrow, kind: VisualKind, dimmed: boolean): void {
  const dimClass = dimmed ? " dimmed" : "";
  rec.pathEl.setAttribute("class", `arrow ${kind}${dimClass}`);
  if (kind === "flow") {
    rec.pathEl.setAttribute("stroke", `url(#${rec.gradId})`);
    rec.pathEl.setAttribute("marker-end", "url(#arrow-in)");
  } else {
    rec.pathEl.removeAttribute("stroke");
    rec.pathEl.setAttribute("marker-end", `url(#arrow-${kind})`);
  }

  if (rec.glowEl) {
    const storyClass = rec.arrow.story === "drift" ? "drift" : "new-import";
    rec.glowEl.setAttribute("class", `arrow-glow ${storyClass}${dimClass}`);
  }
  if (rec.labelEl) {
    rec.labelEl.setAttribute("class", `arrow-count ${kind}${dimClass}`);
  }
}

/**
 * Draw the chosen bundled arrows into `layer` (a <g> above the treemap cards).
 * Thin arrows go first so thick ones stay on top and readable.
 */
export function drawArrows(
  layer: SVGGElement,
  arrows: Arrow[],
  boxByFolder: Map<FolderPath, Box>,
  onSelectLink: (link: FolderLink) => void,
  bundleBeta: number = DEFAULT_BUNDLE_BETA,
  showCycles = true,
): ArrowLayerController {
  layer.replaceChildren();
  const isDense = arrows.length > 12;
  layer.classList.toggle("dense", isDense);
  const clampedBeta = Math.max(0, Math.min(1, bundleBeta));
  const bundleLine = d3.line<[number, number]>().curve(d3.curveBundle.beta(clampedBeta));
  const defs = svgEl("defs");
  layer.append(defs);

  const mostImports = Math.max(1, ...arrows.map((a) => a.link.imports));
  const drawn: DrawnArrow[] = [];
  const placedLabels: Array<{ x: number; y: number }> = [];
  const sorted = [...arrows].sort((a, b) => a.link.imports - b.link.imports);

  for (let i = 0; i < sorted.length; i++) {
    const arrow = sorted[i];
    const points = bundledControlPoints(arrow.source, arrow.target, boxByFolder);
    const d = bundleLine(points);
    if (!d) continue;

    const start = points[0];
    const end = points[points.length - 1];
    const gradId = `tm-grad-${i}`;
    const gradient = svgEl("linearGradient", {
      id: gradId,
      gradientUnits: "userSpaceOnUse",
      x1: start[0],
      y1: start[1],
      x2: end[0],
      y2: end[1],
    });
    gradient.append(
      svgEl("stop", { offset: "0%", "stop-color": COLOUR.crimson }),
      svgEl("stop", { offset: "100%", "stop-color": COLOUR.green }),
    );
    defs.append(gradient);

    const width = isDense
      ? 1 + (arrow.link.imports / mostImports) * 2.2
      : 1.25 + (arrow.link.imports / mostImports) * 3.25;
    const baseKind = baseKindOf(arrow, showCycles);

    let glowEl: SVGPathElement | null = null;
    if (arrow.story !== null) {
      glowEl = svgEl("path", {
        d,
        class: `arrow-glow ${arrow.story === "drift" ? "drift" : "new-import"}`,
        "stroke-width": width + 4,
      });
      layer.append(glowEl);
    }

    const pathEl = svgEl("path", {
      d,
      "stroke-width": width,
    });
    layer.append(pathEl);

    // Wide invisible hit path on top so thin curved arrows are easy to hover and click.
    const hit = svgEl("path", { d, class: "arrow-hit" });
    const tip = svgEl("title");
    tip.textContent =
      `${arrow.link.from} -> ${arrow.link.to}\n` +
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

    // Show inline count badges only in sparse views where labels will not collide in a trunk.
    let labelEl: SVGTextElement | null = null;
    if (!isDense) {
      const totalLen =
        typeof pathEl.getTotalLength === "function"
          ? pathEl.getTotalLength()
          : Math.hypot(end[0] - start[0], end[1] - start[1]);

      if (totalLen >= 46) {
        const mid =
          typeof pathEl.getPointAtLength === "function"
            ? pathEl.getPointAtLength(totalLen * 0.55)
            : {
                x: points[Math.floor(points.length / 2)][0],
                y: points[Math.floor(points.length / 2)][1],
              };
        const overlapsExisting = placedLabels.some((p) => Math.hypot(p.x - mid.x, p.y - mid.y) < 22);
        if (!overlapsExisting) {
          placedLabels.push({ x: mid.x, y: mid.y });
          labelEl = svgEl("text", {
            x: mid.x,
            y: mid.y,
            "text-anchor": "middle",
            "dominant-baseline": "central",
          });
          labelEl.textContent = String(arrow.link.imports);
          layer.append(labelEl);
        }
      }
    }

    const record: DrawnArrow = { arrow, pathEl, glowEl, labelEl, baseKind, gradId };
    applyVisual(record, baseKind, false);
    drawn.push(record);
  }

  return {
    highlightFolder(folder: Box | null): void {
      if (folder === null) {
        for (const rec of drawn) applyVisual(rec, rec.baseKind, false);
        return;
      }
      for (const rec of drawn) {
        const sourceIn = isInside(rec.arrow.source, folder);
        const targetIn = isInside(rec.arrow.target, folder);
        if (sourceIn !== targetIn) {
          applyVisual(rec, sourceIn ? "out" : "in", false);
        } else {
          applyVisual(rec, rec.baseKind, true);
        }
      }
    },
  };
}
