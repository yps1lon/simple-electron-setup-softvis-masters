import type { FolderPath, Level, Snapshot } from "../../shared/types";
import type { FileVectors } from "./metrics/semantic-cohesion";
import { todo } from "./todo";

/**
 * One Level: every folder's four metrics and every link, at one depth, for
 * one snapshot. Puts the metric files together.
 * Old file to read first: measureEveryLevel in uphill-review/src/engine/offender-map.ts
 *
 * Steps:
 * 1. instabilityByFolder, relationalCohesionByFolder, semanticCohesionByFolder
 * 2. links: group edges by (folderAt(from), folderAt(to)), skip same-folder;
 *    imports = count, examples = first five
 * 3. steepness = I(to) - I(from); steepnessAtStart and importsAdded from `start`
 * 4. findCycles on the links; set cycleId on folders and inCycle on links
 * 5. sort links steepest first
 */

/** What step 0 looked like, so later steps can say what the PR changed. */
export interface StartingPoint {
  /** Depth -> linkKey -> steepness at step 0. */
  steepnessByDepth: Map<number, Map<string, number>>;
  /** Every file import at step 0, as from + "\0" + to. */
  fileImports: Set<string>;
}

export function measureLevel(
  snapshot: Snapshot,
  vectors: FileVectors,
  depth: number,
  start: StartingPoint | null,
): Level {
  return todo("measureLevel", snapshot, vectors, depth, start);
}

/** Read step 0 once at every depth to build the StartingPoint. */
export function rememberStart(snapshot: Snapshot, deepestDepth: number): StartingPoint {
  return todo("rememberStart", snapshot, deepestDepth);
}

/** Folders holding source files that changed: what the treemap outlines in blue. */
export function foldersOfChangedFiles(changed: string[]): FolderPath[] {
  return todo("foldersOfChangedFiles", changed);
}
