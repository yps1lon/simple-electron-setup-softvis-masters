import type { State } from "../state";
import { placeholder } from "./placeholder";

/**
 * The matrix (DSM): every folder link at the current depth and step.
 * Old file to read first: uphill-review/src/renderer/matrix.js
 *
 * Encoding:
 * - rows and columns: the same folders, sorted by instability, stablest
 *   first. Row imports column. Because columns to the right are less stable,
 *   every uphill link lands ABOVE the diagonal; below it means downhill.
 * - cell shade = imports (log scale); red when steepness >= slider
 * - amber outline = link inside a cycle (ADP); a cycle shows up as a block of
 *   cells on both sides of the diagonal
 * - small blue dot = imports added by this PR
 * - row header strip: a tiny bar per metric (I, H, semantic) for that folder
 * - click a cell -> setState({ selection: { kind: "link", from, to } });
 *   click a header -> folder selection. Highlight the selected row and column.
 *
 * Draw with d3 into an <svg>, or a <canvas> if Outline at the deepest depth
 * (hundreds of folders) gets slow.
 */
export function drawMatrix(container: HTMLElement, state: State): void {
  void state;
  placeholder(container, "Matrix", "drawMatrix in src/renderer/src/views/matrix.ts");
}
