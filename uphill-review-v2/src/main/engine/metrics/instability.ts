import type { FileEdge, FolderPath } from "../../../shared/types";
import { folderAt } from "../folders";

/** Instability metrics for one folder at a given depth. */
export interface InstabilityOfFolder {
  files: number;
  afferent: number;
  efferent: number;
  instability: number;
}

interface FolderTracker {
  files: number;
  /** Unique files outside the folder that import into it (Ca). */
  afferentFiles: Set<string>;
  /** Unique files inside the folder that import outside it (Ce). */
  efferentFiles: Set<string>;
}

/**
 * Compute Robert C. Martin's Instability metric I = Ce / (Ca + Ce) per folder at `depth`.
 * Counted in unique files (not raw import statements); same-folder imports are ignored.
 */
export function instabilityByFolder(
  files: string[],
  edges: FileEdge[],
  depth: number,
): Map<FolderPath, InstabilityOfFolder> {
  const trackers = new Map<FolderPath, FolderTracker>();

  const getTracker = (folder: FolderPath): FolderTracker => {
    let entry = trackers.get(folder);
    if (!entry) {
      entry = { files: 0, afferentFiles: new Set(), efferentFiles: new Set() };
      trackers.set(folder, entry);
    }
    return entry;
  };

  // 1. Register every folder and count its files (so isolated folders still appear).
  for (const file of files) {
    getTracker(folderAt(file, depth)).files += 1;
  }

  // 2. Record cross-folder imports once per importing file.
  for (const edge of edges) {
    const fromFolder = folderAt(edge.from, depth);
    const toFolder = folderAt(edge.to, depth);
    if (fromFolder === toFolder) continue;

    getTracker(fromFolder).efferentFiles.add(edge.from);
    getTracker(toFolder).afferentFiles.add(edge.from);
  }

  // 3. Compute I = Ce / (Ca + Ce), defaulting to 0 when nothing crosses the border.
  const result = new Map<FolderPath, InstabilityOfFolder>();
  for (const [folder, tracker] of trackers) {
    const afferent = tracker.afferentFiles.size;
    const efferent = tracker.efferentFiles.size;
    const total = afferent + efferent;
    const instability = total === 0 ? 0 : efferent / total;

    result.set(folder, {
      files: tracker.files,
      afferent,
      efferent,
      instability,
    });
  }

  return result;
}
