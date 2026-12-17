import "./styles/tokens.css";
import "./styles/app.css";
import { getState, setState, subscribe, type ColourBy, type State, type ViewName } from "./state";
import { drawGraph, stopGraph } from "./views/graph";
import { drawPanel } from "./views/panel";
import { drawTreemap } from "./views/treemap";

/**
 * The shell: wires controls to state, asks main for a review, and redraws the
 * active visualization(s) whenever state changes.
 */

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const ui = {
  pickRepo: byId<HTMLButtonElement>("pick-repo"),
  repoPath: byId<HTMLSpanElement>("repo-path"),
  baseRef: byId<HTMLInputElement>("base-ref"),
  runReview: byId<HTMLButtonElement>("run-review"),
  status: byId<HTMLParagraphElement>("status"),
  viewSwitch: byId<HTMLDivElement>("view-switch"),
  stepPrev: byId<HTMLButtonElement>("step-prev"),
  stepNext: byId<HTMLButtonElement>("step-next"),
  stepLabel: byId<HTMLSpanElement>("step-label"),
  depth: byId<HTMLInputElement>("depth"),
  depthValue: byId<HTMLOutputElement>("depth-value"),
  colourBy: byId<HTMLSelectElement>("colour-by"),
  minSteepness: byId<HTMLInputElement>("min-steepness"),
  minSteepnessValue: byId<HTMLOutputElement>("min-steepness-value"),
  toggleCycles: byId<HTMLButtonElement>("toggle-cycles"),
  view: byId<HTMLDivElement>("view"),
  legend: byId<HTMLDivElement>("legend"),
  panel: byId<HTMLElement>("panel"),
};

/** Remember the last container holding a force simulation so we always stop it before clearing. */
let activeGraphHost: HTMLElement | null = null;

function setStatus(text: string, tone: "info" | "busy" | "error" = "info"): void {
  ui.status.textContent = text;
  ui.status.dataset.tone = tone;
}

// --- controls -> state -------------------------------------------------------

ui.pickRepo.addEventListener("click", async () => {
  const repo = await window.uphill.pickRepo();
  if (repo !== null) setState({ repo, review: null, selection: null });
});

ui.runReview.addEventListener("click", async () => {
  const { repo } = getState();
  if (repo === null) return setStatus("Pick a repository first.", "error");
  setStatus("Reading the pull request...", "busy");
  ui.runReview.disabled = true;
  try {
    const review = await window.uphill.review(repo, ui.baseRef.value.trim() || "main");
    setState({ review, step: review.steps.length - 1, depth: 1, selection: null });
    setStatus(`${review.steps.length - 1} commits since ${review.baseCommit.slice(0, 7)}`);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    ui.runReview.disabled = false;
  }
});

// Segmented toggle guarantees exactly one of "treemap" | "graph" | "both" is always active.
ui.viewSwitch.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-view]");
  const view = button?.dataset["view"] as ViewName | undefined;
  if (view) setState({ view });
});

ui.stepPrev.addEventListener("click", () => setState({ step: Math.max(0, getState().step - 1) }));
ui.stepNext.addEventListener("click", () => {
  const { step, review } = getState();
  if (review) setState({ step: Math.min(review.steps.length - 1, step + 1) });
});

ui.depth.addEventListener("input", () => {
  const depth = Number(ui.depth.value);
  ui.depthValue.textContent = String(depth);
  if (depth === getState().depth) return;
  setState({ depth, selection: null });
});
ui.colourBy.addEventListener("change", () => setState({ colourBy: ui.colourBy.value as ColourBy }));
ui.toggleCycles.addEventListener("click", () => setState({ showCycles: !getState().showCycles }));

// Throttle slider redraws to at most once per animation frame so Both mode stays smooth.
let sliderFrame: number | null = null;
ui.minSteepness.addEventListener("input", () => {
  const value = Number(ui.minSteepness.value);
  ui.minSteepnessValue.textContent = value.toFixed(2);
  if (sliderFrame !== null) return;
  sliderFrame = requestAnimationFrame(() => {
    sliderFrame = null;
    setState({ minSteepness: Number(ui.minSteepness.value) });
  });
});

document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.key === "ArrowLeft") ui.stepPrev.click();
  if (event.key === "ArrowRight") ui.stepNext.click();
  if (event.key === "Escape") setState({ selection: null });
});

// Re-draw when the Electron window resizes so D3 layouts fill the canvas cleanly.
let resizeTimer: ReturnType<typeof setTimeout> | null = null;
window.addEventListener("resize", () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => render(getState()), 120);
});

// --- state -> screen ---------------------------------------------------------

/** Populate the compact bottom legend bar once. */
function renderLegend(): void {
  ui.legend.replaceChildren();
  const items: Array<[string, string, string?]> = [
    ["swatch red", "Worse metric / uphill link"],
    ["swatch blue", "Changed in PR / outgoing selection"],
    ["swatch violet", "Incoming selection"],
    ["swatch amber", "Cycle (ADP)", "cycle"],
  ];
  for (const [cls, text, key] of items) {
    const item = document.createElement("span");
    item.className = "legend-item";
    if (key) item.dataset["legend"] = key;
    const swatch = document.createElement("i");
    swatch.className = cls;
    item.append(swatch, document.createTextNode(text));
    ui.legend.append(item);
  }
}

/** Render treemap, force-directed graph, or both side by side. */
function renderViews(state: State): void {
  if (activeGraphHost) {
    stopGraph(activeGraphHost);
    activeGraphHost = null;
  }

  ui.view.classList.toggle("view-split", state.view === "both");

  if (state.view === "treemap") {
    drawTreemap(ui.view, state);
    return;
  }

  if (state.view === "graph") {
    activeGraphHost = ui.view;
    drawGraph(ui.view, state);
    return;
  }

  // Split mode ("both"): treemap on the left, force-directed graph on the right.
  ui.view.replaceChildren();
  const leftPane = document.createElement("div");
  leftPane.className = "view-pane";
  const rightPane = document.createElement("div");
  rightPane.className = "view-pane";
  ui.view.append(leftPane, rightPane);

  drawTreemap(leftPane, state);
  activeGraphHost = rightPane;
  drawGraph(rightPane, state);
}

function render(state: State): void {
  ui.repoPath.textContent = state.repo ?? "no repository";
  ui.repoPath.title = state.repo ?? "";

  for (const button of ui.viewSwitch.querySelectorAll<HTMLButtonElement>("button")) {
    button.classList.toggle("active", button.dataset["view"] === state.view);
  }

  const review = state.review;
  const step = review?.steps[state.step];
  ui.stepPrev.disabled = !review || state.step === 0;
  ui.stepNext.disabled = !review || state.step === review.steps.length - 1;
  ui.stepLabel.textContent = !review
    ? "-"
    : step?.commit
      ? `${state.step}/${review.steps.length - 1} · ${step.commit.shortHash} ${step.commit.subject}`
      : `0/${review.steps.length - 1} · before the PR`;

  const depthCount = Math.max(1, review?.deepestDepth ?? 1);
  ui.depth.max = String(depthCount);
  ui.depth.disabled = !review;
  ui.depth.value = String(review ? state.depth : 1);
  ui.depthValue.textContent = review ? String(state.depth) : "—";
  ui.minSteepnessValue.textContent = state.minSteepness.toFixed(2);
  ui.toggleCycles.setAttribute("aria-pressed", String(state.showCycles));
  ui.toggleCycles.title = state.showCycles
    ? "Hide cycle outlines and arrows"
    : "Show cycle outlines and arrows";
  ui.legend.querySelector<HTMLElement>("[data-legend='cycle']")?.toggleAttribute("hidden", !state.showCycles);

  renderViews(state);
  drawPanel(ui.panel, state);
}

renderLegend();
subscribe(render);
render(getState());
setStatus("Pick a repository, check the base branch, then Review change.");
