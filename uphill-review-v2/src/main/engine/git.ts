import type { CommitRef } from "../../shared/types";
import { todo } from "./todo";

/**
 * Every git command the tool runs. Git is only ever read here.
 * Old file to read first: uphill-review/src/engine/git.ts
 *
 * Use child_process.execFileSync("git", ["-C", repo, ...args]) and give it a
 * large maxBuffer (Outline's ls-tree is several MB).
 */

/** Run git and return stdout as text, trimmed. */
export function git(repo: string, args: string[]): string {
  return todo("git", repo, args);
}

/** A branch, tag or "HEAD~1" turned into a full commit hash (git rev-parse --verify <ref>^{commit}). */
export function resolveCommit(repo: string, ref: string): string {
  return todo("resolveCommit", repo, ref);
}

/** Where the branch left the base (git merge-base a b); null when they share no history. */
export function mergeBase(repo: string, a: string, b: string): string | null {
  return todo("mergeBase", repo, a, b);
}

/** Commits after `from` up to and including `to`, oldest first, first parent only (git rev-list --first-parent --reverse from..to). */
export function commitsBetween(repo: string, from: string, to: string): string[] {
  return todo("commitsBetween", repo, from, to);
}

/** Every file path at a commit (git ls-tree -r --name-only <commit>). */
export function listFiles(repo: string, commit: string): string[] {
  return todo("listFiles", repo, commit);
}

/**
 * The text of many files at a commit in one go. Spawning git once per file is
 * far too slow on Outline, so feed "<commit>:<path>" lines to
 * git cat-file --batch and split its output. Null for a path that is missing.
 */
export function readFiles(repo: string, commit: string, paths: string[]): Map<string, string | null> {
  return todo("readFiles", repo, commit, paths);
}

/** Paths changed between two commits (git diff --name-only a b). */
export function changedFiles(repo: string, older: string, newer: string): string[] {
  return todo("changedFiles", repo, older, newer);
}

/**
 * Hash, subject, author, date, and whether an agent wrote it: an agent named
 * as author or in a "Co-authored-by:" trailer (Claude, Copilot, Cursor,
 * Devin, ...) makes it "agent"; "[bot]" authors are "bot".
 */
export function describeCommit(repo: string, commit: string): CommitRef {
  return todo("describeCommit", repo, commit);
}

/** git config user.name, for signing decisions. */
export function userName(repo: string): string {
  return todo("userName", repo);
}
