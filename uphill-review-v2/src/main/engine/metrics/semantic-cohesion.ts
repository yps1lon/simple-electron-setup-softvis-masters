import type { FolderPath } from "../../../shared/types";
import { folderAt } from "../folders";

/** File -> term -> TF-IDF weight; each vector scaled to unit length. */
export type FileVectors = Map<string, Map<string, number>>;

/**
 * Compute unit-length TF-IDF name vectors per file.
 * MVP stub: returns an empty Map so Instability views run end-to-end.
 */
export function fileVectors(termsByFile: Record<string, string[]>): FileVectors {
  // TODO(me): Compute TF-IDF weights over termsByFile and normalize each file vector to length 1.
  void termsByFile;
  return new Map();
}

/**
 * Mean cosine similarity of each file's TF-IDF vector to its folder centroid (0..1, or null).
 * MVP stub: returns null per folder so Instability views run end-to-end.
 */
export function semanticCohesionByFolder(
  vectors: FileVectors,
  files: string[],
  depth: number,
): Map<FolderPath, number | null> {
  // TODO(me): Average file vectors per folder (centroid) and return mean dot product.
  void vectors;
  const result = new Map<FolderPath, number | null>();
  for (const file of files) {
    result.set(folderAt(file, depth), null);
  }
  return result;
}
 