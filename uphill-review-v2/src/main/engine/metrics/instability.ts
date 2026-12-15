import type { FileEdge, FolderPath } from "../../../shared/types";
import { todo } from "../todo";

/**
 * I: which way should dependencies point?
 * Old file to read first: uphill-review/src/engine/stability.ts (folderStability)
 *
 * Counted in FILES, at one depth (use folderAt(file, depth)):
 *   Ca (afferent) = files OUTSIDE the folder that import something inside it
 *   Ce (efferent) = files INSIDE the folder that import something outside it
 *   I = Ce / (Ca + Ce), and 0 when Ca + Ce is 0
 * Count each file once per folder (a Set per folder), not once per import.
 * Imports inside one folder do not count for either.
 */

export interface InstabilityOfFolder {
  files: number;
  afferent: number;
  efferent: number;
  instability: number;
}

export function instabilityByFolder(
  files: string[],
  edges: FileEdge[],
  depth: number,
): Map<FolderPath, InstabilityOfFolder> {
  return todo("instabilityByFolder", files, edges, depth);
}
