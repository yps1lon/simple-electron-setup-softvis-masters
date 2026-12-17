import * as d3 from "d3";
import type { FolderLink, FolderPath } from "../../../shared/types";
import { badness, COLOUR, fillFor, offenceByFolder } from "../colour";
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
  fill: string;
  changed: boolean;
  inCycle: boolean;
  selected: boolean;
}

type LinkStyle = "out" | "in" | "cycle" | "uphill" | "plain";

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
  source: string | GraphNode;
  target: string | GraphNode;
  link: FolderLink;
  style: LinkStyle;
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

/** Pick visual link colour class matching arrows.ts semantics. */
function styleForLink(
  link: FolderLink,
  minSteepness: number,
  selectedFolder: FolderPath | null,
  showCycles: boolean,
): LinkStyle {
  if (selectedFolder !== null) {
    if (link.from === selectedFolder) return "out";
    if (link.to === selectedFolder) return "in";
  }
  if (showCycles && link.inCycle) return "cycle";
  if (link.steepness > ROUNDING_NOISE && link.steepness >= minSteepness - ROUNDING_NOISE) {
    return "uphill";
  }
  return "plain";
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

/** Write coordinates directly to an SVG <line> without allocating a D3 selection. */
function setLineCoords(el: SVGLineElement, p: { x1: number; y1: number; x2: number; y2: number }): void {
  el.setAttribute("x1", String(p.x1));
  el.setAttribute("y1", String(p.y1));
  el.setAttribute("x2", String(p.x2));
  el.setAttribute("y2", String(p.y2));
}

/**
 * Draw an interactive D3 Force-Directed Graph of folders and dependencies at `state.depth`.
 * Pattern based on Observable @d3/force-directed-graph-component (forceLink + forceManyBody + forceX/forceY).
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
      fill: fillFor(badness(folder, metrics, state.colourBy, offence)),
      changed: folderWasChanged(folder, step.foldersChangedSinceStart),
      inCycle: state.showCycles && metrics.cycleId !== null,
      selected: selectedFolder === folder,
      x: prev ? prev.x : width / 2,
      y: prev ? prev.y : height / 2,
    };
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const visibleLinks = level.links.filter((link) => {
    if (!nodeIds.has(link.from) || !nodeIds.has(link.to)) return false;
    if (selectedLink) return link.from === selectedLink.from && link.to === selectedLink.to;
    if (selectedFolder) return link.from === selectedFolder || link.to === selectedFolder;
    if (state.minSteepness > 0) {
      return link.steepness >= state.minSteepness - ROUNDING_NOISE;
    }
    return true;
  });

  const links: GraphLink[] = visibleLinks.map((link) => ({
    source: link.from,
    target: link.to,
    link,
    style: styleForLink(link, state.minSteepness, selectedFolder, state.showCycles),
  }));

  const maxImports = Math.max(1, ...links.map((l) => l.link.imports));

  container.replaceChildren();
  const svg = d3
    .select(container)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .on("click", () => setState({ selection: null }));

  svg.node()?.append(arrowDefs());

  const zoomLayer = svg.append("g");
  svg.call(
    d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 4])
      .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        zoomLayer.attr("transform", event.transform.toString());
      }),
  );

  // Links layer
  const linkGroup = zoomLayer.append("g").attr("class", "graph-links");
  const linkLines = linkGroup
    .selectAll<SVGLineElement, GraphLink>("line.graph-link")
    .data(links)
    .join("line")
    .attr("class", (d) => `arrow ${d.style} graph-link`)
    .attr("stroke-width", (d) => 1.25 + (d.link.imports / maxImports) * 4)
    .attr("marker-end", (d) => `url(#arrow-${d.style})`);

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

  // Nodes layer
  const nodeGroups = zoomLayer
    .append("g")
    .attr("class", "graph-nodes")
    .selectAll<SVGGElement, GraphNode>("g")
    .data(nodes, (d) => d.id)
    .join("g")
    .style("cursor", "grab")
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
        `${d.id}\n${d.files} files\nI = ${d.instability.toFixed(2)} (Ca=${d.afferent}, Ce=${d.efferent})`,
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

  // Cache raw DOM elements once so ticks use direct setAttribute with zero per-frame allocations.
  const lineEls = linkLines.nodes();
  const hitEls = linkHits.nodes();
  const nodeEls = nodeGroups.nodes();

  const paintPositions = (): void => {
    for (let i = 0; i < links.length; i++) {
      const p = linkEndpoints(links[i]);
      setLineCoords(lineEls[i], p);
      setLineCoords(hitEls[i], p);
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
