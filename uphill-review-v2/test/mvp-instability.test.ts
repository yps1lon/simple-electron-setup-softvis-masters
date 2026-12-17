import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { instabilityByFolder } from "../src/main/engine/metrics/instability";
import { reviewChange } from "../src/main/engine/review";
import type { FileEdge } from "../src/shared/types";

const OUTLINE = path.resolve(__dirname, "../../outline");

describe("instabilityByFolder()", () => {
  it("counts unique importing files once, ignores same-folder imports, and sets isolated folders to 0", () => {
    const files = [
      "core/a.ts",
      "core/b.ts",
      "ui/page.ts",
      "ui/button.ts",
      "lonely/solo.ts",
    ];
    const edges: FileEdge[] = [
      // Two imports from the same file ui/page.ts into core/* should count as 1 file (Ca=1 for core, Ce=1 for ui).
      { from: "ui/page.ts", to: "core/a.ts", kind: "load-time" },
      { from: "ui/page.ts", to: "core/b.ts", kind: "load-time" },
      // Same-folder import should not affect Ca or Ce.
      { from: "core/a.ts", to: "core/b.ts", kind: "load-time" },
    ];

    const result = instabilityByFolder(files, edges, 1);

    expect(result.get("core")).toEqual({ files: 2, afferent: 1, efferent: 0, instability: 0 });
    expect(result.get("ui")).toEqual({ files: 2, afferent: 0, efferent: 1, instability: 1 });
    expect(result.get("lonely")).toEqual({ files: 1, afferent: 0, efferent: 0, instability: 0 });
  });

  it("merges subfolders according to depth", () => {
    const files = ["src/core/money.ts", "src/ui/card.ts"];
    const edges: FileEdge[] = [{ from: "src/ui/card.ts", to: "src/core/money.ts", kind: "load-time" }];

    // At depth 1 both files live inside "src", so the import is internal.
    const d1 = instabilityByFolder(files, edges, 1);
    expect(d1.get("src")).toEqual({ files: 2, afferent: 0, efferent: 0, instability: 0 });

    // At depth 2 they are separate folders, so src/ui -> src/core crosses the border.
    const d2 = instabilityByFolder(files, edges, 2);
    expect(d2.get("src/core")?.instability).toBe(0);
    expect(d2.get("src/ui")?.instability).toBe(1);
  });
});

describe("End-to-end reviewChange() on Outline PR #11186", () => {
  // Outline has 2k+ files; cat-file batch + metrics routinely exceed Vitest's 5s default.
  it(
    "builds base + PR steps with real Instability metrics and uphill links",
    () => {
      const review = reviewChange({ repo: OUTLINE, baseRef: "1cc4d879d~1" });

      expect(review.steps.length).toBe(2);
      expect(review.steps[0].commit).toBeNull();
      expect(review.steps[1].commit?.subject).toContain("#11186");
      expect(review.deepestDepth).toBeGreaterThanOrEqual(3);
      expect(review.layoutFolders.length).toBeGreaterThan(20);

      const depth1 = review.steps[1].levels[0];
      expect(Object.keys(depth1.folders)).toContain("shared");
      expect(Object.keys(depth1.folders)).toContain("server");
      expect(depth1.links.length).toBeGreaterThan(0);
      expect(depth1.folders["shared"].instability).toBeLessThan(depth1.folders["server"].instability);
    },
    60_000,
  );
});
