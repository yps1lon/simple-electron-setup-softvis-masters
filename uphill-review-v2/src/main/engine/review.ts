import * as path from "node:path";
import type {
  CommitRef,
  DecisionInput,
  DecisionRecord,
  FolderPath,
  Level,
  Review,
  Snapshot,
  Step,
} from "../../shared/types";
import { deleteDecision, readDecisions, saveDecision } from "./decisions";
import { depthOf, folderOf } from "./folders";
import {
  changedFiles,
  commitsBetween,
  describeCommit,
  mergeBase,
  resolveCommit,
  userName,
} from "./git";
import { foldersOfChangedFiles, measureLevel, rememberStart } from "./measure";
import { fileVectors } from "./metrics/semantic-cohesion";
import { advance, snapshotAt } from "./snapshot";

export interface ReviewOptions {
  repo: string;
  /** Branch, tag, or commit the PR goes into, e.g. "main" or "HEAD~1". */
  baseRef: string;
  /** Optional progress callback streamed to the UI when running on a worker thread. */
  onProgress?: (message: string) => void;
}

const MAX_COMMITS = 40;

/** Pick up to `max` evenly spaced commits while always keeping the final commit. */
function sampleCommits(commits: string[], max: number): { kept: string[]; skipped: boolean } {
  if (commits.length <= max) return { kept: commits, skipped: false };

  const kept: string[] = [];
  for (let i = 0; i < max - 1; i++) {
    const index = Math.round((i * (commits.length - 1)) / (max - 1));
    kept.push(commits[index]);
  }
  kept.push(commits[commits.length - 1]);
  return { kept, skipped: true };
}

/** Build the full architectural review for commits between `baseRef` and `HEAD`. */
export function reviewChange(options: ReviewOptions): Review {
  const { repo, baseRef, onProgress } = options;
  onProgress?.("Resolving git history...");
  const headCommit = resolveCommit(repo, "HEAD");
  const baseTarget = resolveCommit(repo, baseRef);
  const baseCommit = mergeBase(repo, baseTarget, headCommit);

  if (baseCommit === null) {
    throw new Error(`No common git history between "${baseRef}" and HEAD.`);
  }

  const allCommits = commitsBetween(repo, baseCommit, headCommit);
  const { kept: keptCommits, skipped: someCommitsSkipped } = sampleCommits(allCommits, MAX_COMMITS);

  // Build step 0 (base commit), then advance incrementally through each PR commit.
  onProgress?.(`Parsing base snapshot (${baseCommit.slice(0, 7)})...`);
  const entries: Array<{
    commit: CommitRef | null;
    snapshot: Snapshot;
    changed: string[];
  }> = [{ commit: null, snapshot: snapshotAt(repo, baseCommit), changed: [] }];

  let prevCommit = baseCommit;
  let prevSnapshot = entries[0].snapshot;

  for (let i = 0; i < keptCommits.length; i++) {
    const hash = keptCommits[i];
    onProgress?.(`Reading commit ${i + 1}/${keptCommits.length} (${hash.slice(0, 7)})...`);
    const changed = changedFiles(repo, prevCommit, hash);
    const snapshot = advance(repo, prevSnapshot, hash, changed);
    entries.push({ commit: describeCommit(repo, hash), snapshot, changed });
    prevCommit = hash;
    prevSnapshot = snapshot;
  }

  // Find deepest folder depth and max file count per folder across every step.
  let deepestDepth = 1;
  const maxFilesByFolder = new Map<FolderPath, number>();

  for (const { snapshot } of entries) {
    const countsThisStep = new Map<FolderPath, number>();
    for (const file of snapshot.files) {
      const folder = folderOf(file);
      const d = depthOf(folder);
      if (d > deepestDepth) deepestDepth = d;
      countsThisStep.set(folder, (countsThisStep.get(folder) ?? 0) + 1);
    }
    for (const [folder, count] of countsThisStep) {
      const prevMax = maxFilesByFolder.get(folder) ?? 0;
      if (count > prevMax) maxFilesByFolder.set(folder, count);
    }
  }

  const start = rememberStart(entries[0].snapshot, deepestDepth);
  const changedSinceStart = new Set<FolderPath>();
  const steps: Step[] = [];

  for (let i = 0; i < entries.length; i++) {
    onProgress?.(`Measuring step ${i}/${entries.length - 1}...`);
    const { commit, snapshot, changed } = entries[i];
    const changedNow = foldersOfChangedFiles(changed);
    for (const folder of changedNow) changedSinceStart.add(folder);

    const vectors = fileVectors(snapshot.termsByFile);
    const levels: Level[] = [];
    for (let depth = 1; depth <= deepestDepth; depth++) {
      levels.push(measureLevel(snapshot, vectors, depth, i === 0 ? null : start));
    }

    steps.push({
      commit,
      foldersChangedInThisStep: changedNow,
      foldersChangedSinceStart: [...changedSinceStart].sort(),
      levels,
    });
  }

  const layoutFolders = [...maxFilesByFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, files]) => ({ folder, files }));

  const decisions = readDecisions(path.join(repo, "architecture.yaml"));

  return {
    repo,
    baseRef,
    baseCommit,
    headCommit,
    layoutFolders,
    deepestDepth,
    steps,
    someCommitsSkipped,
    decisions,
  };
}

/** Save a decision signed with git user.name and today's date. */
export function recordDecision(repo: string, input: DecisionInput): DecisionRecord[] {
  const record: DecisionRecord = {
    from: input.from,
    to: input.to,
    decision: input.decision,
    imports: input.imports,
    by: userName(repo),
    date: new Date().toISOString().slice(0, 10),
    note: input.note,
  };
  return saveDecision(path.join(repo, "architecture.yaml"), record);
}

/** Remove a saved decision for `(from, to)`. */
export function removeDecision(repo: string, from: FolderPath, to: FolderPath): DecisionRecord[] {
  return deleteDecision(path.join(repo, "architecture.yaml"), from, to);
}
