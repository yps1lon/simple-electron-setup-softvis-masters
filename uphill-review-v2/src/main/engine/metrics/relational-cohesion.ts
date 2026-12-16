import type { FileEdge, FolderPath } from "../../../shared/types";
import { folderAt } from "../folders";

/** Relational cohesion metrics for one folder at a given depth. */
export interface RelationalCohesionOfFolder {
  internalImports: number;
  relationalCohesion: number;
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
  // TODO(me): Count same-folder file pairs (R) and files (N), then compute (R + 1) / N.
  void edges;
  const result = new Map<FolderPath, RelationalCohesionOfFolder>();
  for (const file of files) {
    const folder = folderAt(file, depth);
    if (!result.has(folder)) {
      result.set(folder, { internalImports: 0, relationalCohesion: 0 });
    }
  }
  return result;
}
