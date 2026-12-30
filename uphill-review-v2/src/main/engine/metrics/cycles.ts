import type { FolderPath } from "../../../shared/types";

/**
 * Cycles at one depth: folders are nodes, folder links are directed edges.
 * A cycle is a strongly connected component of two or more folders, found
 * with Tarjan's algorithm (one depth-first pass). A folder that only
 * imports itself is not a cycle.
 *
 * Each component is sorted, and the list is sorted by its first folder, so
 * cycle ids stay the same between runs. The walk is iterative so a large
 * repository does not blow the call stack.
 */
export function findCycles(
  folders: FolderPath[],
  links: { from: FolderPath; to: FolderPath }[],
): FolderPath[][] {
  const adjacent = new Map<FolderPath, FolderPath[]>();
  for (const folder of folders) adjacent.set(folder, []);
  for (const link of links) {
    if (!adjacent.has(link.from)) adjacent.set(link.from, []);
    if (!adjacent.has(link.to)) adjacent.set(link.to, []);
    adjacent.get(link.from)!.push(link.to);
  }

  let nextIndex = 0;
  const stack: FolderPath[] = [];
  const onStack = new Set<FolderPath>();
  const indexOf = new Map<FolderPath, number>();
  const lowlinkOf = new Map<FolderPath, number>();
  const cycles: FolderPath[][] = [];

  const visit = (start: FolderPath): void => {
    const frames: { folder: FolderPath; neighbour: number }[] = [];
    const enter = (folder: FolderPath) => {
      indexOf.set(folder, nextIndex);
      lowlinkOf.set(folder, nextIndex);
      nextIndex += 1;
      stack.push(folder);
      onStack.add(folder);
      frames.push({ folder, neighbour: 0 });
    };
    enter(start);

    while (frames.length > 0) {
      const frame = frames[frames.length - 1]!;
      const neighbours = adjacent.get(frame.folder) ?? [];
      if (frame.neighbour < neighbours.length) {
        const next = neighbours[frame.neighbour]!;
        frame.neighbour += 1;
        if (!indexOf.has(next)) {
          enter(next);
        } else if (onStack.has(next)) {
          lowlinkOf.set(frame.folder, Math.min(lowlinkOf.get(frame.folder)!, indexOf.get(next)!));
        }
        continue;
      }

      frames.pop();
      if (lowlinkOf.get(frame.folder) === indexOf.get(frame.folder)) {
        const component: FolderPath[] = [];
        let popped: FolderPath;
        do {
          popped = stack.pop()!;
          onStack.delete(popped);
          component.push(popped);
        } while (popped !== frame.folder);
        if (component.length >= 2) {
          component.sort((a, b) => a.localeCompare(b));
          cycles.push(component);
        }
      }

      const parent = frames[frames.length - 1];
      if (parent !== undefined) {
        lowlinkOf.set(
          parent.folder,
          Math.min(lowlinkOf.get(parent.folder)!, lowlinkOf.get(frame.folder)!),
        );
      }
    }
  };

  for (const folder of adjacent.keys()) {
    if (!indexOf.has(folder)) visit(folder);
  }

  cycles.sort((a, b) => a[0]!.localeCompare(b[0]!));
  return cycles;
}
