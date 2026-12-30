import * as d3 from "d3";
import type { FolderPath } from "../../../shared/types";
import { COLOUR, describeBivariate, fillForSelection, offenceByFolder } from "../colour";
import { currentLevel, currentStep, setState, type State } from "../state";
import { arrowDefs, chooseArrowsToShow, drawArrows, everyArrow, type Box } from "./arrows";
import { placeholder } from "./placeholder";

/** Must match `paddingOuter`: how far a touching child is pulled in from the parent edge. */
const CASCADE_OFFSET = 3;
/** Top padding on folders that have children, so the short name fits on the card ledge. */
const LABEL_PAD = 18;

interface LayoutRow {
  folder: FolderPath;
  files: number;
}

type RectNode = d3.HierarchyRectangularNode<LayoutRow>;

/** Parent folder path, or "" for the repository root "." (used by d3.stratify). */
function parentOf(folder: FolderPath): string {
  if (folder === ".") return "";
  const slash = folder.lastIndexOf("/");
  return slash === -1 ? "." : folder.slice(0, slash);
}

/** Folder depth in path segments ("." is 0, "server" is 1, "server/models" is 2). */
function depthOfFolder(folder: FolderPath): number {
  return folder === "." ? 0 : folder.split("/").length;
}

/** Merge any folder deeper than `maxDepth` up to its first `maxDepth` segments. */
function clampFolderDepth(folder: FolderPath, maxDepth: number): FolderPath {
  if (folder === ".") return ".";
  const parts = folder.split("/");
  return parts.length <= maxDepth ? folder : parts.slice(0, maxDepth).join("/");
}

/** Short display label: the last path segment of a folder. */
function shortLabel(folder: FolderPath): string {
  if (folder === ".") return "root";
  const slash = folder.lastIndexOf("/");
  return slash === -1 ? folder : folder.slice(slash + 1);
}

/** Merge folders to `maxDepth` and ensure "." plus every ancestor exists for d3.stratify. */
function rowsAtDepth(rows: LayoutRow[], maxDepth: number): LayoutRow[] {
  const byFolder = new Map<FolderPath, number>();
  byFolder.set(".", 0);

  for (const row of rows) {
    const clamped = clampFolderDepth(row.folder, maxDepth);
    byFolder.set(clamped, (byFolder.get(clamped) ?? 0) + row.files);

    let parent = parentOf(clamped);
    while (parent !== "" && !byFolder.has(parent)) {
      byFolder.set(parent, 0);
      parent = parentOf(parent);
    }
  }

  return [...byFolder.entries()].map(([folder, files]) => ({ folder, files }));
}

/** True when any changed folder is equal to or nested inside `folder`. */
function folderWasChanged(folder: FolderPath, changedFolders: FolderPath[]): boolean {
  if (folder === ".") return changedFolders.includes(".");
  return changedFolders.some((c) => c === folder || c.startsWith(folder + "/"));
}

/** Append the diagonal hatch pattern used when a metric is null. */
function addHatchPattern(defs: d3.Selection<SVGDefsElement, unknown, null, undefined>): void {
  const pattern = defs
    .append("pattern")
    .attr("id", "hatch")
    .attr("width", 6)
    .attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)");

  pattern.append("rect").attr("width", 6).attr("height", 6).attr("fill", COLOUR.surface);
  pattern
    .append("line")
    .attr("x1", 0)
    .attr("y1", 0)
    .attr("x2", 0)
    .attr("y2", 6)
    .attr("stroke", COLOUR.muted)
    .attr("stroke-opacity", 0.35)
    .attr("stroke-width", 2);
}

/** Soft card shadow for parent folders (Observable / SVG `feDropShadow`). */
function addCascadeShadow(defs: d3.Selection<SVGDefsElement, unknown, null, undefined>): void {
  const filter = defs
    .append("filter")
    .attr("id", "cascade-shadow")
    .attr("x", "-20%")
    .attr("y", "-20%")
    .attr("width", "140%")
    .attr("height", "140%");

  filter
    .append("feDropShadow")
    .attr("flood-color", "#000")
    .attr("flood-opacity", 0.45)
    .attr("dx", 0)
    .attr("dy", 1)
    .attr("stdDeviation", 1.4);
}

/**
 * Classic cascaded treemap pass (Observable `@d3/cascaded-treemap`).
 * Post-order: count how many cascade steps sit on the right / bottom edge.
 * Pre-order: shrink `x1` / `y1` so each parent keeps a down-right ledge.
 * Invariant: a node's cascade depth equals 1 + max cascade depth among
 * children that still touch that padded parent edge (0 if none touch).
 */
function cascade(root: RectNode, offset: number): RectNode {
  const heightRight = new Map<RectNode, number>();
  const heightBottom = new Map<RectNode, number>();

  root.eachAfter((node) => {
    if (!node.children) {
      heightRight.set(node, 0);
      heightBottom.set(node, 0);
      return;
    }
    heightRight.set(
      node,
      deepestTouchingChild(node.children, (c) => c.x1 === node.x1 - offset, heightRight),
    );
    heightBottom.set(
      node,
      deepestTouchingChild(node.children, (c) => c.y1 === node.y1 - offset, heightBottom),
    );
  });

  root.eachBefore((node) => {
    node.x1 -= 2 * offset * (heightRight.get(node) ?? 0);
    node.y1 -= 2 * offset * (heightBottom.get(node) ?? 0);
  });

  return root;
}

/** 1 + max child cascade depth among children that touch the parent edge; else 0. */
function deepestTouchingChild(
  children: RectNode[],
  touchesParentEdge: (child: RectNode) => boolean,
  stepsOfChild: Map<RectNode, number>,
): number {
  let anyChildTouches = false;
  let mostSteps = 0;
  for (const child of children) {
    if (!touchesParentEdge(child)) continue;
    anyChildTouches = true;
    mostSteps = Math.max(mostSteps, stepsOfChild.get(child) ?? 0);
  }
  return anyChildTouches ? 1 + mostSteps : 0;
}

/** Draw the cascaded treemap + dependency arrows up to `state.depth`. */
export function drawTreemap(container: HTMLElement, state: State): void {
  const review = state.review;
  const step = currentStep(state);
  if (!review || !step) {
    placeholder(container, "Cascaded Treemap", "Pick a repository and click Review change.");
    return;
  }

  const width = Math.max(300, container.clientWidth);
  const height = Math.max(240, container.clientHeight);
  const rows = rowsAtDepth(review.layoutFolders, state.depth);

  const root = d3
    .stratify<LayoutRow>()
    .id((d) => d.folder)
    .parentId((d) => parentOf(d.folder))(rows)
    .sum((d) => d.files)
    .sort(
      (a, b) =>
        (b.value ?? 0) - (a.value ?? 0) || a.data.folder.localeCompare(b.data.folder),
    );

  // Nested squarify first (outer pad === CASCADE_OFFSET), then cascade shrink.
  const layout = d3
    .treemap<LayoutRow>()
    .size([width, height])
    .paddingInner(1)
    .paddingOuter(CASCADE_OFFSET)
    .paddingTop((node) => (node.children ? LABEL_PAD : 0))
    .round(true)
    .tile(d3.treemapSquarify);

  const laidOut = cascade(layout(root), CASCADE_OFFSET);
  const nodes = laidOut
    .descendants()
    .filter((n) => n.data.folder !== "." && n.x1 > n.x0 && n.y1 > n.y0);

  // Score every card at the active state.depth so tile colours match the arrows, Graph, and panel 1-to-1.
  const activeLevel = currentLevel(state);
  const offence = activeLevel
    ? offenceByFolder(activeLevel, state.minSteepness)
    : new Map<FolderPath, number>();

  const selectedFolderPath = state.selection?.kind === "folder" ? state.selection.folder : null;

  container.replaceChildren();
  const svg = d3
    .select(container)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .on("click", () => setState({ selection: null }));

  const defs = svg.append("defs");
  addHatchPattern(defs);
  addCascadeShadow(defs);
  svg.node()?.append(arrowDefs());

  const rectLayer = svg.append("g").attr("class", "treemap-rects");
  const boxByFolder = new Map<FolderPath, Box>();
  // Register the root box so top-level folders can bundle through the root center.
  boxByFolder.set(".", {
    folder: ".",
    depth: 0,
    x0: laidOut.x0,
    y0: laidOut.y0,
    x1: laidOut.x1,
    y1: laidOut.y1,
    hasChildren: true,
  });

  // Populated after drawArrows; allows instant hover highlighting without redrawing.
  let highlightFolder: (box: Box | null) => void = () => {};

  for (const node of nodes) {
    const folder = node.data.folder;
    const depth = depthOfFolder(folder);
    const hasChildren = (node.children?.length ?? 0) > 0;
    // Boxes use post-cascade coords so dependency arrows stay aligned with the cards.
    const box: Box = {
      folder,
      depth,
      x0: node.x0,
      y0: node.y0,
      x1: node.x1,
      y1: node.y1,
      hasChildren,
    };
    boxByFolder.set(folder, box);

    const metrics = activeLevel?.folders[folder] ?? null;
    const fill = metrics
      ? fillForSelection(
          folder,
          metrics,
          state.colourBy,
          state.colourBySecond,
          offence,
          state.cohesionThreshold,
        )
      : COLOUR.surface;

    const isSelected = selectedFolderPath === folder;
    const isChanged = folderWasChanged(folder, step.foldersChangedSinceStart);
    const inCycle = state.showCycles && metrics !== null && metrics.cycleId !== null;

    const stroke = isSelected
      ? "#ffffff"
      : inCycle
        ? COLOUR.amber
        : isChanged
          ? COLOUR.blue
          : "#2b3038";

    const group = rectLayer
      .append("g")
      .attr("class", "treemap-node")
      .attr("filter", hasChildren ? "url(#cascade-shadow)" : null)
      .style("cursor", "pointer")
      .on("mouseenter", () => {
        if (state.selection === null) highlightFolder(box);
      })
      .on("mouseleave", () => {
        if (state.selection === null) highlightFolder(null);
      })
      .on("click", (event: MouseEvent) => {
        event.stopPropagation();
        setState({ selection: { kind: "folder", folder } });
      });

    group
      .append("rect")
      .attr("x", node.x0)
      .attr("y", node.y0)
      .attr("width", Math.max(0, node.x1 - node.x0))
      .attr("height", Math.max(0, node.y1 - node.y0))
      .attr("rx", 2)
      .attr("fill", fill)
      .attr("stroke", stroke)
      .attr("stroke-width", isSelected ? 2.2 : isChanged || inCycle ? 1.5 : 1)
      .attr("stroke-dasharray", inCycle && !isSelected ? "4 3" : null);

    const bivariateNote =
      metrics && state.colourBySecond !== null && state.colourBySecond !== state.colourBy
        ? `\n${describeBivariate(folder, metrics, state.colourBy, state.colourBySecond, offence, state.cohesionThreshold)}`
        : "";
    const isolatedNote =
      metrics && metrics.isolatedFiles !== undefined ? `, ${metrics.isolatedFiles} isolated` : "";
    const semanticNote =
      metrics?.semanticCohesion != null
        ? `\nSemantic = ${metrics.semanticCohesion.toFixed(2)}`
        : "\nSemantic = n/a";
    const cycleNote =
      inCycle && metrics?.cycleId !== null && activeLevel?.cycles[metrics.cycleId]
        ? `\nCycle (ADP): ${activeLevel.cycles[metrics.cycleId].join(", ")}`
        : "";
    const tipText = metrics
      ? `${folder}\n${metrics.files} files\nI = ${metrics.instability.toFixed(2)} (Ca=${metrics.afferent}, Ce=${metrics.efferent})\nH = ${metrics.relationalCohesion.toFixed(2)} (R=${metrics.internalImports}, N=${metrics.files}${isolatedNote})${semanticNote}${cycleNote}${bivariateNote}`
      : `${folder} (container)`;
    group.append("title").text(tipText);

    const boxW = node.x1 - node.x0;
    const boxH = node.y1 - node.y0;
    if (boxW >= 42 && boxH >= 16) {
      const label = shortLabel(folder);
      const maxChars = Math.max(3, Math.floor((boxW - 8) / 6.5));
      const trimmed = label.length > maxChars ? `${label.slice(0, maxChars - 1)}…` : label;

      group
        .append("text")
        .attr("x", node.x0 + 5)
        .attr("y", node.y0 + 13)
        .text(trimmed);

      const showingCohesion = state.colourBy === "cohesion" || state.colourBySecond === "cohesion";
      const showingSemantic = state.colourBy === "semantic" || state.colourBySecond === "semantic";
      if (showingCohesion && metrics && !hasChildren && boxW >= 56 && boxH >= 32) {
        const fullReadout = `H ${metrics.relationalCohesion.toFixed(2)} · ${metrics.internalImports}/${metrics.files}`;
        const shortReadout = `H ${metrics.relationalCohesion.toFixed(2)}`;
        const maxMonoChars = Math.floor((boxW - 10) / 7.6);
        const readoutFit =
          fullReadout.length <= maxMonoChars
            ? fullReadout
            : shortReadout.length <= maxMonoChars
              ? shortReadout
              : null;
        if (readoutFit !== null) {
          group
            .append("text")
            .attr("class", "tile-metric")
            .attr("x", node.x0 + 5)
            .attr("y", node.y0 + 26)
            .text(readoutFit);
        }
      } else if (
        showingSemantic &&
        metrics &&
        metrics.semanticCohesion !== null &&
        !hasChildren &&
        boxW >= 56 &&
        boxH >= 32
      ) {
        const readout = `S ${metrics.semanticCohesion.toFixed(2)}`;
        const maxMonoChars = Math.floor((boxW - 10) / 7.6);
        if (readout.length <= maxMonoChars) {
          group
            .append("text")
            .attr("class", "tile-metric")
            .attr("x", node.x0 + 5)
            .attr("y", node.y0 + 26)
            .text(readout);
        }
      }
    }
  }

  // Draw dependency arrows above the rectangles.
  const arrowLayer = svg.append("g").attr("class", "treemap-arrows").node();
  if (arrowLayer) {
    const boxFor = (folder: FolderPath): Box | undefined => boxByFolder.get(folder);
    const allArrows = everyArrow(step, state.depth, boxFor, state.minSteepness);
    const selectedFolderBox = selectedFolderPath ? (boxByFolder.get(selectedFolderPath) ?? null) : null;
    const selectedLink =
      state.selection?.kind === "link"
        ? { from: state.selection.from, to: state.selection.to }
        : null;

    const shown =
      !state.showArrows && selectedFolderBox === null && selectedLink === null
        ? []
        : chooseArrowsToShow(allArrows, {
            minSteepness: state.minSteepness,
            selectedFolder: selectedFolderBox,
            selectedLink,
          });

    const muteForCohesion =
      (state.colourBy === "cohesion" || state.colourBy === "semantic") &&
      state.colourBySecond === null &&
      state.selection === null;
    arrowLayer.classList.toggle("cohesion-muted", muteForCohesion);

    const controller = drawArrows(
      arrowLayer,
      shown,
      boxByFolder,
      (link) => {
        setState({ selection: { kind: "link", from: link.from, to: link.to } });
      },
      state.bundleBeta,
      state.showCycles,
    );
    highlightFolder = (box) => {
      if (muteForCohesion) arrowLayer.classList.toggle("cohesion-muted", box === null);
      controller.highlightFolder(box);
    };
  }
}
