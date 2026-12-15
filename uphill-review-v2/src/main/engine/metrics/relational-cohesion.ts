import type { FileEdge, FolderPath } from "../../../shared/types";
import { todo } from "../todo";

/**
 * H: is the folder wired together?
 *
 * Relational cohesion H = (R + 1) / N, at one depth:
 *   R = file-to-file imports where both files are in the folder (one per file pair)
 *   N = files in the folder
 * The +1 keeps a single file at H = 1. Higher is more wired together.
 * A folder of N files that import nothing of each other has H = 1/N.
 *
 * Usually credited to Martin (2003), but the literature index notes only
 * secondary sources say so; check the book before citing it. Martin works
 * with classes, this uses files, the same unit as I.
 * Range often quoted as healthy: 1.5 to 4.0 (also secondary).
 */

export interface RelationalCohesionOfFolder {
  internalImports: number;
  relationalCohesion: number;
}

export function relationalCohesionByFolder(
  files: string[],
  edges: FileEdge[],
  depth: number,
): Map<FolderPath, RelationalCohesionOfFolder> {
  return todo("relationalCohesionByFolder", files, edges, depth);
}
