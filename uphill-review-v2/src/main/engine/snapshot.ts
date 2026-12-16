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

/** True for tsconfig*.json and package.json outside node_modules. */
function isConfigFile(path: string): boolean {
  if (/(?:^|\/)node_modules(?:\/|$)/.test(path)) return false;
  const base = path.slice(path.lastIndexOf("/") + 1);
  return base === "package.json" || /^tsconfig(?:\..+)?\.json$/i.test(base);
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

/** Build the full import graph of `repo` at `commit` directly from git. */
export function snapshotAt(repo: string, commit: string): Snapshot {
  const allPaths = listFiles(repo, commit);
  const files = allPaths.filter((p) => isSourceFile(p) && !isIgnored(p));
  const configPaths = allPaths.filter(isConfigFile);

  const contents = readFiles(repo, commit, [...files, ...configPaths]);
  const fileSet = new Set(files);

  const tsconfigs = new Map<string, string>();
  const packageJsons = new Map<string, string>();
  for (const cfgPath of configPaths) {
    const text = contents.get(cfgPath);
    if (text == null) continue;
    if (cfgPath.endsWith("package.json")) packageJsons.set(cfgPath, text);
    else tsconfigs.set(cfgPath, text);
  }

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
 * Build the next commit's snapshot from `previous`, re-parsing only changed files.
 * Falls back to a full snapshotAt when files were added/removed or configs changed.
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

  // Config changes can alter how every file resolves imports.
  if (changed.some(isConfigFile)) {
    return snapshotAt(repo, nextCommit);
  }

  const prevFileSet = new Set(previous.files);
  const changedSources = changed.filter((p) => isSourceFile(p) && !isIgnored(p));
  if (changedSources.length === 0) {
    return { ...previous, commit: nextCommit };
  }

  // Added files can change how other files resolve index/path imports.
  if (changedSources.some((p) => !prevFileSet.has(p))) {
    return snapshotAt(repo, nextCommit);
  }

  const configPaths = listFiles(repo, nextCommit).filter(isConfigFile);
  const contents = readFiles(repo, nextCommit, [...changedSources, ...configPaths]);

  // Deleted files also require re-checking imports across the repo.
  if (changedSources.some((p) => contents.get(p) == null)) {
    return snapshotAt(repo, nextCommit);
  }

  const tsconfigs = new Map<string, string>();
  const packageJsons = new Map<string, string>();
  for (const cfgPath of configPaths) {
    const text = contents.get(cfgPath);
    if (text == null) continue;
    if (cfgPath.endsWith("package.json")) packageJsons.set(cfgPath, text);
    else tsconfigs.set(cfgPath, text);
  }

  const resolve = makeResolver({ files: prevFileSet, tsconfigs, packageJsons });
  const changedSet = new Set(changedSources);

  const nextEdges = previous.edges.filter((edge) => !changedSet.has(edge.from));
  const nextTerms: Record<string, string[]> = { ...previous.termsByFile };

  for (const file of changedSources) {
    const text = contents.get(file);
    if (text == null) continue;
    const { edges: fileEdges, terms } = edgesAndTermsForFile(file, text, resolve, prevFileSet);
    nextEdges.push(...fileEdges);
    nextTerms[file] = terms;
  }

  return {
    commit: nextCommit,
    files: previous.files,
    edges: nextEdges,
    termsByFile: nextTerms,
  };
}
