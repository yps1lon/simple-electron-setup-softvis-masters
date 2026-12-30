import { describe, expect, it } from "vitest";
import { fileVectors, semanticCohesionByFolder } from "../src/main/engine/metrics/semantic-cohesion";

describe("semanticCohesionByFolder", () => {
  it("handles empty input and returns null when fewer than 2 files have terms", () => {
    const empty = fileVectors({});
    expect(empty.size).toBe(0);
    expect(semanticCohesionByFolder(empty, [], 1).size).toBe(0);

    const vectors = fileVectors({
      "solo/only.ts": ["invoice", "total"],
      "sparse/named.ts": ["billing", "charge"],
      "sparse/barrel.ts": [],
    });
    const scores = semanticCohesionByFolder(
      vectors,
      ["solo/only.ts", "sparse/named.ts", "sparse/barrel.ts"],
      1,
    );
    expect(scores.get("solo")).toBeNull();
    expect(scores.get("sparse")).toBeNull();
  });

  it("scores identical domain terms as 1 and completely disjoint terms as 0", () => {
    const vectors = fileVectors({
      "billing/invoice.ts": ["invoice", "payment", "receipt"],
      "billing/refund.ts": ["invoice", "payment", "receipt"],
      "misc/auth.ts": ["token", "session", "oauth"],
      "misc/weather.ts": ["rainfall", "celsius", "forecast"],
    });
    const scores = semanticCohesionByFolder(
      vectors,
      ["billing/invoice.ts", "billing/refund.ts", "misc/auth.ts", "misc/weather.ts"],
      1,
    );
    expect(scores.get("billing")).toBeCloseTo(1, 6);
    expect(scores.get("misc")).toBeCloseTo(0, 6);
  });

  it("weights rare shared terms higher than common terms across the repo", () => {
    const vectors = fileVectors({
      "a/one.ts": ["common", "rarealpha"],
      "a/two.ts": ["common", "rarealpha"],
      "b/one.ts": ["common", "uniqone"],
      "b/two.ts": ["common", "uniqtwo"],
      "c/one.ts": ["common", "other"],
      "c/two.ts": ["common", "another"],
    });
    const scores = semanticCohesionByFolder(
      vectors,
      ["a/one.ts", "a/two.ts", "b/one.ts", "b/two.ts", "c/one.ts", "c/two.ts"],
      1,
    );
    expect(scores.get("a")!).toBeGreaterThan(scores.get("b")!);
    expect(scores.get("b")!).toBeGreaterThan(0);
    expect(scores.get("b")!).toBeLessThan(0.5);
  });

  it("merges subfolders according to depth", () => {
    const files = ["src/auth/login.ts", "src/auth/logout.ts", "src/billing/invoice.ts", "src/billing/tax.ts"];
    const vectors = fileVectors({
      "src/auth/login.ts": ["session", "password", "login"],
      "src/auth/logout.ts": ["session", "password", "logout"],
      "src/billing/invoice.ts": ["invoice", "currency", "ledger"],
      "src/billing/tax.ts": ["invoice", "currency", "vat"],
    });

    const d1 = semanticCohesionByFolder(vectors, files, 1);
    const d2 = semanticCohesionByFolder(vectors, files, 2);

    expect(d2.get("src/auth")!).toBeGreaterThan(d1.get("src")!);
    expect(d2.get("src/billing")!).toBeGreaterThan(d1.get("src")!);
  });

  it("normalizes every file vector to unit length", () => {
    const vectors = fileVectors({
      "a.ts": ["alpha", "alpha", "beta"],
      "b.ts": ["beta", "gamma"],
    });
    for (const vec of vectors.values()) {
      let normSq = 0;
      for (const w of vec.values()) normSq += w * w;
      expect(Math.sqrt(normSq)).toBeCloseTo(1, 6);
    }
  });
});
