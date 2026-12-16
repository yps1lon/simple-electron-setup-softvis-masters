import { execFileSync } from "node:child_process";
import * as os from "node:os";
import type { AuthorClass, CommitRef } from "../../shared/types";

/** Read-only git commands against `repo`. */

const MAX_GIT_BUFFER = 64 * 1024 * 1024;
const FIELD_SEP = "\x1f";

const AGENT_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "Claude", pattern: /claude|anthropic/i },
  { name: "Copilot", pattern: /copilot/i },
  { name: "Cursor", pattern: /cursor/i },
  { name: "Devin", pattern: /devin/i },
  { name: "Codex", pattern: /codex|openai/i },
  { name: "Aider", pattern: /aider/i },
  { name: "Jules", pattern: /jules/i },
];

function gitBuffer(repo: string, args: string[], input?: string): Buffer{
  const reader = execFileSync("git", ["-C", repo, ...args], {
    maxBuffer: MAX_GIT_BUFFER,
    windowsHide: true,
    input: input
  })
  return reader
}

/** Run git in `repo` and return trimmed stdout. */
function git(repo: string, args: string[]): string {
  const output = execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: MAX_GIT_BUFFER,
    windowsHide: true,
  })
    return output.trim()
}

/** Resolve any ref (branch, tag, HEAD~1) to a full 40-char commit hash; throw if invalid. */
export function resolveCommit(repo: string, ref: string): string {
  const resCommit = git(repo, ["rev-parse", "--verify",`${ref}^{commit}`
  ])
  return resCommit
}

/** Common ancestor of `a` and `b`, or null if none. */
export function mergeBase(repo: string, a: string, b: string): string | null {
  try{
    const merger = git(repo, ["merge-base",a,b])
    return merger || null
  } catch{
    return null
  }
}

/** First-parent commits in `from..to`, oldest first. */
export function commitsBetween(repo: string, from: string, to: string): string[] {
  const commits = git(repo, ["rev-list","--first-parent","--reverse", `${from}..${to}`])
  if(commits === ""){
    return []
  } else {
    return commits.split("\n")
  }
}

/** All repo-relative file paths at `commit`. */
export function listFiles(repo: string, commit: string): string[] {
  const list = git(repo, ["ls-tree", "-r", "-z", "--name-only", `${commit}^{commit}`])
  if(list === ""){
    return []
  } else {
    return list.split("\0").filter(Boolean)
  }
}

/** Batch-read file contents at `commit` via `cat-file --batch`; missing paths map to null. */
export function readFiles(repo: string, commit: string, paths: string[]): Map<string, string | null> {
  const result = new Map<string, string | null>();
  if (paths.length === 0) return result;

  const lines = paths.map((p) => `${commit}:${p}`);
  const input = lines.join("\n") + "\n";
  const reader = gitBuffer(repo, ["cat-file", "--batch"], input);

  let position = 0;
  for (const path of paths) {
    const lineEnd = reader.indexOf("\n", position);
    const header = reader.subarray(position, lineEnd).toString("utf8");
    position = lineEnd + 1;

    if (header.endsWith(" missing") || header.endsWith(" ambiguous")) {
      result.set(path, null);
      continue;
    }

    const byteSize = Number(header.split(" ")[2]);
    const content = reader.subarray(position, position + byteSize).toString("utf8");
    result.set(path, content);
    position += byteSize + 1;
  }

  return result;
}

/** File paths changed between `older` and `newer`. Renames appear as both old and new paths. */
export function changedFiles(repo: string, older: string, newer: string): string[] {
  const output = git(repo, ["diff", "--name-only", "--no-renames", "-z", older, newer]);
  if (output === "") return [];
  return output.split("\0").filter(Boolean);
}

/** Find coding-agent names mentioned in a string (trailer or bot author). */
function matchAgents(text: string): string[] {
  const found: string[] = [];
  for (const entry of AGENT_PATTERNS) {
    if (entry.pattern.test(text)) found.push(entry.name);
  }
  return found;
}

/** Classify whether a commit was written by an agent, a bot, or a human. */
function classifyAuthor(author: string, body: string): { authorClass: AuthorClass; agentTools: string[] } {
  const tools = new Set<string>();

  for (const match of body.matchAll(/^co-authored-by:\s*(.+)$/gim)) {
    for (const tool of matchAgents(match[1])) tools.add(tool);
  }

  if (/Generated with \[Claude Code\]/i.test(body)) tools.add("Claude");

  // Match known agent account names directly on author without catching humans named Claude.
  if (/^(Copilot|copilot-swe-agent(\[bot\])?|Claude|cursor\[bot\]|devin-ai-integration\[bot\])$/i.test(author)) {
    for (const tool of matchAgents(author)) tools.add(tool);
  }

  if (tools.size > 0) return { authorClass: "agent", agentTools: [...tools] };
  if (/\[bot\]|dependabot|renovate|github-actions/i.test(author)) {
    return { authorClass: "bot", agentTools: [] };
  }
  return { authorClass: "human", agentTools: [] };
}

/** Commit metadata + authorClass ("agent" | "bot" | "human") + matched agentTools. */
export function describeCommit(repo: string, commit: string): CommitRef {
  const format = `%H${FIELD_SEP}%h${FIELD_SEP}%s${FIELD_SEP}%an${FIELD_SEP}%cI${FIELD_SEP}%B`;
  const raw = git(repo, ["show", "-s", `--format=${format}`, commit]);
  const [hash, shortHash, subject, author, date, ...rest] = raw.split(FIELD_SEP);
  const body = rest.join(FIELD_SEP);
  const { authorClass, agentTools } = classifyAuthor(author, body);

  return { hash, shortHash, subject, author, date, authorClass, agentTools };
}

/** `git config user.name` for signing decisions, falling back to OS username. */
export function userName(repo: string): string {
  try {
    const name = git(repo, ["config", "user.name"]);
    if (name !== "") return name;
  } catch {
    // No git user.name configured in this repo or globally.
  }
  return os.userInfo().username;
}
