import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  changedFiles,
  commitsBetween,
  describeCommit,
  listFiles,
  mergeBase,
  readFiles,
  resolveCommit,
  userName,
} from "../src/main/engine/git";

// Real Outline repo checked out beside uphill-review-v2 (read-only tests).
const OUTLINE = path.resolve(__dirname, "../../outline");

// Known commits in this Outline checkout:
const HEAD_COMMIT = "1cc4d879dc21218aa51eef42f1f0915bd7aeee71"; // PR #11186 (human: Tom Moor)
const PARENT_COMMIT = "f009375fbc4878e4db06198f667f94bd38442902"; // HEAD~1
const TWO_BACK = "f0ba8c819fb1d4bd2b7f861ae54f1343f4f2e3b4"; // HEAD~2
const THREE_BACK = "06e005cab9707aa46a981d671bab1bbd654b08f4"; // HEAD~3
const AGENT_COMMIT = "bcee4893f4a87beca66481218596acbe9af1ec0e"; // Co-authored-by: Claude
const BOT_COMMIT = "05d8f6c4384579aca54e32a7625819ad1c9a484a"; // dependabot[bot]

describe("Stage 1a: simple git commands", () => {
  it("resolveCommit() expands short refs and ~N to a 40-char hash", () => {
    expect(resolveCommit(OUTLINE, "1cc4d879d")).toBe(HEAD_COMMIT);
    expect(resolveCommit(OUTLINE, "1cc4d879d~1")).toBe(PARENT_COMMIT);
    expect(() => resolveCommit(OUTLINE, "no-such-ref-xyz")).toThrow();
  });

  it("mergeBase() finds the common ancestor or returns null on bad refs", () => {
    expect(mergeBase(OUTLINE, THREE_BACK, HEAD_COMMIT)).toBe(THREE_BACK);
    expect(mergeBase(OUTLINE, "no-such-ref-xyz", HEAD_COMMIT)).toBeNull();
  });

  it("commitsBetween() lists first-parent commits oldest-first", () => {
    expect(commitsBetween(OUTLINE, THREE_BACK, HEAD_COMMIT)).toEqual([
      TWO_BACK,
      PARENT_COMMIT,
      HEAD_COMMIT,
    ]);
    expect(commitsBetween(OUTLINE, HEAD_COMMIT, HEAD_COMMIT)).toEqual([]);
  });

  it("listFiles() returns all repo-relative file paths at a commit", () => {
    const files = listFiles(OUTLINE, HEAD_COMMIT);
    expect(files.length).toBeGreaterThan(2000);
    expect(files).toContain("package.json");
    expect(files).toContain("shared/types.ts");
    expect(files.every((f) => f.length > 0)).toBe(true);
  });

  it("changedFiles() returns paths modified between two commits", () => {
    const changed = changedFiles(OUTLINE, PARENT_COMMIT, HEAD_COMMIT);
    expect(changed).toContain("server/collaboration/APIUpdateExtension.ts");
    expect(changed).toContain("shared/types.ts");
    expect(changedFiles(OUTLINE, HEAD_COMMIT, HEAD_COMMIT)).toEqual([]);
  });

  it("userName() reads git config user.name", () => {
    const name = userName(OUTLINE);
    expect(typeof name).toBe("string");
    expect(name.trim().length).toBeGreaterThan(0);
  });
});

describe("Stage 1b: batched blob reads and commit metadata", () => {
  it("readFiles() returns an empty map when given no paths", () => {
    const out = readFiles(OUTLINE, HEAD_COMMIT, []);
    expect(out.size).toBe(0);
  });

  it("readFiles() reads multiple files (including UTF-8) and maps missing ones to null", () => {
    const paths = ["package.json", "shared/utils/emoji.ts", "does/not/exist.ts"];
    const out = readFiles(OUTLINE, HEAD_COMMIT, paths);

    expect(out.size).toBe(3);
    expect(out.get("package.json")).toContain('"name": "outline"');
    expect(out.get("shared/utils/emoji.ts")).toBeTypeOf("string");
    expect((out.get("shared/utils/emoji.ts") ?? "").length).toBeGreaterThan(0);
    expect(out.get("does/not/exist.ts")).toBeNull();
  });

  it("describeCommit() parses a human commit", () => {
    const ref = describeCommit(OUTLINE, HEAD_COMMIT);
    expect(ref.hash).toBe(HEAD_COMMIT);
    expect(HEAD_COMMIT.startsWith(ref.shortHash)).toBe(true);
    expect(ref.shortHash.length).toBeGreaterThanOrEqual(7);
    expect(ref.author).toBe("Tom Moor");
    expect(ref.subject).toContain("#11186");
    expect(ref.date).toMatch(/^2026-01-19T/);
    expect(ref.authorClass).toBe("human");
    expect(ref.agentTools).toEqual([]);
  });

  it("describeCommit() detects an agent Co-authored-by trailer", () => {
    const ref = describeCommit(OUTLINE, AGENT_COMMIT);
    expect(ref.hash).toBe(AGENT_COMMIT);
    expect(ref.authorClass).toBe("agent");
    expect(ref.agentTools.map((t) => t.toLowerCase())).toContain("claude");
  });

  it("describeCommit() detects a [bot] author", () => {
    const ref = describeCommit(OUTLINE, BOT_COMMIT);
    expect(ref.hash).toBe(BOT_COMMIT);
    expect(ref.author).toBe("dependabot[bot]");
    expect(ref.authorClass).toBe("bot");
    expect(ref.agentTools).toEqual([]);
  });
});
