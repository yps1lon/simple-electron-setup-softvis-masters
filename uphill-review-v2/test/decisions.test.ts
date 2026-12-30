import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deleteDecision, readDecisions, saveDecision } from "../src/main/engine/decisions";

const tempDirs: string[] = [];

function makeTempFile(name = "architecture.yaml"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uphill-decisions-"));
  tempDirs.push(dir);
  return path.join(dir, name);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("architecture.yaml decisions", () => {
  it("returns empty array when the file does not exist and handles delete gracefully", () => {
    const file = makeTempFile();
    expect(readDecisions(file)).toEqual([]);
    expect(deleteDecision(file, "src/core", "src/ui")).toEqual([]);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("saves, replaces duplicate pairs, trims optional notes, and deletes cleanly", () => {
    const file = makeTempFile();
    const afterFirst = saveDecision(file, {
      from: "src/core",
      to: "src/features/checkout",
      decision: "move",
      imports: 2,
      by: "Benji",
      date: "2026-12-30",
      note: "  move rounding.ts down to core  ",
    });
    expect(afterFirst).toEqual([
      {
        from: "src/core",
        to: "src/features/checkout",
        decision: "move",
        imports: 2,
        by: "Benji",
        date: "2026-12-30",
        note: "move rounding.ts down to core",
      },
    ]);

    // Replacing the same (from, to) pair overwrites instead of duplicating.
    const afterReplace = saveDecision(file, {
      from: "src/core",
      to: "src/features/checkout",
      decision: "meant",
      imports: 3,
      by: "Benji",
      date: "2026-12-30",
      note: "   ",
    });
    expect(afterReplace).toEqual([
      {
        from: "src/core",
        to: "src/features/checkout",
        decision: "meant",
        imports: 3,
        by: "Benji",
        date: "2026-12-30",
      },
    ]);

    const afterDelete = deleteDecision(file, "src/core", "src/features/checkout");
    expect(afterDelete).toEqual([]);
  });

  it("preserves hand-written YAML comments when editing decisions", () => {
    const file = makeTempFile();
    fs.writeFileSync(
      file,
      [
        "# Team architecture notes (do not delete)",
        "decisions:",
        "  # Keep this one documented",
        "  - from: src/a",
        "    to: src/b",
        "    decision: meant",
        "    imports: 1",
        "    by: Alice",
        "    date: 2026-12-01",
        "",
      ].join("\n"),
      "utf8",
    );

    saveDecision(file, {
      from: "src/c",
      to: "src/d",
      decision: "flip",
      imports: 4,
      by: "Benji",
      date: "2026-12-30",
    });

    const raw = fs.readFileSync(file, "utf8");
    expect(raw).toContain("# Team architecture notes (do not delete)");
    expect(raw).toContain("# Keep this one documented");
    expect(readDecisions(file)).toHaveLength(2);
  });

  it("skips malformed entries and throws on invalid YAML syntax", () => {
    const file = makeTempFile();
    fs.writeFileSync(
      file,
      [
        "decisions:",
        "  - from: src/ok",
        "    to: src/target",
        "    decision: meant",
        "    imports: 2",
        "    by: Benji",
        "    date: 2026-12-30",
        "  - from: src/bad",
        "    to: src/target",
        "    decision: unknown-kind",
        "  - just-a-string",
        "",
      ].join("\n"),
      "utf8",
    );
    expect(readDecisions(file)).toHaveLength(1);

    fs.writeFileSync(file, "decisions:\n  - [unclosed", "utf8");
    expect(() => readDecisions(file)).toThrow(/architecture\.yaml/);
  });
});
