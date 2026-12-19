import type { FileEdge, ImportKind, Snapshot } from "../../shared/types";
import { listFiles, readFiles } from "./git";
import { analyzeFile, isIgnored, isSourceFile } from "./imports";
import { makeResolver, type Resolver } from "./resolve";

/** Strongest import kind wins when two files have multiple import statements. */
const KIND_RANK: Record<ImportKind, number> = {
  "load-time": 4,
  "re-export": 3,
  deferred: 2,
  "type-only": 1,
};

/** True for tsconfig*.json outside node_modules. */
function isTsConfigFile(path: string): boolean {
  if (/(?:^|\/)node_modules(?:\/|$)/.test(path)) return false;
  const base = path.slice(path.lastIndexOf("/") + 1);
  return /^tsconfig(?:\..+)?\.json$/i.test(base);
}

/** True for package.json outside node_modules. */
function isPackageJsonFile(path: string): boolean {
  if (/(?:^|\/)node_modules(?:\/|$)/.test(path)) return false;
  const base = path.slice(path.lastIndexOf("/") + 1);
  return base === "package.json";
}

/** True for tsconfig*.json and package.json outside node_modules. */
function isConfigFile(path: string): boolean {
  return isTsConfigFile(path) || isPackageJsonFile(path);
}

/** Extract only the package.json fields that affect import resolution. */
function packageResolutionKey(text: string | null | undefined): string {
  if (text == null) return "";
  try {
    const data = JSON.parse(text) as { name?: string; main?: string; module?: string };
    return `${data.name ?? ""}\0${data.main ?? ""}\0${data.module ?? ""}`;
  } catch {
    return "";
  }
}

/** Extract deduplicated outgoing edges and terms for one source file. */
function edgesAndTermsForFile(
  file: string,
  text: string,
  resolve: Resolver,
  fileSet: Set<string>,
): { edges: FileEdge[]; terms: string[] } {
  const facts = analyzeFile(text, file);
  if (!facts) return { edges: [], terms: [] };

  const strongestByTarget = new Map<string, ImportKind>();
  for (const imp of facts.imports) {
    const target = resolve(imp.specifier, file);
    if (target === null || target === file || !fileSet.has(target)) continue;

    const existing = strongestByTarget.get(target);
    if (!existing || KIND_RANK[imp.kind] > KIND_RANK[existing]) {
      strongestByTarget.set(target, imp.kind);
    }
  }

  const edges: FileEdge[] = [];
  for (const [to, kind] of strongestByTarget) {
    edges.push({ from: file, to, kind });
  }
  return { edges, terms: facts.terms };
}

/** Build a resolver from config file contents at `commit`. */
function readConfigs(
  repo: string,
  commit: string,
  configPaths: string[],
  preloaded?: Map<string, string | null>,
): { tsconfigs: Map<string, string>; packageJsons: Map<string, string> } {
  const contents = preloaded ?? readFiles(repo, commit, configPaths);
  const tsconfigs = new Map<string, string>();
  const packageJsons = new Map<string, string>();
  for (const cfgPath of configPaths) {
    const text = contents.get(cfgPath);
    if (text == null) continue;
    if (cfgPath.endsWith("package.json")) packageJsons.set(cfgPath, text);
    else tsconfigs.set(cfgPath, text);
  }
  return { tsconfigs, packageJsons };
}

/** Build the full import graph of `repo` at `commit` directly from git. */
export function snapshotAt(repo: string, commit: string): Snapshot {
  const allPaths = listFiles(repo, commit);
  const files = allPaths.filter((p) => isSourceFile(p) && !isIgnored(p));
  const configPaths = allPaths.filter(isConfigFile);

  const contents = readFiles(repo, commit, [...files, ...configPaths]);
  const fileSet = new Set(files);
  const { tsconfigs, packageJsons } = readConfigs(repo, commit, configPaths, contents);

  const resolve = makeResolver({ files: fileSet, tsconfigs, packageJsons });
  const edges: FileEdge[] = [];
  const termsByFile: Record<string, string[]> = {};

  for (const file of files) {
    const text = contents.get(file);
    if (text == null) continue;
    const { edges: fileEdges, terms } = edgesAndTermsForFile(file, text, resolve, fileSet);
    edges.push(...fileEdges);
    termsByFile[file] = terms;
  }

  return { commit, files, edges, termsByFile };
}

/**
 * Build the next commit's snapshot from `previous`, re-parsing only changed,
 * added, or deleted source files. Falls back to a full `snapshotAt` only when
 * `tsconfig*.json` or `package.json` changed (which can alter resolution rules
 * across the entire repository).
 */
export function advance(
  repo: string,
  previous: Snapshot,
  nextCommit: string,
  changed: string[],
): Snapshot {
  if (changed.length === 0) {
    return { ...previous, commit: nextCommit };
  }

  // tsconfig changes can alter path aliases across the whole repo.
  if (changed.some(isTsConfigFile)) {
    return snapshotAt(repo, nextCommit);
  }

  // Only re-parse the whole repo for package.json if workspace entry fields changed.
  const changedPackages = changed.filter(isPackageJsonFile);
  if (changedPackages.length > 0) {
    const prevPkgs = readFiles(repo, previous.commit, changedPackages);
    const nextPkgs = readFiles(repo, nextCommit, changedPackages);
    const resolutionChanged = changedPackages.some(
      (p) => packageResolutionKey(prevPkgs.get(p)) !== packageResolutionKey(nextPkgs.get(p)),
    );
    if (resolutionChanged) {
      return snapshotAt(repo, nextCommit);
    }
  }

  const changedSources = changed.filter((p) => isSourceFile(p) && !isIgnored(p));
  if (changedSources.length === 0) {
    return { ...previous, commit: nextCommit };
  }

  const configPaths = listFiles(repo, nextCommit).filter(isConfigFile);
  const contents = readFiles(repo, nextCommit, [...changedSources, ...configPaths]);

  const nextFileSet = new Set(previous.files);
  const deleted = new Set<string>();
  const liveChanged: string[] = [];

  for (const file of changedSources) {
    if (contents.get(file) == null) {
      nextFileSet.delete(file);
      deleted.add(file);
    } else {
      nextFileSet.add(file);
      liveChanged.push(file);
    }
  }

  const { tsconfigs, packageJsons } = readConfigs(repo, nextCommit, configPaths, contents);
  const resolve = makeResolver({ files: nextFileSet, tsconfigs, packageJsons });
  const changedSet = new Set(changedSources);

  // Drop stale edges from modified/deleted files and edges targeting deleted files.
  const nextEdges = previous.edges.filter(
    (edge) => !changedSet.has(edge.from) && !deleted.has(edge.to),
  );
  const nextTerms: Record<string, string[]> = { ...previous.termsByFile };
  for (const file of deleted) {
    delete nextTerms[file];
  }

  for (const file of liveChanged) {
    const text = contents.get(file);
    if (text == null) continue;
    const { edges: fileEdges, terms } = edgesAndTermsForFile(file, text, resolve, nextFileSet);
    nextEdges.push(...fileEdges);
    nextTerms[file] = terms;
  }

  return {
    commit: nextCommit,
    files: [...nextFileSet].sort(),
    edges: nextEdges,
    termsByFile: nextTerms,
  };
}
