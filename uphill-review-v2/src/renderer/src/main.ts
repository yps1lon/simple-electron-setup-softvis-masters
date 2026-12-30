import "./styles/tokens.css";
import "./styles/app.css";
import { BIVARIATE_GRID, COLOUR_LABEL } from "./colour";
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
  depth: byId<HTMLSelectElement>("depth"),
  colourBy: byId<HTMLSelectElement>("colour-by"),
  colourBySecond: byId<HTMLSelectElement>("colour-by-2"),
  steepnessField: byId<HTMLLabelElement>("steepness-field"),
  minSteepness: byId<HTMLInputElement>("min-steepness"),
  minSteepnessValue: byId<HTMLOutputElement>("min-steepness-value"),
  cohesionField: byId<HTMLLabelElement>("cohesion-field"),
  cohesionThreshold: byId<HTMLInputElement>("cohesion-threshold"),
  cohesionThresholdValue: byId<HTMLOutputElement>("cohesion-threshold-value"),
  displayMenuWrap: byId<HTMLDivElement>("display-menu-wrap"),
  displayMenuBtn: byId<HTMLButtonElement>("display-menu-btn"),
  displayMenu: byId<HTMLDivElement>("display-menu"),
  bundleBeta: byId<HTMLInputElement>("bundle-beta"),
  bundleBetaValue: byId<HTMLOutputElement>("bundle-beta-value"),
  showArrows: byId<HTMLInputElement>("show-arrows"),
  showCycles: byId<HTMLInputElement>("show-cycles"),
  menuSteepnessRow: byId<HTMLLabelElement>("menu-steepness-row"),
  menuSteepness: byId<HTMLInputElement>("menu-steepness"),
  menuSteepnessValue: byId<HTMLOutputElement>("menu-steepness-value"),
  menuCohesionRow: byId<HTMLLabelElement>("menu-cohesion-row"),
  menuCohesion: byId<HTMLInputElement>("menu-cohesion"),
  menuCohesionValue: byId<HTMLOutputElement>("menu-cohesion-value"),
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

// Stream live worker progress messages into the top status bar while reviewing.
window.uphill.onReviewProgress((message) => setStatus(message, "busy"));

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

ui.depth.addEventListener("change", () => setState({ depth: Number(ui.depth.value), selection: null }));
ui.colourBy.addEventListener("change", () => {
  const next = ui.colourBy.value as ColourBy;
  const currentSecond = getState().colourBySecond;
  setState({
    colourBy: next,
    colourBySecond: currentSecond === next ? null : currentSecond,
  });
});
ui.colourBySecond.addEventListener("change", () => {
  const raw = ui.colourBySecond.value;
  setState({ colourBySecond: raw === "none" ? null : (raw as ColourBy) });
});

/** Wire a range input + output readout to a state field, throttled to animation frames. */
function bindRangeSlider(
  input: HTMLInputElement,
  output: HTMLOutputElement,
  apply: (value: number) => void,
): void {
  let frame: number | null = null;
  input.addEventListener("input", () => {
    output.textContent = Number(input.value).toFixed(2);
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      apply(Number(input.value));
    });
  });
}

bindRangeSlider(ui.minSteepness, ui.minSteepnessValue, (v) => setState({ minSteepness: v }));
bindRangeSlider(ui.menuSteepness, ui.menuSteepnessValue, (v) => setState({ minSteepness: v }));
bindRangeSlider(ui.cohesionThreshold, ui.cohesionThresholdValue, (v) =>
  setState({ cohesionThreshold: v }),
);
bindRangeSlider(ui.menuCohesion, ui.menuCohesionValue, (v) => setState({ cohesionThreshold: v }));
bindRangeSlider(ui.bundleBeta, ui.bundleBetaValue, (v) => setState({ bundleBeta: v }));

ui.showArrows.addEventListener("change", () => {
  setState({ showArrows: ui.showArrows.checked });
});
ui.showCycles.addEventListener("change", () => {
  setState({ showCycles: ui.showCycles.checked });
});

// Collapsible Display menu (click button to toggle, click outside or Escape to close).
function setDisplayMenuOpen(open: boolean): void {
  ui.displayMenu.hidden = !open;
  ui.displayMenuBtn.setAttribute("aria-expanded", String(open));
  ui.displayMenuBtn.classList.toggle("active", open);
}

ui.displayMenuBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  setDisplayMenuOpen(ui.displayMenu.hidden);
});

document.addEventListener("click", (event) => {
  if (!ui.displayMenu.hidden && !ui.displayMenuWrap.contains(event.target as Node)) {
    setDisplayMenuOpen(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !ui.displayMenu.hidden) {
    setDisplayMenuOpen(false);
    return;
  }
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

/** Build a compact 3x3 SVG swatch grid for the bivariate choropleth legend. */
function makeBivariateGridSvg(m1: ColourBy, m2: ColourBy): SVGSVGElement {
  const svgNS = "http://www.w3.org/2000/svg";
  const cell = 10;
  const size = cell * 3;
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "bivariate-grid");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));

  const title = document.createElementNS(svgNS, "title");
  title.textContent =
    `Horizontal (left -> right): ${COLOUR_LABEL[m1]} badness (blue)\n` +
    `Vertical (bottom -> top): ${COLOUR_LABEL[m2]} badness (purple)\n` +
    `Top-right (ice-lavender): both high`;
  svg.append(title);

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", String(col * cell));
      rect.setAttribute("y", String((2 - row) * cell));
      rect.setAttribute("width", String(cell));
      rect.setAttribute("height", String(cell));
      rect.setAttribute("fill", BIVARIATE_GRID[row][col]);
      svg.append(rect);
    }
  }
  return svg;
}

/** Populate the bottom legend bar to match single-metric or 2-metric bivariate mode. */
function renderLegend(state: State): void {
  ui.legend.replaceChildren();

  const appendSwatch = (cls: string, text: string) => {
    const item = document.createElement("span");
    item.className = "legend-item";
    const swatch = document.createElement("i");
    swatch.className = cls;
    item.append(swatch, document.createTextNode(text));
    ui.legend.append(item);
  };

  if (state.colourBySecond !== null && state.colourBySecond !== state.colourBy) {
    const gridWrap = document.createElement("span");
    gridWrap.className = "legend-item";
    gridWrap.append(makeBivariateGridSvg(state.colourBy, state.colourBySecond));
    ui.legend.append(gridWrap);

    appendSwatch("swatch bivariate-m1", `${COLOUR_LABEL[state.colourBy]} worse`);
    appendSwatch("swatch bivariate-m2", `${COLOUR_LABEL[state.colourBySecond]} worse`);
    appendSwatch("swatch bivariate-both", "Both high");
  } else {
    appendSwatch("swatch red", "Worse metric");
  }

  appendSwatch("swatch crimson", "Outgoing imports");
  appendSwatch("swatch green", "Incoming imports");
  appendSwatch("swatch blue", "Changed in PR");
  if (state.showCycles) {
    appendSwatch("swatch amber", "Cycle (ADP)");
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

  const depthCount = review?.deepestDepth ?? 0;
  if (ui.depth.options.length !== depthCount) {
    ui.depth.replaceChildren(
      ...Array.from({ length: depthCount }, (_, i) => new Option(String(i + 1), String(i + 1))),
    );
  }
  ui.depth.value = String(state.depth);
  ui.depth.disabled = !review;
  ui.colourBy.value = state.colourBy;
  ui.colourBySecond.value = state.colourBySecond ?? "none";
  for (const option of ui.colourBySecond.options) {
    option.disabled = option.value === state.colourBy;
  }

  // Place active metric slider(s) on the toolbar and inactive one(s) inside Display.
  const hasI = state.colourBy === "offence" || state.colourBySecond === "offence";
  const hasH = state.colourBy === "cohesion" || state.colourBySecond === "cohesion";
  const steepnessOnToolbar = !(hasH && !hasI);
  const cohesionOnToolbar = hasH;

  ui.steepnessField.hidden = !steepnessOnToolbar;
  ui.menuSteepnessRow.hidden = steepnessOnToolbar;
  ui.cohesionField.hidden = !cohesionOnToolbar;
  ui.menuCohesionRow.hidden = cohesionOnToolbar;

  const steepStr = String(state.minSteepness);
  const steepLabel = state.minSteepness.toFixed(2);
  ui.minSteepness.value = steepStr;
  ui.minSteepnessValue.textContent = steepLabel;
  ui.menuSteepness.value = steepStr;
  ui.menuSteepnessValue.textContent = steepLabel;

  const cohStr = String(state.cohesionThreshold);
  const cohLabel = state.cohesionThreshold.toFixed(2);
  ui.cohesionThreshold.value = cohStr;
  ui.cohesionThresholdValue.textContent = cohLabel;
  ui.menuCohesion.value = cohStr;
  ui.menuCohesionValue.textContent = cohLabel;

  ui.bundleBeta.value = String(state.bundleBeta);
  ui.bundleBetaValue.textContent = state.bundleBeta.toFixed(2);
  ui.showArrows.checked = state.showArrows;
  ui.showCycles.checked = state.showCycles;

  renderLegend(state);
  renderViews(state);
  drawPanel(ui.panel, state);
}

subscribe(render);
render(getState());
setStatus("Pick a repository, check the base branch, then Review change.");
