import type { FileEdge, FolderLink, FolderMetrics, FolderPath, Level, Snapshot } from "../../shared/types";
import { folderAt, folderOf, linkKey, linkKind } from "./folders";
import { isIgnored, isSourceFile } from "./imports";
import { findCycles } from "./metrics/cycles";
import { instabilityByFolder } from "./metrics/instability";
import { relationalCohesionByFolder } from "./metrics/relational-cohesion";
import { semanticCohesionByFolder, type FileVectors } from "./metrics/semantic-cohesion";

/** Baseline measurements from step 0 so later commits can report what the PR changed. */
export interface StartingPoint {
  /** Depth -> linkKey -> steepness at step 0. */
  steepnessByDepth: Map<number, Map<string, number>>;
  /** Every file-to-file import at step 0, keyed as `from + "\0" + to`. */
  fileImports: Set<string>;
}

interface LinkAccumulator {
  from: FolderPath;
  to: FolderPath;
  imports: number;
  importsAdded: number;
  examples: FileEdge[];
}

/** Measure all folders, links, and cycles for one snapshot at one folder depth. */
export function measureLevel(
  snapshot: Snapshot,
  vectors: FileVectors,
  depth: number,
  start: StartingPoint | null,
): Level {
  const instabilityMap = instabilityByFolder(snapshot.files, snapshot.edges, depth);
  const cohesionMap = relationalCohesionByFolder(snapshot.files, snapshot.edges, depth);
  const semanticMap = semanticCohesionByFolder(vectors, snapshot.files, depth);

  // Group cross-folder file edges into folder-to-folder links.
  const linkBuckets = new Map<string, LinkAccumulator>();
  for (const edge of snapshot.edges) {
    const from = folderAt(edge.from, depth);
    const to = folderAt(edge.to, depth);
    if (from === to) continue;

    const key = linkKey(from, to);
    let bucket = linkBuckets.get(key);
    if (!bucket) {
      bucket = { from, to, imports: 0, importsAdded: 0, examples: [] };
      linkBuckets.set(key, bucket);
    }

    bucket.imports += 1;
    if (start && !start.fileImports.has(linkKey(edge.from, edge.to))) {
      bucket.importsAdded += 1;
    }
    if (bucket.examples.length < 5) {
      bucket.examples.push(edge);
    }
  }

  const startSteepness = start?.steepnessByDepth.get(depth);
  const links: FolderLink[] = [];

  for (const [key, bucket] of linkBuckets) {
    const fromI = instabilityMap.get(bucket.from)?.instability ?? 0;
    const toI = instabilityMap.get(bucket.to)?.instability ?? 0;
    const steepness = toI - fromI;
    const baseline = startSteepness?.get(key);

    links.push({
      from: bucket.from,
      to: bucket.to,
      imports: bucket.imports,
      steepness,
      steepnessAtStart: baseline === undefined ? null : baseline,
      importsAdded: bucket.importsAdded,
      inCycle: false,
      kind: linkKind(bucket.from, bucket.to),
      examples: bucket.examples,
    });
  }

  // Detect cycles and tag participating folders and links.
  const folderNames = [...instabilityMap.keys()].sort();
  const cycles = findCycles(folderNames, links);
  const cycleIdByFolder = new Map<FolderPath, number>();
  cycles.forEach((group, id) => {
    for (const folder of group) cycleIdByFolder.set(folder, id);
  });

  for (const link of links) {
    const fromCycle = cycleIdByFolder.get(link.from);
    const toCycle = cycleIdByFolder.get(link.to);
    link.inCycle = fromCycle !== undefined && fromCycle === toCycle;
  }

  // Sort links steepest first, then by import count, then by folder names for stability.
  links.sort(
    (a, b) =>
      b.steepness - a.steepness ||
      b.imports - a.imports ||
      a.from.localeCompare(b.from) ||
      a.to.localeCompare(b.to),
  );

  // Track files per folder and which files participate in >= 1 internal import (Abdeen 2014).
  const filesByFolder = new Map<FolderPath, string[]>();
  for (const file of snapshot.files) {
    const folder = folderAt(file, depth);
    let list = filesByFolder.get(folder);
    if (!list) {
      list = [];
      filesByFolder.set(folder, list);
    }
    list.push(file);
  }
  const wiredFilesByFolder = new Map<FolderPath, Set<string>>();
  for (const edge of snapshot.edges) {
    if (edge.from === edge.to) continue;
    const from = folderAt(edge.from, depth);
    const to = folderAt(edge.to, depth);
    if (from !== to) continue;
    let wired = wiredFilesByFolder.get(from);
    if (!wired) {
      wired = new Set();
      wiredFilesByFolder.set(from, wired);
    }
    wired.add(edge.from);
    wired.add(edge.to);
  }

  const folders: Record<FolderPath, FolderMetrics> = {};
  for (const folder of folderNames) {
    const inst = instabilityMap.get(folder)!;
    const coh = cohesionMap.get(folder) ?? { internalImports: 0, relationalCohesion: 0 };
    const wired = wiredFilesByFolder.get(folder);
    const isolated = (filesByFolder.get(folder) ?? []).filter((f) => !wired?.has(f)).sort();
    folders[folder] = {
      files: inst.files,
      afferent: inst.afferent,
      efferent: inst.efferent,
      instability: inst.instability,
      internalImports: coh.internalImports,
      relationalCohesion: coh.relationalCohesion,
      isolatedFiles: isolated.length,
      isolatedExamples: isolated.slice(0, 12),
      semanticCohesion: semanticMap.get(folder) ?? null,
      cycleId: cycleIdByFolder.get(folder) ?? null,
    };
  }

  return { depth, folders, links, cycles };
}

/** Capture step 0's link steepnesses and file imports so later steps can compute drift. */
export function rememberStart(snapshot: Snapshot, deepestDepth: number): StartingPoint {
  const steepnessByDepth = new Map<number, Map<string, number>>();
  const fileImports = new Set<string>(snapshot.edges.map((e) => linkKey(e.from, e.to)));

  for (let depth = 1; depth <= deepestDepth; depth++) {
    const inst = instabilityByFolder(snapshot.files, snapshot.edges, depth);
    const linkSteepness = new Map<string, number>();

    for (const edge of snapshot.edges) {
      const from = folderAt(edge.from, depth);
      const to = folderAt(edge.to, depth);
      if (from === to) continue;

      const key = linkKey(from, to);
      if (!linkSteepness.has(key)) {
        const fromI = inst.get(from)?.instability ?? 0;
        const toI = inst.get(to)?.instability ?? 0;
        linkSteepness.set(key, toI - fromI);
      }
    }

    steepnessByDepth.set(depth, linkSteepness);
  }

  return { steepnessByDepth, fileImports };
}

/** Unique folders containing source files from a list of changed repo paths. */
export function foldersOfChangedFiles(changed: string[]): FolderPath[] {
  const folders = new Set<FolderPath>();
  for (const file of changed) {
    if (isSourceFile(file) && !isIgnored(file)) {
      folders.add(folderOf(file));
    }
  }
  return [...folders].sort();
}
