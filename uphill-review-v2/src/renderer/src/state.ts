import type { FolderPath, Level, Review, Step } from "../../shared/types";

/**
 * The whole UI state in one object. Views never keep their own copy of what
 * is selected: they read it here and call setState, and every view redraws
 * from the same state. That keeps clicks in the treemap and force-directed
 * graph in sync.
 */

export type ViewName = "treemap" | "graph" | "both";
export type ColourBy = "offence" | "cohesion" | "semantic";

export type Selection =
  | { kind: "folder"; folder: FolderPath }
  | { kind: "link"; from: FolderPath; to: FolderPath }
  | null;

export interface State {
  repo: string | null;
  review: Review | null;
  view: ViewName;
  /** Index into review.steps. */
  step: number;
  /** 1..review.deepestDepth. */
  depth: number;
  colourBy: ColourBy;
  /** Optional second metric for 3x3 bivariate choropleth colouring (null = single metric). */
  colourBySecond: ColourBy | null;
  /** Links less steep than this are not counted or drawn. */
  minSteepness: number;
  /** Relational cohesion H below this threshold counts as weakly wired. */
  cohesionThreshold: number;
  /** Holten (2006) hierarchical edge bundling strength (0 = straight, 1 = tightest). */
  bundleBeta: number;
  /** Whether cross-folder dependency arrows/links are shown in overview. */
  showArrows: boolean;
  /** Whether amber cycle (ADP) outlines and arrow marks are shown. */
  showCycles: boolean;
  selection: Selection;
}

let state: State = {
  repo: null,
  review: null,
  view: "treemap",
  step: 0,
  depth: 1,
  colourBy: "offence",
  colourBySecond: null,
  minSteepness: 0.2,
  cohesionThreshold: 1.5,
  bundleBeta: 0.85,
  showArrows: true,
  showCycles: true,
  selection: null,
};

type Listener = (state: State) => void;
const listeners = new Set<Listener>();

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The step on screen, or null before a review. */
export function currentStep(s: State = state): Step | null {
  return s.review?.steps[s.step] ?? null;
}

/** The level on screen: current step at current depth. */
export function currentLevel(s: State = state): Level | null {
  return currentStep(s)?.levels[s.depth - 1] ?? null;
}
