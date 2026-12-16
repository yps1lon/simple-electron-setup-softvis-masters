import type { FolderPath } from "../../../shared/types";

/**
 * Find dependency cycles (strongly connected components of 2+ folders).
 * MVP stub: returns [] so Instability views run end-to-end; implement Tarjan SCC later.
 */
export function findCycles(
  folders: FolderPath[],
  links: { from: FolderPath; to: FolderPath }[],
): FolderPath[][] {
  // TODO(me): Run Tarjan's SCC (or graphology-components) and return sorted SCCs of size >= 2.
  void folders;
  void links;
  return [];
}
