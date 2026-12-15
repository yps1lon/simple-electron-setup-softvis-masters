import type { State } from "../state";
import { placeholder } from "./placeholder";

/**
 * The cascaded treemap: the whole codebase, nested folders stacked inside
 * their parents. Old file to read first: uphill-review/src/renderer/offender-map.js
 * (987 lines; most of it is labels and arrows, the layout itself is short).
 *
 * Encoding:
 * - area     = files (layout from review.layoutFolders, ONCE per review, so
 *              rectangles stay put while stepping through commits)
 * - fill     = badness(...) from colour.ts at the current depth
 * - outline  = blue: folder changed in this PR; amber dashed: folder in a cycle
 * - arrows   = see arrows.ts. After the rectangles are drawn: turn each laid-out
 *              node into a Box, then
 *                all   = everyArrow(boxes, step, boxFor, state.minSteepness)
 *                shown = chooseArrowsToShow(all, { ... from state.selection })
 *                svg.append(arrowDefs()); drawArrows(arrowLayer, shown, ...)
 *              The arrow layer is a <g> appended AFTER the rectangles, so it
 *              sits on top. boxFor(folder, depth) looks a box up in a Map
 *              keyed by folder: build it once per draw.
 * - click a folder -> setState({ selection: { kind: "folder", folder } }):
 *   keep only its arrows (blue out, red in) and open it in the panel
 *
 * Layout recipe with d3:
 *   const root = d3.stratify<{ folder, files }>()
 *     .id(d => d.folder).parentId(d => parentOf(d.folder))(rowsWithEveryAncestor)
 *     .sum(d => d.files)
 *     .sort((a, b) => b.value! - a.value!);
 *   d3.treemap().size([w, h]).paddingTop(18).paddingInner(2).paddingOuter(3)
 *     .tile(d3.treemapSquarify)(root);
 * paddingTop makes room for each folder's label, which is what gives the
 * cascade. Add every missing ancestor ("src", "src/core") as a row with 0
 * files before stratify, or it throws.
 *
 * Draw with plain d3 selections into an <svg>. Return nothing; the shell
 * calls this again on every state change.
 */
export function drawTreemap(container: HTMLElement, state: State): void {
  void state;
  placeholder(container, "Treemap", "drawTreemap in src/renderer/src/views/treemap.ts");
}
