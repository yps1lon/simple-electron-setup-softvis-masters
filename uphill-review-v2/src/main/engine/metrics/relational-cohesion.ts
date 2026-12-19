import type { FileEdge, FolderPath } from "../../../shared/types";
import { folderAt, linkKey } from "../folders";

/** Relational cohesion metrics for one folder at a given depth. */
export interface RelationalCohesionOfFolder {
  internalImports: number;
  relationalCohesion: number;
}

interface FolderTracker {
  files: number;
  filetofileImport: Set<string>;
}

/**
 * Relational cohesion H = (R + 1) / N per folder at `depth`.
 * MVP stub: returns 0 so Instability views run end-to-end; implement H later.
 */
export function relationalCohesionByFolder(
  files: string[],
  edges: FileEdge[],
  depth: number,
): Map<FolderPath, RelationalCohesionOfFolder> {
  const trackers = new Map<FolderPath, FolderTracker>();

  const getTracker = (folder: FolderPath): FolderTracker => {
    let entry = trackers.get(folder);
    if (!entry) {
      entry = { files: 0, filetofileImport: new Set()}
      trackers.set(folder, entry)
    }
    return entry;
  }
  // TODO(me): Count same-folder file pairs (R) and files (N), then compute (R + 1) / N.

  for(const file of files) {
    getTracker(folderAt(file,depth)).files += 1;
  }

  for (const edge of edges){
    const fromFolder = folderAt(edge.from, depth);
    const toFolder = folderAt(edge.to,depth);
    if(fromFolder !== toFolder || edge.from === edge.to) continue;
    const key = linkKey((edge.from), (edge.to))
    getTracker(fromFolder).filetofileImport.add(key)
  }

  const result = new Map<FolderPath,RelationalCohesionOfFolder>();

  for(const [folder,tracker] of trackers) {
    const fileCount = tracker.files
    const internalImports = tracker.filetofileImport.size;
    const total = (internalImports + 1)
    const RelationalCohesionValue = fileCount === 0 ? 0 : total / fileCount;

    result.set(folder, {
      internalImports: internalImports,
      relationalCohesion: RelationalCohesionValue
    })
  }
  return result
}
