import { hierarchy, treemap, type HierarchyRectangularNode } from "d3-hierarchy";
import type { FolderMetrics, FolderPath } from "../../../shared/types";
import { badness, COLOUR, fillFor, offenceByFolder } from "../colour";
import { currentStep, setState, type State } from "../state";
import { arrowDefs, chooseArrowsToShow, drawArrows, everyArrow, isInside, type Arrow, type Box } from "./arrows";

/**
 * Cascaded treemap (Lü and Fogarty 2008, the D3 cascaded-treemap example).
 * A normal squarified treemap is drawn first. Then every parent whose child
 * touches its right or bottom edge is pulled in, so that child hangs past
 * the parent and the parent stays visible behind it, like a stack of cards.
 * paddingTop leaves a strip for the parent's name. Area comes from
 * review.layoutFolders and does not change while stepping through commits.
 * The depth control folds anything deeper into its ancestor at that depth.
 */

const CASCADE_STEP = 3;
const LABEL_STRIP = 16;
const SVG_NS = "http://www.w3.org/2000/svg";

interface TreeDatum {
  name: string;
  folder: FolderPath;
  /** Own files only. Parents keep theirs on a "files" child so area is not counted twice. */
  files: number;
  /** Level this rectangle is measured at. Null for the whole codebase. */
  depth: number | null;
  children?: TreeDatum[];
}

type LaidOut = HierarchyRectangularNode<TreeDatum>;

export function drawTreemap(container: HTMLElement, state: State): void {
  const review = state.review;
  const step = currentStep(state);
  container.replaceChildren();
  if (review === null || step === null) {
    container.append(note("Review a change to see the cascaded treemap."));
    return;
  }
  if (review.layoutFolders.length === 0) {
    container.append(note("This repository has no source files to map."));
    return;
  }

  const depthShown = Math.min(Math.max(1, state.depth), review.deepestDepth);
  const width = Math.max(280, Math.floor(container.clientWidth || 640));
  const height = Math.max(320, Math.floor(container.clientHeight || 0) || Math.min(640, Math.round(width * 0.72)));
  const root = layoutCascade(folderTree(review.layoutFolders, depthShown), width, height);
  const nodes = root.descendants().filter((node) => node.x1 - node.x0 >= 1 && node.y1 - node.y0 >= 1);

  const offenceByDepth = new Map<number, Map<FolderPath, number>>();
  const offenceAt = (depth: number) => {
    let found = offenceByDepth.get(depth);
    if (found === undefined) {
      const level = step.levels[depth - 1];
      found = level === undefined ? new Map() : offenceByFolder(level, state.minSteepness);
      offenceByDepth.set(depth, found);
    }
    return found;
  };
  const metricsOf = (node: LaidOut): FolderMetrics | null => {
    const depth = node.data.depth;
    if (depth === null) return null;
    return step.levels[depth - 1]?.folders[node.data.folder] ?? null;
  };

  const boxes = nodes.filter((node) => node.depth > 0).map(toBox);
  const finder = boxFinder(boxes);
  const selectedFolder = state.selection?.kind === "folder" ? boxMatching(boxes, state.selection.folder) : null;
  const selectedLink = state.selection?.kind === "link" ? { from: state.selection.from, to: state.selection.to } : null;
  const shown = chooseArrowsToShow(everyArrow(boxes, step, finder, state.minSteepness), {
    minSteepness: state.minSteepness,
    selectedFolder,
    selectedLink,
  });
  const narrowing = selectedFolder !== null || selectedLink !== null;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    class: "cascade",
    role: "img",
  });
  svg.setAttribute("aria-label", "Cascaded treemap of the codebase");
  svg.append(arrowDefs(), hatch());
  svg.addEventListener("click", () => setState({ selection: null }));

  const outerFirst = [...nodes].sort((a, b) => a.depth - b.depth);
  for (const node of outerFirst) {
    svg.append(drawCell(node, {
      fill: fillOf(node, metricsOf(node), state, offenceAt),
      metrics: metricsOf(node),
      changed: node.data.depth !== null && step.foldersChangedSinceStart.includes(node.data.folder),
      selected: selectedFolder !== null && node.data.folder === selectedFolder.folder && node.depth > 0,
      dimmed: narrowing && node.depth > 0 && !keepsFocus(toBox(node), selectedFolder, selectedLink, shown),
      showCycles: state.showCycles,
      onPick: () => {
        if (node.depth === 0) {
          setState({ selection: null });
          return;
        }
        const folder = node.data.folder;
        const already = state.selection?.kind === "folder" && state.selection.folder === folder;
        setState({ selection: already ? null : { kind: "folder", folder } });
      },
    }));
  }

  const layer = svgEl("g", { class: "deps" });
  svg.append(layer);
  drawArrows(layer, shown, state.minSteepness, (link) => {
    setState({ selection: { kind: "link", from: link.from, to: link.to } });
  }, state.showCycles);
  container.append(svg);
}

function folderTree(folders: { folder: FolderPath; files: number }[], depthShown: number): TreeDatum {
  const root: FolderBuild = { name: "codebase", folder: "", files: 0, children: new Map() };
  for (const entry of folders) {
    if (entry.files <= 0) continue;
    const path = fold(entry.folder, depthShown);
    const parts = path === "." ? ["."] : path.split("/");
    let cursor = root;
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]!;
      let child = cursor.children.get(part);
      if (child === undefined) {
        const folder = path === "." ? "." : parts.slice(0, index + 1).join("/");
        child = { name: part, folder, files: 0, children: new Map() };
        cursor.children.set(part, child);
      }
      if (index === parts.length - 1) child.files += entry.files;
      cursor = child;
    }
  }
  return toDatum(root, depthShown);
}

interface FolderBuild {
  name: string;
  folder: string;
  files: number;
  children: Map<string, FolderBuild>;
}

function toDatum(node: FolderBuild, depthShown: number): TreeDatum {
  const children = [...node.children.values()].map((child) => toDatum(child, depthShown));
  const depth = node.folder === "" ? null : node.folder === "." ? 1 : node.folder.split("/").length;
  if (children.length === 0) {
    return { name: node.name, folder: node.folder, files: node.files, depth };
  }
  if (node.files > 0) {
    children.push({ name: "files", folder: node.folder, files: node.files, depth: depthShown });
  }
  return { name: node.name, folder: node.folder, depth, files: 0, children };
}

function layoutCascade(tree: TreeDatum, width: number, height: number): LaidOut {
  const root = hierarchy(tree)
    .sum((node) => node.files)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.data.folder.localeCompare(b.data.folder));
  const laidOut = treemap<TreeDatum>()
    .size([width, height])
    .paddingOuter(CASCADE_STEP)
    .paddingInner(1)
    .paddingTop((node) => (node.children ? LABEL_STRIP : 0))
    .round(true)(root);
  pullInEdgesThatTouchTheParent(laidOut, CASCADE_STEP);
  return laidOut;
}

/** Parents shrink on the right and the bottom, so a touching child hangs past them. */
function pullInEdgesThatTouchTheParent(root: LaidOut, step: number): void {
  const fromRight = new Map<LaidOut, number>();
  const fromBottom = new Map<LaidOut, number>();
  root.eachAfter((node) => {
    if (!node.children) {
      fromRight.set(node, 0);
      fromBottom.set(node, 0);
      return;
    }
    fromRight.set(node, deepestTouching(node.children, (child) => child.x1 === node.x1 - step, fromRight));
    fromBottom.set(node, deepestTouching(node.children, (child) => child.y1 === node.y1 - step, fromBottom));
  });
  root.eachBefore((node) => {
    node.x1 -= 2 * step * (fromRight.get(node) ?? 0);
    node.y1 -= 2 * step * (fromBottom.get(node) ?? 0);
  });
}

function deepestTouching(children: LaidOut[], touches: (child: LaidOut) => boolean, stepsOf: Map<LaidOut, number>): number {
  let any = false;
  let most = 0;
  for (const child of children) {
    if (!touches(child)) continue;
    any = true;
    most = Math.max(most, stepsOf.get(child) ?? 0);
  }
  return any ? 1 + most : 0;
}

function fold(folder: FolderPath, depth: number): string {
  if (folder === "." || folder === "") return ".";
  const parts = folder.split("/");
  return parts.length <= depth ? folder : parts.slice(0, depth).join("/");
}

function toBox(node: LaidOut): Box {
  return {
    folder: node.data.folder,
    depth: node.data.depth ?? 0,
    x0: node.x0,
    y0: node.y0,
    x1: node.x1,
    y1: node.y1,
    hasChildren: node.children !== undefined,
  };
}

function boxFinder(boxes: Box[]): (folder: FolderPath, depth: number) => Box | undefined {
  const byKey = new Map<string, Box>();
  for (const box of boxes) {
    const key = `${box.folder}\0${box.depth}`;
    const existing = byKey.get(key);
    if (existing === undefined || (existing.hasChildren && !box.hasChildren)) byKey.set(key, box);
  }
  return (folder, depth) => byKey.get(`${folder}\0${depth}`);
}

/** The folder rectangle that contains its children, so "inside" includes them. */
function boxMatching(boxes: Box[], folder: FolderPath): Box | null {
  const matches = boxes.filter((box) => box.folder === folder);
  return matches.find((box) => box.hasChildren) ?? matches[0] ?? null;
}

function fillOf(
  node: LaidOut,
  metrics: FolderMetrics | null,
  state: State,
  offenceAt: (depth: number) => Map<FolderPath, number>,
): string {
  if (node.depth === 0 || node.data.depth === null || metrics === null) return COLOUR.surface;
  return fillFor(badness(node.data.folder, metrics, state.colourBy, offenceAt(node.data.depth)));
}

/** A parent rectangle contains its descendants. A files cell shares the parent's name but contains nothing else. */
function covers(container: Box, inner: Box): boolean {
  if (container.folder === inner.folder && container.depth === inner.depth && container.hasChildren === inner.hasChildren) return true;
  if (!container.hasChildren) return false;
  return isInside(inner, container);
}

function keepsFocus(box: Box, selected: Box | null, link: { from: FolderPath; to: FolderPath } | null, shown: Arrow[]): boolean {
  if (selected !== null && (covers(selected, box) || covers(box, selected))) return true;
  if (link !== null && (box.folder === link.from || box.folder === link.to)) return true;
  return shown.some((arrow) => covers(box, arrow.source) || covers(box, arrow.target));
}

function drawCell(
  node: LaidOut,
  options: { fill: string; metrics: FolderMetrics | null; changed: boolean; selected: boolean; dimmed: boolean; showCycles: boolean; onPick: () => void },
): SVGGElement {
  const width = Math.max(0, node.x1 - node.x0);
  const height = Math.max(0, node.y1 - node.y0);
  const group = svgEl("g", { class: options.dimmed ? "cell dim" : "cell" });
  const classes = ["cell-shape"];
  if (options.showCycles && options.metrics?.cycleId !== null && options.metrics?.cycleId !== undefined) classes.push("cycle");
  if (options.changed) classes.push("changed");
  if (options.selected) classes.push("picked");

  const shape = svgEl("rect", {
    class: classes.join(" "),
    x: node.x0,
    y: node.y0,
    width,
    height,
    fill: options.fill,
  });
  if (node.depth > 0) {
    shape.setAttribute("role", "button");
    shape.setAttribute("tabindex", "0");
    shape.setAttribute("aria-label", labelOf(node));
    const title = svgEl("title");
    title.textContent = tooltip(node, options.metrics, options.showCycles);
    shape.append(title);
    const pick = (event: Event) => {
      event.stopPropagation();
      options.onPick();
    };
    shape.addEventListener("click", pick);
    shape.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pick(event);
      }
    });
  }
  group.append(shape);

  if (width >= 28 && height >= 14) {
    const text = svgEl("text", {
      x: node.x0 + 4,
      y: node.y0 + 12,
    });
    text.textContent = labelOf(node);
    group.append(text);
  }
  return group;
}

function labelOf(node: LaidOut): string {
  if (node.data.folder === ".") return "root";
  return node.data.name || "codebase";
}

function tooltip(node: LaidOut, metrics: FolderMetrics | null, showCycles: boolean): string {
  const name = node.data.folder === "" ? "codebase" : node.data.folder === "." ? "root" : node.data.folder;
  if (metrics === null) return name;
  const lines = [
    name,
    `instability ${metrics.instability.toFixed(2)}`,
    `${metrics.files} files`,
  ];
  if (showCycles && metrics.cycleId !== null) lines.push("in a cycle");
  return lines.join("\n");
}

function hatch(): SVGDefsElement {
  const defs = svgEl("defs");
  const pattern = svgEl("pattern", { id: "hatch", width: 6, height: 6, patternUnits: "userSpaceOnUse" });
  pattern.append(svgEl("rect", { width: 6, height: 6, fill: COLOUR.surface }));
  pattern.append(svgEl("path", { d: "M0 6 L6 0", stroke: COLOUR.muted, "stroke-width": 1 }));
  defs.append(pattern);
  return defs;
}

function note(text: string): HTMLParagraphElement {
  const paragraph = document.createElement("p");
  paragraph.className = "placeholder";
  paragraph.textContent = text;
  return paragraph;
}

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}
