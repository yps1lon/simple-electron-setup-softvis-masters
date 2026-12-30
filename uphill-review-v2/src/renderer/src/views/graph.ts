import * as d3 from "d3";
import type { FolderLink, FolderPath } from "../../../shared/types";
import { COLOUR, describeBivariate, fillForSelection, offenceByFolder } from "../colour";
import { currentLevel, currentStep, setState, type State } from "../state";
import { arrowDefs } from "./arrows";
import { placeholder } from "./placeholder";

interface GraphNode extends d3.SimulationNodeDatum {
  id: FolderPath;
  label: string;
  files: number;
  radius: number;
  instability: number;
  afferent: number;
  efferent: number;
  internalImports: number;
  relationalCohesion: number;
  semanticCohesion: number | null;
  isolatedFiles?: number;
  cycleNote: string;
  fill: string;
  changed: boolean;
  inCycle: boolean;
  selected: boolean;
  bivariateNote: string;
}

type LinkStyle = "out" | "in" | "cycle" | "flow";

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
  source: string | GraphNode;
  target: string | GraphNode;
  link: FolderLink;
  style: LinkStyle;
  gradId: string;
}

const ROUNDING_NOISE = 1e-9;

/** Track active D3 simulations per container so old ones stop cleanly on redraw. */
const activeSimulations = new WeakMap<HTMLElement, d3.Simulation<GraphNode, GraphLink>>();

/** Remember last node coordinates across selection/slider redraws so the graph stays calm. */
const savedPositions = new Map<FolderPath, { x: number; y: number }>();

/** Stop any running force simulation attached to `container`. */
export function stopGraph(container: HTMLElement): void {
  const existing = activeSimulations.get(container);
  if (existing) {
    existing.stop();
    activeSimulations.delete(container);
  }
}

/** Short node label: last two path segments for readability. */
function nodeLabel(folder: FolderPath): string {
  if (folder === ".") return "root";
  const parts = folder.split("/");
  return parts.length <= 2 ? folder : parts.slice(-2).join("/");
}

/** Scale node radius by file count so bigger folders are visually larger. */
function radiusForFiles(files: number): number {
  return Math.max(7, Math.min(28, 5 + Math.sqrt(files) * 2.4));
}

/** Pick visual link style: solid out/in when a folder is selected, else cycle or directional flow gradient. */
function styleForLink(
  link: FolderLink,
  selectedFolder: FolderPath | null,
  showCycles: boolean,
): LinkStyle {
  if (selectedFolder !== null) {
    if (link.from === selectedFolder) return "out";
    if (link.to === selectedFolder) return "in";
  }
  if (showCycles && link.inCycle) return "cycle";
  return "flow";
}

/** True when any changed folder is equal to or nested inside `folder`. */
function folderWasChanged(folder: FolderPath, changedFolders: FolderPath[]): boolean {
  if (folder === ".") return changedFolders.includes(".");
  return changedFolders.some((c) => c === folder || c.startsWith(folder + "/"));
}

/** Compute shortened line endpoints so arrowheads land cleanly on the target circle border. */
function linkEndpoints(d: GraphLink) {
  const src = d.source as GraphNode;
  const tgt = d.target as GraphNode;
  const sx = src.x ?? 0;
  const sy = src.y ?? 0;
  const tx = tgt.x ?? 0;
  const ty = tgt.y ?? 0;
  const dist = Math.hypot(tx - sx, ty - sy) || 1;
  const startPad = src.radius + 2;
  const endPad = tgt.radius + 5;
  if (dist <= startPad + endPad) return { x1: sx, y1: sy, x2: tx, y2: ty };
  const ux = (tx - sx) / dist;
  const uy = (ty - sy) / dist;
  return {
    x1: sx + ux * startPad,
    y1: sy + uy * startPad,
    x2: tx - ux * endPad,
    y2: ty - uy * endPad,
  };
}

/** Write line/gradient endpoints directly without allocating a D3 selection. */
function setLineCoords(
  el: SVGLineElement | SVGLinearGradientElement,
  p: { x1: number; y1: number; x2: number; y2: number },
): void {
  el.setAttribute("x1", String(p.x1));
  el.setAttribute("y1", String(p.y1));
  el.setAttribute("x2", String(p.x2));
  el.setAttribute("y2", String(p.y2));
}

/** Apply solid or gradient directional styling to one graph link element. */
function applyLinkStyle(el: SVGLineElement, style: LinkStyle, gradId: string, dimmed: boolean): void {
  const dimClass = dimmed ? " dimmed" : "";
  el.setAttribute("class", `arrow ${style} graph-link${dimClass}`);
  if (style === "flow") {
    el.setAttribute("stroke", `url(#${gradId})`);
    el.setAttribute("marker-end", "url(#arrow-in)");
  } else {
    el.removeAttribute("stroke");
    el.setAttribute("marker-end", `url(#arrow-${style})`);
  }
}

/**
 * Draw an interactive D3 Force-Directed Graph of folders and dependencies at `state.depth`.
 * Links stay straight (bundling is treemap-only) and use teal (outgoing) -> violet (incoming)
 * gradients in overview, switching to solid teal/violet on folder hover or click.
 */
export function drawGraph(container: HTMLElement, state: State): void {
  stopGraph(container);

  const step = currentStep(state);
  const level = currentLevel(state);
  if (!state.review || !step || !level) {
    placeholder(container, "Force-Directed Graph", "Pick a repository and click Review change.");
    return;
  }

  const width = Math.max(300, container.clientWidth);
  const height = Math.max(240, container.clientHeight);
  const offence = offenceByFolder(level, state.minSteepness);
  const selectedFolder = state.selection?.kind === "folder" ? state.selection.folder : null;
  const selectedLink = state.selection?.kind === "link" ? state.selection : null;

  let restoredCount = 0;
  const nodes: GraphNode[] = Object.entries(level.folders).map(([folder, metrics]) => {
    const prev = savedPositions.get(folder);
    if (prev) restoredCount += 1;
    return {
      id: folder,
      label: nodeLabel(folder),
      files: metrics.files,
      radius: radiusForFiles(metrics.files),
      instability: metrics.instability,
      afferent: metrics.afferent,
      efferent: metrics.efferent,
      internalImports: metrics.internalImports,
      relationalCohesion: metrics.relationalCohesion,
      semanticCohesion: metrics.semanticCohesion,
      isolatedFiles: metrics.isolatedFiles,
      cycleNote:
        state.showCycles && metrics.cycleId !== null && level.cycles[metrics.cycleId]
          ? `\nCycle (ADP): ${level.cycles[metrics.cycleId].join(", ")}`
          : "",
      fill: fillForSelection(
        folder,
        metrics,
        state.colourBy,
        state.colourBySecond,
        offence,
        state.cohesionThreshold,
      ),
      changed: folderWasChanged(folder, step.foldersChangedSinceStart),
      inCycle: state.showCycles && metrics.cycleId !== null,
      selected: selectedFolder === folder,
      bivariateNote:
        state.colourBySecond !== null && state.colourBySecond !== state.colourBy
          ? `\n${describeBivariate(folder, metrics, state.colourBy, state.colourBySecond, offence, state.cohesionThreshold)}`
          : "",
      x: prev ? prev.x : width / 2,
      y: prev ? prev.y : height / 2,
    };
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const visibleLinks =
    !state.showArrows && !selectedFolder && !selectedLink
      ? []
      : level.links.filter((link) => {
          if (!nodeIds.has(link.from) || !nodeIds.has(link.to)) return false;
          if (selectedLink) return link.from === selectedLink.from && link.to === selectedLink.to;
          if (selectedFolder) return link.from === selectedFolder || link.to === selectedFolder;
          if (state.minSteepness > 0) {
            return link.steepness >= state.minSteepness - ROUNDING_NOISE;
          }
          return true;
        });

  const links: GraphLink[] = visibleLinks.map((link, i) => ({
    source: link.from,
    target: link.to,
    link,
    style: styleForLink(link, selectedFolder, state.showCycles),
    gradId: `fg-grad-${i}`,
  }));

  const maxImports = Math.max(1, ...links.map((l) => l.link.imports));

  container.replaceChildren();
  const svg = d3
    .select(container)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .on("click", () => setState({ selection: null }));

  svg.node()?.append(arrowDefs());

  // Ensure #hatch exists even when viewing Force-Directed Graph solo.
  const hatchPattern = svg
    .append("defs")
    .append("pattern")
    .attr("id", "hatch")
    .attr("width", 6)
    .attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)");
  hatchPattern.append("rect").attr("width", 6).attr("height", 6).attr("fill", COLOUR.surface);
  hatchPattern
    .append("line")
    .attr("x1", 0)
    .attr("y1", 0)
    .attr("x2", 0)
    .attr("y2", 6)
    .attr("stroke", COLOUR.muted)
    .attr("stroke-opacity", 0.35)
    .attr("stroke-width", 2);

  const zoomLayer = svg.append("g");
  svg.call(
    d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 4])
      .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        zoomLayer.attr("transform", event.transform.toString());
      }),
  );

  // Per-link directional gradients in zoomLayer coordinate space so zoom/pan keeps them aligned.
  const gradDefs = zoomLayer.append("defs");
  const grads = gradDefs
    .selectAll<SVGLinearGradientElement, GraphLink>("linearGradient")
    .data(links)
    .join("linearGradient")
    .attr("id", (d) => d.gradId)
    .attr("gradientUnits", "userSpaceOnUse");

  grads.append("stop").attr("offset", "0%").attr("stop-color", COLOUR.crimson);
  grads.append("stop").attr("offset", "100%").attr("stop-color", COLOUR.green);

  // Links layer
  const linkGroup = zoomLayer.append("g").attr("class", "graph-links");
  const linkLines = linkGroup
    .selectAll<SVGLineElement, GraphLink>("line.graph-link")
    .data(links)
    .join("line")
    .attr("stroke-width", (d) => 1.25 + (d.link.imports / maxImports) * 4);

  const linkHits = linkGroup
    .selectAll<SVGLineElement, GraphLink>("line.arrow-hit")
    .data(links)
    .join("line")
    .attr("class", "arrow-hit")
    .on("click", (event: MouseEvent, d: GraphLink) => {
      event.stopPropagation();
      setState({ selection: { kind: "link", from: d.link.from, to: d.link.to } });
    });

  linkHits
    .append("title")
    .text(
      (d) =>
        `${d.link.from} -> ${d.link.to}\n` +
        `${d.link.imports} file imports` +
        (d.link.importsAdded > 0 ? ` (+${d.link.importsAdded} in PR)` : "") +
        `\nsteepness ${d.link.steepness.toFixed(2)}`,
    );

  const lineEls = linkLines.nodes();
  const hitEls = linkHits.nodes();
  const gradEls = grads.nodes();

  for (let i = 0; i < links.length; i++) {
    applyLinkStyle(lineEls[i], links[i].style, links[i].gradId, false);
  }

  const highlightNode = (folderId: FolderPath | null): void => {
    if (folderId === null) {
      for (let i = 0; i < links.length; i++) {
        applyLinkStyle(lineEls[i], links[i].style, links[i].gradId, false);
      }
      return;
    }
    for (let i = 0; i < links.length; i++) {
      const link = links[i].link;
      if (link.from === folderId) {
        applyLinkStyle(lineEls[i], "out", links[i].gradId, false);
      } else if (link.to === folderId) {
        applyLinkStyle(lineEls[i], "in", links[i].gradId, false);
      } else {
        applyLinkStyle(lineEls[i], links[i].style, links[i].gradId, true);
      }
    }
  };

  // Nodes layer
  const nodeGroups = zoomLayer
    .append("g")
    .attr("class", "graph-nodes")
    .selectAll<SVGGElement, GraphNode>("g")
    .data(nodes, (d) => d.id)
    .join("g")
    .style("cursor", "grab")
    .on("mouseenter", (_event: MouseEvent, d: GraphNode) => {
      if (selectedFolder === null && selectedLink === null) highlightNode(d.id);
    })
    .on("mouseleave", () => {
      if (selectedFolder === null && selectedLink === null) highlightNode(null);
    })
    .on("click", (event: MouseEvent, d: GraphNode) => {
      event.stopPropagation();
      setState({ selection: { kind: "folder", folder: d.id } });
    });

  nodeGroups
    .append("circle")
    .attr("r", (d) => d.radius)
    .attr("fill", (d) => d.fill)
    .attr("stroke", (d) =>
      d.selected ? "#ffffff" : d.inCycle ? COLOUR.amber : d.changed ? COLOUR.blue : "#4a515c",
    )
    .attr("stroke-width", (d) => (d.selected ? 2.5 : d.changed || d.inCycle ? 2 : 1.2))
    .attr("stroke-dasharray", (d) => (d.inCycle && !d.selected ? "4 3" : null));

  nodeGroups
    .append("text")
    .attr("class", "graph-label")
    .attr("x", (d) => d.radius + 5)
    .attr("y", 4)
    .text((d) => d.label);

  nodeGroups
    .append("title")
    .text(
      (d) =>
        `${d.id}\n${d.files} files\nI = ${d.instability.toFixed(2)} (Ca=${d.afferent}, Ce=${d.efferent})\nH = ${d.relationalCohesion.toFixed(2)} (R=${d.internalImports}, N=${d.files}${d.isolatedFiles !== undefined ? `, ${d.isolatedFiles} isolated` : ""})\nSemantic = ${d.semanticCohesion === null ? "n/a" : d.semanticCohesion.toFixed(2)}${d.cycleNote}${d.bivariateNote}`,
    );

  // Force simulation: forceX + forceY keep disconnected folders inside the viewport.
  const simulation = d3
    .forceSimulation<GraphNode>(nodes)
    .alphaDecay(0.05)
    .force(
      "link",
      d3
        .forceLink<GraphNode, GraphLink>(links)
        .id((d) => d.id)
        .distance(100),
    )
    .force("charge", d3.forceManyBody<GraphNode>().strength(-260))
    .force("x", d3.forceX<GraphNode>(width / 2).strength(0.06))
    .force("y", d3.forceY<GraphNode>(height / 2).strength(0.06))
    .force("collide", d3.forceCollide<GraphNode>((d) => d.radius + 8));

  activeSimulations.set(container, simulation);

  const nodeEls = nodeGroups.nodes();

  const paintPositions = (): void => {
    for (let i = 0; i < links.length; i++) {
      const p = linkEndpoints(links[i]);
      setLineCoords(lineEls[i], p);
      setLineCoords(hitEls[i], p);
      setLineCoords(gradEls[i], p);
    }
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const x = n.x ?? 0;
      const y = n.y ?? 0;
      nodeEls[i].setAttribute("transform", `translate(${x},${y})`);
      savedPositions.set(n.id, { x, y });
    }
  };

  // Pre-settle synchronously so opening or toggling views renders smoothly right away.
  const preTicks = restoredCount === nodes.length ? 15 : 80;
  simulation.stop();
  for (let i = 0; i < preTicks; i++) simulation.tick();
  paintPositions();

  // Only keep ticking live when dragging or gently finishing layout.
  simulation.alpha(restoredCount === nodes.length ? 0.08 : 0.25).on("tick", paintPositions).restart();

  const drag = d3
    .drag<SVGGElement, GraphNode>()
    .on("start", (event: d3.D3DragEvent<SVGGElement, GraphNode, GraphNode>, d) => {
      if (!event.active) simulation.alphaTarget(0.3).restart();
      d.fx = d.x;
      d.fy = d.y;
    })
    .on("drag", (event: d3.D3DragEvent<SVGGElement, GraphNode, GraphNode>, d) => {
      d.fx = event.x;
      d.fy = event.y;
    })
    .on("end", (event: d3.D3DragEvent<SVGGElement, GraphNode, GraphNode>, d) => {
      if (!event.active) simulation.alphaTarget(0);
      d.fx = null;
      d.fy = null;
    });

  nodeGroups.call(drag);
}
