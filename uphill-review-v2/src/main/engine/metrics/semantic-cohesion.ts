import type { FolderPath } from "../../../shared/types";
import { todo } from "../todo";

/**
 * Semantic cohesion: is the folder about one thing? Source: names in the code.
 *
 * Two steps.
 *
 * 1. fileVectors, once per snapshot. Each file is a bag of its terms
 *    (Snapshot.termsByFile). Weight each term with TF-IDF over ALL files:
 *      tf  = times the term is in the file / terms in the file
 *      idf = log(files / files containing the term)
 *    IDF is what dampens words every file uses ("index", "props", "value"),
 *    so they stop making unrelated files look similar. Then scale each vector
 *    to length 1, so a cosine is just a dot product.
 *
 * 2. semanticCohesionByFolder, per depth. For each folder:
 *      centroid = average of its files' vectors
 *      score    = mean over its files of cosine(file, centroid)
 *    0..1; 1 means every file talks about the same things.
 *    Null when fewer than two files have any terms.
 *    Comparing each file to the centroid is O(n); all pairs would be O(n^2).
 *
 * Check the results by hand on a few folders: a "utils" folder should score
 * low, a feature folder like "checkout" high.
 */

/** File -> term -> weight; every vector has length 1. */
export type FileVectors = Map<string, Map<string, number>>;

export function fileVectors(termsByFile: Record<string, string[]>): FileVectors {
  return todo("fileVectors", termsByFile);
}

export function semanticCohesionByFolder(
  vectors: FileVectors,
  files: string[],
  depth: number,
): Map<FolderPath, number | null> {
  return todo("semanticCohesionByFolder", vectors, files, depth);
}
