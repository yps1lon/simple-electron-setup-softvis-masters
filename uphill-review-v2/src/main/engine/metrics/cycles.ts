import type { FolderPath } from "../../../shared/types";
import { todo } from "../todo";

/**
 * ADP (acyclic dependencies principle): are there loops?
 *
 * Folders at one depth are nodes, folder links are directed edges. A loop is
 * a strongly connected component (SCC) with two or more folders: every
 * folder in it can reach every other by following imports.
 *
 * Use Tarjan's algorithm (one depth-first pass, O(folders + links)):
 *   each node gets an index (visit order) and a lowlink (smallest index
 *   reachable); keep a stack of visited nodes; when a node's lowlink equals
 *   its index, pop the stack down to it: that is one SCC.
 * Write it iteratively or watch the recursion depth on big repos.
 *
 * Return only SCCs with 2+ folders, each sorted, the list sorted by its
 * first folder, so cycle ids are stable between runs.
 */

export function findCycles(
  folders: FolderPath[],
  links: { from: FolderPath; to: FolderPath }[],
): FolderPath[][] {
  return todo("findCycles", folders, links);
}
