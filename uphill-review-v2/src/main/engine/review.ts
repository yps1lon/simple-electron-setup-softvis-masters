import type { DecisionInput, DecisionRecord, FolderPath, Review } from "../../shared/types";
import { todo } from "./todo";

/**
 * One review of a pull request: the only function the main process calls
 * for analysis. Old file to read first: uphill-review/src/engine/review.ts
 * (skip everything about history, births, the ladder and the race).
 *
 * Steps:
 * 1. head = resolveCommit(repo, "HEAD"); base = mergeBase(repo, resolveCommit(repo, baseRef), head)
 * 2. commits = commitsBetween(base, head); if more than 40, keep an even
 *    spread that always includes the last (someCommitsSkipped = true)
 * 3. snapshot 0 = snapshotAt(base); then advance() through each kept commit
 * 4. deepestDepth = most segments of any folder; rememberStart(snapshot 0)
 * 5. per snapshot: fileVectors once, then measureLevel for depth 1..deepest
 * 6. layoutFolders: every folder at any step with its most files
 * 7. decisions = readDecisions(<repo>/architecture.yaml)
 *
 * This runs synchronously in the main process, so the window waits while it
 * works (about 12 s for a year of Outline in the old tool). Fine for the
 * hand-in; move it to a utilityProcess later if it gets in the way.
 */

export interface ReviewOptions {
  repo: string;
  /** Branch, tag or commit the PR goes into, e.g. "main". */
  baseRef: string;
}

export function reviewChange(options: ReviewOptions): Review {
  return todo("reviewChange", options);
}

/** Write a decision, signed with git user.name and today's date. */
export function recordDecision(repo: string, input: DecisionInput): DecisionRecord[] {
  return todo("recordDecision", repo, input);
}

export function removeDecision(repo: string, from: FolderPath, to: FolderPath): DecisionRecord[] {
  return todo("removeDecision", repo, from, to);
}
