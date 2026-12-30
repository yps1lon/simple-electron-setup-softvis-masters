import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { recordDecision, removeDecision, reviewChange } from "../src/main/engine/review";

const tempRepos: string[] = [];

function git(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function writeFile(root: string, rel: string, content: string): void {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function makeDemoGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uphill-e2e-"));
  tempRepos.push(dir);
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.name", "Test Author"]);
  git(dir, ["config", "user.email", "test@example.com"]);

  // Base commit: stable core, unstable feature, clean one-way flow.
  writeFile(dir, "src/core/invoice.ts", "export function createInvoice() { return 1; }\n");
  writeFile(
    dir,
    "src/core/invoiceFormat.ts",
    'import { createInvoice } from "./invoice";\nexport function formatInvoice() { return createInvoice(); }\n',
  );
  writeFile(
    dir,
    "src/feature/checkout.ts",
    'import { createInvoice } from "../core/invoice";\nexport function runCheckout() { return createInvoice(); }\n',
  );
  writeFile(
    dir,
    "src/feature/banner.ts",
    'import { runCheckout } from "./checkout";\nexport function showBanner() { return runCheckout(); }\n',
  );
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "Base architecture"]);

  // PR branch: core starts importing feature -> uphill link AND 2-folder cycle!
  git(dir, ["checkout", "-b", "pr/uphill-cycle"]);
  writeFile(
    dir,
    "src/core/invoice.ts",
    'import { showBanner } from "../feature/banner";\nexport function createInvoice() { return showBanner(); }\n',
  );
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "Add uphill cycle import\n\nCo-authored-by: Claude <noreply@anthropic.com>"]);

  return dir;
}

afterEach(() => {
  while (tempRepos.length > 0) {
    fs.rmSync(tempRepos.pop()!, { recursive: true, force: true });
  }
});

describe("End-to-end reviewChange() across all four metrics and decisions", () => {
  it("computes instability, relational cohesion, semantic cohesion, cycles, and persists decisions", () => {
    const repo = makeDemoGitRepo();
    const review = reviewChange({ repo, baseRef: "main" });

    expect(review.steps).toHaveLength(2);
    expect(review.steps[0].commit).toBeNull();
    expect(review.steps[1].commit?.authorClass).toBe("agent");
    expect(review.steps[1].commit?.agentTools).toContain("Claude");

    const baseDepth2 = review.steps[0].levels[1];
    const headDepth2 = review.steps[1].levels[1];

    // Base has no cycles; PR commit creates a cycle between src/core and src/feature.
    expect(baseDepth2.cycles).toEqual([]);
    expect(headDepth2.cycles).toEqual([["src/core", "src/feature"]]);
    expect(headDepth2.folders["src/core"]?.cycleId).toBe(0);
    expect(headDepth2.folders["src/feature"]?.cycleId).toBe(0);

    // Relational cohesion H = (R + 1) / N = (1 + 1) / 2 = 1.0 for both 2-file folders.
    expect(headDepth2.folders["src/core"]?.relationalCohesion).toBeCloseTo(1, 6);
    expect(headDepth2.folders["src/feature"]?.relationalCohesion).toBeCloseTo(1, 6);

    // Semantic cohesion: src/core shares "invoice" across both files, src/feature has disjoint names.
    expect(headDepth2.folders["src/core"]?.semanticCohesion).toBeGreaterThan(0);
    expect(headDepth2.folders["src/feature"]?.semanticCohesion).toBeCloseTo(0, 6);

    // Record a decision into architecture.yaml and verify reviewChange reads it back.
    const saved = recordDecision(repo, {
      from: "src/core",
      to: "src/feature",
      decision: "move",
      imports: 1,
      note: "Break the cycle",
    });
    expect(saved).toHaveLength(1);
    expect(saved[0].by).toBe("Test Author");

    const reread = reviewChange({ repo, baseRef: "main" });
    expect(reread.decisions).toHaveLength(1);
    expect(reread.decisions[0].decision).toBe("move");

    const afterUndo = removeDecision(repo, "src/core", "src/feature");
    expect(afterUndo).toEqual([]);
  });
});
