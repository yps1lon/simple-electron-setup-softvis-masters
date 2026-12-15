import "./styles/tokens.css";
import "./styles/app.css";
import { getState, setState, subscribe, type ColourBy, type State, type ViewName } from "./state";
import { drawMatrix } from "./views/matrix";
import { drawPanel } from "./views/panel";
import { drawTreemap } from "./views/treemap";

/**
 * The shell: wires the controls to the state, asks main for a review, and
 * redraws the views whenever the state changes. No drawing happens here.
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
  minSteepness: byId<HTMLInputElement>("min-steepness"),
  minSteepnessValue: byId<HTMLOutputElement>("min-steepness-value"),
  view: byId<HTMLDivElement>("view"),
  panel: byId<HTMLElement>("panel"),
};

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
  setStatus("Reading the pull request…", "busy");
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

ui.viewSwitch.addEventListener("click", (event) => {
  const view = (event.target as HTMLElement).dataset["view"] as ViewName | undefined;
  if (view) setState({ view });
});

ui.stepPrev.addEventListener("click", () => setState({ step: Math.max(0, getState().step - 1) }));
ui.stepNext.addEventListener("click", () => {
  const { step, review } = getState();
  if (review) setState({ step: Math.min(review.steps.length - 1, step + 1) });
});

ui.depth.addEventListener("change", () => setState({ depth: Number(ui.depth.value), selection: null }));
ui.colourBy.addEventListener("change", () => setState({ colourBy: ui.colourBy.value as ColourBy }));
ui.minSteepness.addEventListener("input", () => setState({ minSteepness: Number(ui.minSteepness.value) }));

document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.key === "ArrowLeft") ui.stepPrev.click();
  if (event.key === "ArrowRight") ui.stepNext.click();
  if (event.key === "Escape") setState({ selection: null });
});

// --- state -> screen ---------------------------------------------------------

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
    ? "—"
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
  ui.minSteepnessValue.textContent = state.minSteepness.toFixed(2);

  if (state.view === "treemap") drawTreemap(ui.view, state);
  else drawMatrix(ui.view, state);
  drawPanel(ui.panel, state);
}

subscribe(render);
render(getState());
setStatus("Pick a repository, check the base branch, then Review change.");
