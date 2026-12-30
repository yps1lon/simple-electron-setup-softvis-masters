import type { FolderPath } from "../../../shared/types";
import { folderAt } from "../folders";

/** File -> term -> TF-IDF weight; each vector scaled to unit length (L2 norm = 1). */
export type FileVectors = Map<string, Map<string, number>>;

/**
 * Compute unit-length TF-IDF name vectors per file from extracted identifier terms.
 * Uses smoothed IDF: `log((D + 1) / (df + 1)) + 1` so terms shared by every file
 * in a small repository still carry positive weight instead of collapsing to 0.
 */
export function fileVectors(termsByFile: Record<string, string[]>): FileVectors {
  const nonEmpty: Array<[string, string[]]> = [];
  const docFreq = new Map<string, number>();

  for (const [file, terms] of Object.entries(termsByFile)) {
    if (terms.length === 0) continue;
    nonEmpty.push([file, terms]);
    const seen = new Set<string>();
    for (const term of terms) {
      if (seen.has(term)) continue;
      seen.add(term);
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const docCount = nonEmpty.length;
  const result: FileVectors = new Map();
  if (docCount === 0) return result;

  for (const [file, terms] of nonEmpty) {
    const termFreq = new Map<string, number>();
    for (const term of terms) {
      termFreq.set(term, (termFreq.get(term) ?? 0) + 1);
    }

    const weighted = new Map<string, number>();
    let normSq = 0;
    for (const [term, tf] of termFreq) {
      const df = docFreq.get(term) ?? 1;
      const idf = Math.log((docCount + 1) / (df + 1)) + 1;
      const w = tf * idf;
      weighted.set(term, w);
      normSq += w * w;
    }

    const norm = Math.sqrt(normSq);
    if (norm === 0) continue;

    const unit = new Map<string, number>();
    for (const [term, w] of weighted) {
      unit.set(term, w / norm);
    }
    result.set(file, unit);
  }

  return result;
}

/**
 * Mean pairwise cosine similarity (ConCoh, Candela et al. 2016) of TF-IDF name
 * vectors inside each folder at `depth`, in 0..1 (or null when fewer than 2 files
 * in the folder have extracted terms).
 *
 * Uses the algebraic identity for unit vectors u_1..u_k with sum S = sum(u_i):
 *   sum_{i != j} (u_i . u_j) = ||S||^2 - k
 * so exact mean pairwise cosine is (||S||^2 - k) / (k * (k - 1)) in linear time.
 */
export function semanticCohesionByFolder(
  vectors: FileVectors,
  files: string[],
  depth: number,
): Map<FolderPath, number | null> {
  const folderVectors = new Map<FolderPath, Array<Map<string, number>>>();

  for (const file of files) {
    const folder = folderAt(file, depth);
    let list = folderVectors.get(folder);
    if (!list) {
      list = [];
      folderVectors.set(folder, list);
    }
    const vec = vectors.get(file);
    if (vec && vec.size > 0) {
      list.push(vec);
    }
  }

  const result = new Map<FolderPath, number | null>();
  for (const [folder, present] of folderVectors) {
    const k = present.length;
    if (k < 2) {
      result.set(folder, null);
      continue;
    }

    const sumVec = new Map<string, number>();
    for (const vec of present) {
      for (const [term, w] of vec) {
        sumVec.set(term, (sumVec.get(term) ?? 0) + w);
      }
    }

    let sumNormSq = 0;
    for (const v of sumVec.values()) {
      sumNormSq += v * v;
    }

    const raw = (sumNormSq - k) / (k * (k - 1));
    result.set(folder, Math.max(0, Math.min(1, raw)));
  }

  return result;
}
