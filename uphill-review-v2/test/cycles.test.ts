import { describe, expect, it } from "vitest";
import type { Snapshot } from "../src/shared/types";
import { measureLevel } from "../src/main/engine/measure";
import { findCycles } from "../src/main/engine/metrics/cycles";

describe("findCycles", () => {
  it("returns nothing for empty input, a chain, or a self-loop", () => {
    expect(findCycles([], [])).toEqual([]);
    expect(
      findCycles(
        ["a", "b", "c"],
        [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
        ],
      ),
    ).toEqual([]);
    expect(findCycles(["a"], [{ from: "a", to: "a" }])).toEqual([]);
  });

  it("finds a two-folder loop and leaves a folder outside it", () => {
    expect(
      findCycles(
        ["a", "b", "c"],
        [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
          { from: "c", to: "b" },
        ],
      ),
    ).toEqual([["b", "c"]]);
  });

  it("finds a three-folder cycle and handles parallel duplicate edges", () => {
    expect(
      findCycles(
        ["x", "y", "z", "solo"],
        [
          { from: "x", to: "y" },
          { from: "y", to: "z" },
          { from: "z", to: "x" },
          { from: "z", to: "x" },
        ],
      ),
    ).toEqual([["x", "y", "z"]]);
  });

  it("sorts each cycle and sorts the cycles by their first folder", () => {
    expect(
      findCycles(
        ["d", "c", "b", "a"],
        [
          { from: "d", to: "c" },
          { from: "c", to: "d" },
          { from: "b", to: "a" },
          { from: "a", to: "b" },
        ],
      ),
    ).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("tags the folders and the links when a level is measured", () => {
    const snapshot: Snapshot = {
      commit: "abc",
      files: ["src/ui/button.ts", "src/core/money.ts"],
      edges: [
        { from: "src/ui/button.ts", to: "src/core/money.ts", kind: "load-time" },
        { from: "src/core/money.ts", to: "src/ui/button.ts", kind: "load-time" },
      ],
      termsByFile: {},
    };
    const level = measureLevel(snapshot, new Map(), 2, null);
    expect(level.cycles).toEqual([["src/core", "src/ui"]]);
    expect(level.folders["src/ui"]?.cycleId).toBe(0);
    expect(level.folders["src/core"]?.cycleId).toBe(0);
    expect(level.links.every((link) => link.inCycle)).toBe(true);
  });
});
