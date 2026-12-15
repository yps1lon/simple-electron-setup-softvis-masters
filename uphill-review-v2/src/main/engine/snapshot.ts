import type { Snapshot } from "../../shared/types";
import { todo } from "./todo";

/**
 * The import graph of the code at one commit, read straight from git (so the
 * working tree is never touched and any commit can be read).
 * Old file to read first: snapshotAt and the replay loop in uphill-review/src/engine/replay.ts
 * (only the part that parses one commit and then updates it per commit; the
 * twelve-month history replay is gone).
 */

/**
 * Full read of one commit:
 * 1. listFiles, keep isSourceFile && !isIgnored, plus every tsconfig*.json and package.json
 * 2. readFiles all of them in one batch
 * 3. makeResolver from the configs
 * 4. analyzeFile each source file; resolve each import; keep edges whose target is a kept file
 * 5. one edge per file pair; when a pair has several imports keep the strongest kind
 *    (load-time > re-export > deferred > type-only)
 */
export function snapshotAt(repo: string, commit: string): Snapshot {
  return todo("snapshotAt", repo, commit);
}

/**
 * The next commit's graph from the previous one, re-reading only what
 * changed: changed files, plus files whose imports might now resolve
 * differently (a file was added or removed, or a tsconfig/package.json
 * changed: then just redo snapshotAt, it is rare).
 */
export function advance(repo: string, previous: Snapshot, nextCommit: string, changed: string[]): Snapshot {
  return todo("advance", repo, previous, nextCommit, changed);
}
