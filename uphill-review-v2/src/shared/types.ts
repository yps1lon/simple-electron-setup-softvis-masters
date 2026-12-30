/**
 * The contract between the engine (main process) and the views (renderer).
 *
 * This file imports nothing. Both sides are written against these shapes,
 * so change them here first and then fix whatever stops compiling.
 *
 * Vocabulary used everywhere:
 * - folder:  a file's own directory, "." for files at the repository root
 * - depth:   how many path segments folders are merged to. At depth 1,
 *            "src/core/money" counts as "src". The deepest depth keeps
 *            every folder on its own.
 * - step:    one state of the code. Step 0 is the code where the branch left
 *            the base (git merge-base); each later step is one commit of the
 *            pull request.
 * - link:    all file imports from one folder to another, at one depth
 */

export type FolderPath = string;

// ---------------------------------------------------------------------------
// Raw facts from git and the parser

export type ImportKind = "type-only" | "deferred" | "load-time" | "re-export";

/** One file importing another. Both paths repo-relative, forward slashes. */
export interface FileEdge {
  from: string;
  to: string;
  kind: ImportKind;
}

/** The import graph of the code at one commit. */
export interface Snapshot {
  commit: string;
  /** Every source file that counts (tests, stories, generated code left out). */
  files: string[];
  edges: FileEdge[];
  /** Per file: the names it declares, split into lowercase terms (for semantic cohesion). */
  termsByFile: Record<string, string[]>;
}

export type AuthorClass = "agent" | "human" | "bot";

export interface CommitRef {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  /** ISO date. */
  date: string;
  authorClass: AuthorClass;
  /** Agent names found in author or Co-authored-by lines, e.g. ["Claude"]. */
  agentTools: string[];
}

// ---------------------------------------------------------------------------
// The four metrics, per folder, per depth, per step

export interface FolderMetrics {
  /** Files in this folder at this depth (subfolders merged in). */
  files: number;

  /** I: Ca = files outside that import something in here. */
  afferent: number;
  /** I: Ce = files in here that import something outside. */
  efferent: number;
  /** I = Ce / (Ca + Ce). 0 when nothing crosses the border. Which way should dependencies point? */
  instability: number;

  /** H: R = file imports that stay inside this folder. */
  internalImports: number;
  /** H = (R + 1) / N. Is the folder wired together? */
  relationalCohesion: number;
  /** Count of files in this folder with 0 internal same-folder imports (Abdeen 2014). */
  isolatedFiles?: number;
  /** Up to 12 example isolated file paths inside this folder for click-to-open inspection. */
  isolatedExamples?: string[];

  /**
   * Mean pairwise cosine similarity (ConCoh, Candela et al. 2016) over
   * unit-length TF-IDF name vectors in the folder, 0..1. Is the folder about
   * one thing? Null when fewer than two files have names to compare.
   */
  semanticCohesion: number | null;

  /** ADP: id of the cycle (strongly connected component) this folder is in, null when in none. Are there loops? */
  cycleId: number | null;
}

export interface FolderLink {
  from: FolderPath;
  to: FolderPath;
  /** File imports behind the link. */
  imports: number;
  /** I(to) - I(from). Above 0 is uphill: a stabler folder relies on a less stable one. */
  steepness: number;
  /** Steepness at step 0, same depth. Null when the link did not exist then. */
  steepnessAtStart: number | null;
  /** File imports the pull request added to this link so far (0 at step 0). */
  importsAdded: number;
  /** True when both ends are in the same cycle. */
  inCycle: boolean;
  /** "parent-to-child" when `to` is inside `from` (an entrypoint or barrel re-exporting its subfolder). */
  kind: "cross-module" | "parent-to-child";
  /** Up to five file imports behind the link, so it can be checked by hand. */
  examples: FileEdge[];
}

export interface Level {
  depth: number;
  folders: Record<FolderPath, FolderMetrics>;
  /** Every link, uphill or not, steepest first. */
  links: FolderLink[];
  /** Each cycle as its folders, sorted; index = cycleId. */
  cycles: FolderPath[][];
}

export interface Step {
  /** Null for step 0. */
  commit: CommitRef | null;
  foldersChangedInThisStep: FolderPath[];
  foldersChangedSinceStart: FolderPath[];
  /** levels[0] is depth 1, the last is the deepest depth. */
  levels: Level[];
}

// ---------------------------------------------------------------------------
// Decisions on uphill links, kept in architecture.yaml in the reviewed repo

export type Decision = "meant" | "move" | "flip";

export interface DecisionRecord {
  from: FolderPath;
  to: FolderPath;
  decision: Decision;
  /** File imports behind the link when decided; a "meant" link is flagged again only past this. */
  imports: number;
  /** git user.name of whoever decided. */
  by: string;
  /** ISO date. */
  date: string;
  note?: string;
}

// ---------------------------------------------------------------------------
// What one review hands to the renderer

export interface Review {
  repo: string;
  baseRef: string;
  /** Where the branch left the base. */
  baseCommit: string;
  headCommit: string;
  /**
   * Every folder at any step, with the most files it ever holds. The treemap
   * is laid out from this once, so rectangles stay put while stepping.
   */
  layoutFolders: { folder: FolderPath; files: number }[];
  deepestDepth: number;
  steps: Step[];
  /** True when the PR had more commits than are shown (an even spread is kept). */
  someCommitsSkipped: boolean;
  decisions: DecisionRecord[];
}

// ---------------------------------------------------------------------------
// The bridge (preload exposes this as window.uphill)

export interface DecisionInput {
  from: FolderPath;
  to: FolderPath;
  decision: Decision;
  imports: number;
  note?: string;
}

export interface UphillApi {
  pickRepo(): Promise<string | null>;
  review(repo: string, baseRef: string): Promise<Review>;
  onReviewProgress(listener: (message: string) => void): () => void;
  recordDecision(repo: string, input: DecisionInput): Promise<DecisionRecord[]>;
  removeDecision(repo: string, from: FolderPath, to: FolderPath): Promise<DecisionRecord[]>;
  openFile(repo: string, file: string): Promise<void>;
}
