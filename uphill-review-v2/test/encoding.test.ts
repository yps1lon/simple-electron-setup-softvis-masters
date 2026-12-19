import { describe, expect, it } from "vitest";
import type { FolderLink, FolderMetrics } from "../src/shared/types";
import {
  BIVARIATE_GRID,
  bin3,
  describeBivariate,
  fillForBivariate,
  fillForSelection,
} from "../src/renderer/src/colour";
import {
  bundledControlPoints,
  chooseArrowsToShow,
  everyArrow,
  hierarchyPath,
  type Arrow,
  type Box,
} from "../src/renderer/src/views/arrows";

function makeBox(folder: string, depth: number, x0: number, y0: number, x1: number, y1: number): Box {
  return { folder, depth, x0, y0, x1, y1, hasChildren: false };
}

function makeLink(from: string, to: string, steepness: number): FolderLink {
  return {
    from,
    to,
    imports: 3,
    steepness,
    steepnessAtStart: steepness,
    importsAdded: 0,
    inCycle: false,
    kind: "cross-module",
    examples: [],
  };
}

describe("hierarchical edge bundling geometry (arrows.ts)", () => {
  it("routes sibling folders through their lowest common ancestor rather than root", () => {
    expect(hierarchyPath("server/models/user", "server/routes/auth")).toEqual([
      "server/models/user",
      "server/models",
      "server",
      "server/routes",
      "server/routes/auth",
    ]);
    expect(hierarchyPath("app", "server")).toEqual(["app", ".", "server"]);
    expect(hierarchyPath("app", "app")).toEqual(["app"]);
  });

  it("separates opposing bidirectional links into distinct right-hand lanes", () => {
    const root = makeBox(".", 0, 0, 0, 400, 300);
    const app = makeBox("app", 1, 10, 10, 180, 290);
    const server = makeBox("server", 1, 220, 10, 390, 290);
    const map = new Map<string, Box>([
      [".", root],
      ["app", app],
      ["server", server],
    ]);

    const forward = bundledControlPoints(app, server, map);
    const backward = bundledControlPoints(server, app, map);

    expect(forward.length).toBe(3);
    expect(backward.length).toBe(3);
    // Midpoints should be nudged to opposite sides of the root center (y=150).
    expect(forward[1][1]).not.toBeCloseTo(backward[1][1], 1);
    expect((forward[1][1] + backward[1][1]) / 2).toBeCloseTo(150, 1);
  });

  it("shows both incoming and outgoing arrows for a selected folder regardless of minSteepness", () => {
    const app = makeBox("app", 1, 0, 0, 100, 100);
    const core = makeBox("core", 1, 120, 0, 220, 100);
    const cli = makeBox("cli", 1, 240, 0, 340, 100);

    const arrows: Arrow[] = [
      { link: makeLink("app", "core", -0.4), source: app, target: core, direction: "plain", story: null },
      { link: makeLink("cli", "app", 0.5), source: cli, target: app, direction: "plain", story: null },
    ];

    const overview = chooseArrowsToShow(arrows, {
      minSteepness: 0.2,
      selectedFolder: null,
      selectedLink: null,
    });
    expect(overview).toHaveLength(1);

    const selected = chooseArrowsToShow(arrows, {
      minSteepness: 0.2,
      selectedFolder: app,
      selectedLink: null,
    });
    expect(selected).toHaveLength(2);
    expect(selected.find((a) => a.link.from === "app")?.direction).toBe("out");
    expect(selected.find((a) => a.link.to === "app")?.direction).toBe("in");
  });

  it("never assigns a PR glow story on step 0 (before the PR)", () => {
    const app = makeBox("app", 1, 0, 0, 100, 100);
    const core = makeBox("core", 1, 120, 0, 220, 100);
    const step0 = {
      commit: null,
      foldersChangedSinceStart: [],
      levels: [
        {
          depth: 1,
          folders: {},
          links: [{ ...makeLink("app", "core", 0.6), steepnessAtStart: null }],
          cycles: [],
        },
      ],
    };
    const byFolder = new Map([
      ["app", app],
      ["core", core],
    ]);
    const arrows = everyArrow(step0, 1, (f) => byFolder.get(f), 0.2);
    expect(arrows).toHaveLength(1);
    expect(arrows[0].story).toBeNull();
  });

  it("emits arrows starting from parent folders that have subfolders (e.g. server -> server/routes/api)", () => {
    const server: Box = { ...makeBox("server", 1, 0, 0, 300, 200), hasChildren: true };
    const api = makeBox("server/routes/api", 3, 10, 20, 120, 120);
    const step = {
      commit: null,
      foldersChangedSinceStart: [],
      levels: [
        { depth: 1, folders: {}, links: [], cycles: [] },
        { depth: 2, folders: {}, links: [], cycles: [] },
        {
          depth: 3,
          folders: {},
          links: [makeLink("server", "server/routes/api", 0.82)],
          cycles: [],
        },
      ],
    };
    const byFolder = new Map([
      ["server", server],
      ["server/routes/api", api],
    ]);
    const arrows = everyArrow(step, 3, (f) => byFolder.get(f), 0.8);
    expect(arrows).toHaveLength(1);
    expect(arrows[0].source.folder).toBe("server");
    expect(arrows[0].target.folder).toBe("server/routes/api");
  });
});

describe("bivariate 3x3 choropleth colouring (colour.ts)", () => {
  const sampleMetrics: FolderMetrics = {
    files: 10,
    afferent: 2,
    efferent: 4,
    instability: 0.67,
    internalImports: 1,
    relationalCohesion: 0.1, // badness = 1 - 0.1/1.5 = 0.93 -> bin 2
    semanticCohesion: null,
    cycleId: null,
  };

  it("bins badness into 3 stable tiers and clamps out-of-range inputs", () => {
    expect(bin3(-0.5)).toBe(0);
    expect(bin3(0)).toBe(0);
    expect(bin3(0.33)).toBe(0);
    expect(bin3(0.5)).toBe(1);
    expect(bin3(0.8)).toBe(2);
    expect(bin3(1.5)).toBe(2);
  });

  it("maps low/low, M1-high, M2-high, both-high, and missing data accurately", () => {
    expect(fillForBivariate(0, 0)).toBe(BIVARIATE_GRID[0][0]);
    expect(fillForBivariate(0.9, 0.1)).toBe(BIVARIATE_GRID[0][2]); // Metric 1 worse (red)
    expect(fillForBivariate(0.1, 0.9)).toBe(BIVARIATE_GRID[2][0]); // Metric 2 worse (blue)
    expect(fillForBivariate(0.9, 0.9)).toBe(BIVARIATE_GRID[2][2]); // Both high (magenta)
    expect(fillForBivariate(0.9, null)).toBe("url(#hatch)");
  });

  it("describes dominant vs equally offending metrics and falls back cleanly when single-metric", () => {
    const highOffence = new Map([["app", 0.9]]);
    const lowOffence = new Map([["app", 0.05]]);

    expect(fillForSelection("app", sampleMetrics, "offence", "cohesion", highOffence)).toBe(
      BIVARIATE_GRID[2][2],
    );
    expect(describeBivariate("app", sampleMetrics, "offence", "cohesion", highOffence)).toContain(
      "both high",
    );
    expect(describeBivariate("app", sampleMetrics, "offence", "cohesion", lowOffence)).toContain(
      "Cohesion (H) worse",
    );
    expect(describeBivariate("app", sampleMetrics, "offence", "semantic", highOffence)).toContain(
      "incomplete",
    );
  });

  it("supports custom cohesionThreshold and guards threshold <= 0 against NaN", () => {
    const noOffence = new Map<string, number>();
    // sampleMetrics has relationalCohesion = 0.1; with threshold 0.05 it is healthy (badness = 0).
    const healthy = fillForSelection("app", sampleMetrics, "cohesion", null, noOffence, 0.05);
    const zeroThreshold = fillForSelection("app", sampleMetrics, "cohesion", null, noOffence, 0);
    const strict = fillForSelection("app", sampleMetrics, "cohesion", null, noOffence, 2.0);
    expect(healthy).toBe(zeroThreshold);
    expect(strict).not.toBe(healthy);
  });
});
