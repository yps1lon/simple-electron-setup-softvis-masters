import ts from "typescript";
import { folderOf } from "./folders";

/** Resolves an import specifier written in `fromFile` to a repo-relative file path, or null. */
export type Resolver = (specifier: string, fromFile: string) => string | null;

export interface ResolverInput {
  /** Every source file at this commit, for existence checks. */
  files: Set<string>;
  /** tsconfig path -> its text. */
  tsconfigs: Map<string, string>;
  /** package.json path -> its text. */
  packageJsons: Map<string, string>;
}

interface ParsedTsConfig {
  /** Directory containing this tsconfig ("." for root). */
  dir: string;
  baseUrl: string | null;
  paths: Array<{ prefix: string; suffix: string; hasStar: boolean; targets: string[] }>;
}

interface WorkspacePackage {
  name: string;
  dir: string;
  main: string | null;
}

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

const JS_TO_TS_SWAP: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".js"],
  ".jsx": [".tsx", ".ts", ".jsx"],
  ".mjs": [".mts", ".mjs"],
  ".cjs": [".cts", ".cjs"],
};

/** Normalize a repo-relative path (resolve `.` and `..`); return null if it escapes above root. */
function normalizePath(raw: string): string | null {
  const parts: string[] = [];
  for (const segment of raw.replace(/\\/g, "/").split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

/** Join a repo folder ("." or "src/core") with a relative path. */
function joinRepoPath(dir: string, relative: string): string | null {
  return normalizePath(dir === "." ? relative : `${dir}/${relative}`);
}

/** Try matching `candidate` against `files` directly, with extensions, index files, or JS->TS swap. */
function probeFile(candidate: string, files: Set<string>): string | null {
  if (files.has(candidate)) return candidate;

  // TypeScript ESM code often imports "./foo.js" when the file on disk is "./foo.ts".
  for (const [jsExt, tsExts] of Object.entries(JS_TO_TS_SWAP)) {
    if (candidate.endsWith(jsExt)) {
      const stem = candidate.slice(0, -jsExt.length);
      for (const ext of tsExts) {
        if (files.has(stem + ext)) return stem + ext;
      }
    }
  }

  for (const ext of SOURCE_EXTENSIONS) {
    if (files.has(candidate + ext)) return candidate + ext;
  }

  for (const ext of SOURCE_EXTENSIONS) {
    const indexPath = candidate === "" ? `index${ext}` : `${candidate}/index${ext}`;
    if (files.has(indexPath)) return indexPath;
  }

  return null;
}

/** Parse tsconfig JSONC and merge any relative `extends` inside the repo. */
function readTsConfigChain(
  configPath: string,
  tsconfigs: Map<string, string>,
  seen = new Set<string>(),
): { baseUrl?: string; paths?: Record<string, string[]> } {
  if (seen.has(configPath)) return {};
  seen.add(configPath);

  const text = tsconfigs.get(configPath);
  if (!text) return {};

  const parsed = ts.parseConfigFileTextToJson(configPath, text).config as
    | { extends?: string; compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }
    | undefined;
  if (!parsed) return {};

  let inherited: { baseUrl?: string; paths?: Record<string, string[]> } = {};
  if (typeof parsed.extends === "string" && parsed.extends.startsWith(".")) {
    const dir = folderOf(configPath);
    const rawParent = joinRepoPath(dir, parsed.extends);
    if (rawParent) {
      const parentPath = tsconfigs.has(rawParent) ? rawParent : `${rawParent}.json`;
      if (tsconfigs.has(parentPath)) {
        inherited = readTsConfigChain(parentPath, tsconfigs, seen);
      }
    }
  }

  const opts = parsed.compilerOptions ?? {};
  return {
    baseUrl: opts.baseUrl ?? inherited.baseUrl,
    paths: opts.paths ?? inherited.paths,
  };
}

/** Build structured path rules from every tsconfig in the repo, deepest folder first. */
function parseTsConfigs(tsconfigs: Map<string, string>): ParsedTsConfig[] {
  const configs: ParsedTsConfig[] = [];

  for (const configPath of tsconfigs.keys()) {
    const dir = folderOf(configPath);
    const merged = readTsConfigChain(configPath, tsconfigs);
    const baseUrl = merged.baseUrl ? joinRepoPath(dir, merged.baseUrl) : null;
    const paths: ParsedTsConfig["paths"] = [];

    if (merged.paths) {
      for (const [pattern, targets] of Object.entries(merged.paths)) {
        const star = pattern.indexOf("*");
        paths.push({
          prefix: star === -1 ? pattern : pattern.slice(0, star),
          suffix: star === -1 ? "" : pattern.slice(star + 1),
          hasStar: star !== -1,
          targets,
        });
      }
    }

    if (baseUrl !== null || paths.length > 0) {
      configs.push({ dir, baseUrl, paths });
    }
  }

  // Deepest tsconfig directory wins first so subfolder configs override root config.
  configs.sort((a, b) => b.dir.length - a.dir.length);
  return configs;
}

/** Parse workspace package names from every package.json in the repo. */
function parseWorkspacePackages(packageJsons: Map<string, string>): WorkspacePackage[] {
  const packages: WorkspacePackage[] = [];
  for (const [pkgPath, text] of packageJsons) {
    try {
      const data = JSON.parse(text) as { name?: string; main?: string; module?: string };
      if (typeof data.name === "string" && data.name.trim() !== "") {
        packages.push({
          name: data.name,
          dir: folderOf(pkgPath),
          main: data.module ?? data.main ?? null,
        });
      }
    } catch {
      // Ignore malformed package.json files.
    }
  }
  return packages;
}

/** True when `file` lives inside `dir` (or anywhere in the repo when `dir` is "."). */
function isInDirectory(file: string, dir: string): boolean {
  return dir === "." || file.startsWith(dir + "/");
}

/** Create a resolver function from the commit's file list and config texts. */
export function makeResolver(input: ResolverInput): Resolver {
  const { files } = input;
  const tsConfigs = parseTsConfigs(input.tsconfigs);
  const packages = parseWorkspacePackages(input.packageJsons);

  return (specifier: string, fromFile: string): string | null => {
    // Strip query strings or webpack-style suffixes like "./icon.svg?raw".
    const clean = specifier.split("?")[0].split("#")[0];
    if (clean === "") return null;

    // 1. Relative imports ("./..." or "../...")
    if (clean.startsWith("./") || clean.startsWith("../") || clean === "." || clean === "..") {
      const joined = joinRepoPath(folderOf(fromFile), clean);
      return joined === null ? null : probeFile(joined, files);
    }

    // 2. tsconfig `paths` and `baseUrl`
    for (const cfg of tsConfigs) {
      if (!isInDirectory(fromFile, cfg.dir)) continue;
      const base = cfg.baseUrl ?? cfg.dir;

      for (const rule of cfg.paths) {
        let matchedWildcard: string | null = null;
        if (!rule.hasStar && clean === rule.prefix) {
          matchedWildcard = "";
        } else if (
          rule.hasStar &&
          clean.startsWith(rule.prefix) &&
          clean.endsWith(rule.suffix) &&
          clean.length >= rule.prefix.length + rule.suffix.length
        ) {
          matchedWildcard = clean.slice(rule.prefix.length, clean.length - rule.suffix.length);
        }

        if (matchedWildcard === null) continue;
        for (const target of rule.targets) {
          const substituted = target.replace("*", matchedWildcard);
          const candidate = joinRepoPath(base, substituted);
          if (candidate !== null) {
            const hit = probeFile(candidate, files);
            if (hit !== null) return hit;
          }
        }
      }

      if (cfg.baseUrl !== null) {
        const candidate = joinRepoPath(cfg.baseUrl, clean);
        if (candidate !== null) {
          const hit = probeFile(candidate, files);
          if (hit !== null) return hit;
        }
      }
    }

    // 3. Workspace packages (monorepo package.json names)
    for (const pkg of packages) {
      if (clean === pkg.name) {
        const entryCandidates = [pkg.main, "src/index", "index"].filter(
          (entry): entry is string => entry !== null,
        );
        for (const entry of entryCandidates) {
          const candidate = joinRepoPath(pkg.dir, entry);
          if (candidate !== null) {
            const hit = probeFile(candidate, files);
            if (hit !== null) return hit;
          }
        }
      } else if (clean.startsWith(pkg.name + "/")) {
        const subpath = clean.slice(pkg.name.length + 1);
        const candidate = joinRepoPath(pkg.dir, subpath);
        if (candidate !== null) {
          const hit = probeFile(candidate, files);
          if (hit !== null) return hit;
        }
      }
    }

    return null;
  };
}
