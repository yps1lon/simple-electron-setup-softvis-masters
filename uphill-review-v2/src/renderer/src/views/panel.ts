import type {
  Decision,
  DecisionRecord,
  FolderLink,
  FolderMetrics,
  FolderPath,
  Level,
  Step,
} from "../../../shared/types";
import { currentLevel, currentStep, getState, setState, type State } from "../state";

const DECISION_LABEL: Record<Decision, string> = {
  meant: "Meant",
  move: "Fix: move",
  flip: "Fix: flip",
};

function findDecision(
  decisions: DecisionRecord[],
  from: FolderPath,
  to: FolderPath,
): DecisionRecord | null {
  return decisions.find((d) => d.from === from && d.to === to) ?? null;
}

/** Create a small DOM element with optional class and text. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Add a label / value row to a definition list. */
function addMetricRow(dl: HTMLDListElement, label: string, value: string): void {
  const row = el("div", "metric");
  row.append(el("dt", undefined, label), el("dd", undefined, value));
  dl.append(row);
}

/** Render clickable link rows (e.g. steepest uphill links or a folder's in/out links). */
function renderLinkList(
  title: string,
  links: FolderLink[],
  decisions: DecisionRecord[],
  limit = 12,
): HTMLElement {
  const section = el("section", "panel-section");
  section.append(el("h3", "panel-heading", `${title} (${links.length})`));

  if (links.length === 0) {
    section.append(el("p", "muted", "None at this threshold."));
    return section;
  }

  const list = el("ul", "panel-list");
  for (const link of links.slice(0, limit)) {
    const li = el("li");
    const button = el("button", "panel-item");
    button.type = "button";
    const route = el("span", "mono", `${link.from} -> ${link.to}`);
    const tags = el("span", "panel-tags");
    const saved = findDecision(decisions, link.from, link.to);
    if (saved) {
      const grew = saved.decision === "meant" && link.imports > saved.imports;
      tags.append(
        el("span", grew ? "tag amber" : "tag blue", grew ? "grew" : saved.decision),
      );
    }
    const badgeClass = link.steepness > 0 ? "tag red" : "tag";
    const badge = el("span", badgeClass, `${link.steepness >= 0 ? "+" : ""}${link.steepness.toFixed(2)}`);
    tags.append(badge);
    button.append(route, tags);
    button.addEventListener("click", () => {
      setState({ selection: { kind: "link", from: link.from, to: link.to } });
    });
    li.append(button);
    list.append(li);
  }
  section.append(list);
  return section;
}

/** Render clickable folder rows ranked by lowest Relational Cohesion (H). */
function renderCohesionList(
  title: string,
  entries: Array<{ folder: FolderPath; metrics: FolderMetrics }>,
  threshold: number,
  limit = 12,
): HTMLElement {
  const section = el("section", "panel-section");
  section.append(el("h3", "panel-heading", `${title} (${entries.length})`));

  if (entries.length === 0) {
    section.append(el("p", "muted", `All folders meet H >= ${threshold.toFixed(2)}.`));
    return section;
  }

  const list = el("ul", "panel-list");
  for (const { folder, metrics } of entries.slice(0, limit)) {
    const li = el("li");
    const button = el("button", "panel-item");
    button.type = "button";
    const name = el("span", "mono", folder);
    const badge = el("span", "tag red", metrics.relationalCohesion.toFixed(2));
    button.append(name, badge);
    button.addEventListener("click", () => {
      setState({ selection: { kind: "folder", folder } });
    });
    li.append(button);
    list.append(li);
  }
  section.append(list);
  return section;
}

/** Render clickable folder rows ranked by lowest Semantic Cohesion (ConCoh). */
function renderSemanticList(
  title: string,
  entries: Array<{ folder: FolderPath; score: number }>,
  limit = 12,
): HTMLElement {
  const section = el("section", "panel-section");
  section.append(el("h3", "panel-heading", `${title} (${entries.length})`));

  if (entries.length === 0) {
    section.append(el("p", "muted", "No folders with 2+ named files at this depth."));
    return section;
  }

  const list = el("ul", "panel-list");
  for (const { folder, score } of entries.slice(0, limit)) {
    const li = el("li");
    const button = el("button", "panel-item");
    button.type = "button";
    const name = el("span", "mono", folder);
    const badge = el("span", score < 0.3 ? "tag red" : "tag", score.toFixed(2));
    button.append(name, badge);
    button.addEventListener("click", () => {
      setState({ selection: { kind: "folder", folder } });
    });
    li.append(button);
    list.append(li);
  }
  section.append(list);
  return section;
}

/** Render the PR summary when nothing is selected. */
function renderSummary(container: HTMLElement, state: State, step: Step, level: Level): void {
  const review = state.review!;
  container.append(el("h2", undefined, "PR Summary"));

  const commitSteps = review.steps.slice(1);
  const agentCommits = commitSteps.filter((s) => s.commit?.authorClass === "agent").length;

  const dl = el("dl");
  addMetricRow(dl, "Base commit", review.baseCommit.slice(0, 7));
  addMetricRow(dl, "Commits shown", String(commitSteps.length));
  addMetricRow(dl, "Agent commits", String(agentCommits));
  addMetricRow(dl, `Folders (depth ${level.depth})`, String(Object.keys(level.folders).length));

  const hasH = state.colourBy === "cohesion" || state.colourBySecond === "cohesion";
  const hasI = state.colourBy === "offence" || state.colourBySecond === "offence";
  const hasS = state.colourBy === "semantic" || state.colourBySecond === "semantic";
  const threshold = state.cohesionThreshold;

  const lowCohesion = hasH
    ? Object.entries(level.folders)
        .filter(([, metrics]) => metrics.relationalCohesion < threshold)
        .map(([folder, metrics]) => ({ folder, metrics }))
        .sort(
          (a, b) =>
            a.metrics.relationalCohesion - b.metrics.relationalCohesion ||
            b.metrics.files - a.metrics.files ||
            a.folder.localeCompare(b.folder),
        )
    : [];

  const semanticRanked = hasS
    ? Object.entries(level.folders)
        .filter(([, metrics]) => metrics.semanticCohesion !== null)
        .map(([folder, metrics]) => ({ folder, score: metrics.semanticCohesion! }))
        .sort((a, b) => a.score - b.score || a.folder.localeCompare(b.folder))
    : [];

  const uphillLinks =
    hasI || (!hasH && !hasS)
      ? level.links.filter((l) => l.steepness > 0 && l.steepness >= state.minSteepness)
      : [];

  if (hasH) {
    addMetricRow(dl, `Low cohesion (H < ${threshold.toFixed(2)})`, String(lowCohesion.length));
  }
  if (hasS) {
    const lowSemanticCount = semanticRanked.filter((e) => e.score < 0.3).length;
    addMetricRow(dl, "Low semantic (< 0.30)", String(lowSemanticCount));
  }
  if (hasI || (!hasH && !hasS)) {
    addMetricRow(
      dl,
      `Uphill links (>= ${state.minSteepness.toFixed(2)})`,
      String(uphillLinks.length),
    );
  }
  addMetricRow(dl, "Changed folders", String(step.foldersChangedSinceStart.length));
  addMetricRow(dl, "Cycles (ADP)", String(level.cycles.length));
  if (review.decisions.length > 0) {
    addMetricRow(dl, "Recorded decisions", String(review.decisions.length));
  }
  container.append(dl);

  const activeMetrics = [state.colourBy, state.colourBySecond].filter(
    (m, idx, arr): m is NonNullable<typeof m> => m !== null && arr.indexOf(m) === idx,
  );
  const limit = activeMetrics.length > 1 ? 6 : 12;

  for (const metric of activeMetrics) {
    if (metric === "cohesion") {
      container.append(renderCohesionList("Lowest cohesion folders (H)", lowCohesion, threshold, limit));
    } else if (metric === "semantic") {
      container.append(renderSemanticList("Lowest semantic cohesion", semanticRanked, limit));
    } else {
      container.append(renderLinkList("Steepest uphill links", uphillLinks, review.decisions, limit));
    }
  }
}

/** Find a folder's metrics at the current depth or its own depth. */
function findFolderMetrics(folder: FolderPath, step: Step, current: Level) {
  if (current.folders[folder]) {
    return { level: current, metrics: current.folders[folder] };
  }
  const depth = folder === "." ? 1 : folder.split("/").length;
  const level = step.levels[Math.min(depth, step.levels.length) - 1];
  const metrics = level?.folders[folder];
  return level && metrics ? { level, metrics } : null;
}

/** Render details for one selected folder. */
function renderFolder(
  container: HTMLElement,
  state: State,
  step: Step,
  level: Level,
  folder: FolderPath,
): void {
  const found = findFolderMetrics(folder, step, level);
  container.append(el("h2", "mono", folder));

  if (!found) {
    container.append(el("p", "muted", "Folder does not exist at this commit."));
    return;
  }

  const { level: folderLevel, metrics } = found;
  const dl = el("dl");
  addMetricRow(dl, "Files (N)", String(metrics.files));
  addMetricRow(dl, "Instability (I)", metrics.instability.toFixed(2));
  addMetricRow(dl, "Afferent files (Ca)", String(metrics.afferent));
  addMetricRow(dl, "Efferent files (Ce)", String(metrics.efferent));
  addMetricRow(dl, "Internal imports (R)", String(metrics.internalImports));
  addMetricRow(dl, "Relational cohesion (H)", metrics.relationalCohesion.toFixed(2));
  if (metrics.isolatedFiles !== undefined) {
    const wired = Math.max(0, metrics.files - metrics.isolatedFiles);
    addMetricRow(dl, "Wired / isolated files", `${wired} / ${metrics.isolatedFiles}`);
  }
  addMetricRow(
    dl,
    "Semantic cohesion",
    metrics.semanticCohesion === null ? "n/a (<2 named files)" : metrics.semanticCohesion.toFixed(2),
  );
  const cycle = metrics.cycleId === null ? null : folderLevel.cycles[metrics.cycleId];
  addMetricRow(dl, "Cycle (ADP)", cycle ? cycle.join(", ") : "none");
  container.append(dl);

  // Inside-folder breakdown (Abdeen et al. 2014): surface files with 0 internal imports.
  const isolatedExamples = metrics.isolatedExamples ?? [];
  if ((metrics.isolatedFiles ?? 0) > 0 && isolatedExamples.length > 0) {
    const isoSection = el("section", "panel-section");
    isoSection.append(
      el("h3", "panel-heading", `Isolated files (0 internal imports) (${metrics.isolatedFiles})`),
    );
    const list = el("ul", "panel-list");
    const prefix = folder === "." ? "" : `${folder}/`;
    for (const file of isolatedExamples) {
      const li = el("li");
      const btn = el("button", "panel-item");
      btn.type = "button";
      const rel = prefix && file.startsWith(prefix) ? file.slice(prefix.length) : file;
      btn.append(el("span", "mono", rel), el("span", "tag", "isolated"));
      btn.title = `Open ${file}`;
      btn.addEventListener("click", () => {
        if (state.repo) void window.uphill.openFile(state.repo, file);
      });
      li.append(btn);
      list.append(li);
    }
    isoSection.append(list);
    container.append(isoSection);
  }

  const decisions = state.review?.decisions ?? [];
  const outgoing = folderLevel.links.filter((l) => l.from === folder);
  const incoming = folderLevel.links.filter((l) => l.to === folder);
  container.append(renderLinkList("Imports out (efferent)", outgoing, decisions));
  container.append(renderLinkList("Imported by (afferent)", incoming, decisions));
}

/** Render architecture.yaml decision controls for the selected folder link. */
function renderDecisionSection(state: State, link: FolderLink): HTMLElement {
  const section = el("section", "panel-section");
  section.append(el("h3", "panel-heading", "Decision (architecture.yaml)"));

  const review = state.review!;
  const saved = findDecision(review.decisions, link.from, link.to);
  const grew = saved !== null && saved.decision === "meant" && link.imports > saved.imports;
  const errorLine = el("p", "decision-error");
  errorLine.hidden = true;

  const updateDecisions = (decisions: DecisionRecord[]) => {
    const latest = getState().review;
    if (latest) {
      setState({ review: { ...latest, decisions } });
    }
  };

  if (saved !== null) {
    const summary = el("p", "decision-state");
    const noteText = saved.note ? ` ("${saved.note}")` : "";
    summary.textContent =
      `Recorded: ${DECISION_LABEL[saved.decision]}${noteText} ` +
      `at ${saved.imports} imports, by ${saved.by} on ${saved.date}.`;
    section.append(summary);

    if (grew) {
      section.append(
        el(
          "p",
          "decision-warn",
          `This link was marked meant at ${saved.imports} imports and now has ${link.imports}. Record an updated decision if needed.`,
        ),
      );
    }

    const undo = el("button", "btn", "Undo decision");
    undo.type = "button";
    undo.addEventListener("click", async () => {
      if (!state.repo) return;
      undo.disabled = true;
      errorLine.hidden = true;
      try {
        const next = await window.uphill.removeDecision(state.repo, link.from, link.to);
        updateDecisions(next);
      } catch (err) {
        undo.disabled = false;
        errorLine.textContent = err instanceof Error ? err.message : String(err);
        errorLine.hidden = false;
      }
    });
    section.append(undo);
  }

  if (saved === null || grew) {
    const noteInput = el("input", "decision-note");
    noteInput.type = "text";
    noteInput.placeholder = "Note (optional)";
    noteInput.setAttribute("aria-label", "Optional note for architectural decision");

    const row = el("div", "decision-buttons");
    const choices: Array<[Decision, string, string]> = [
      ["meant", "Meant", "Keep this link: stays quiet in later reviews until it grows."],
      ["move", "Fix: move", "Move the imported code down to a stabler folder."],
      ["flip", "Fix: flip", "Invert the dependency using an interface, type, or event."],
    ];
    const buttons: HTMLButtonElement[] = [];

    for (const [decision, label, title] of choices) {
      const btn = el("button", "btn", label);
      btn.type = "button";
      btn.title = title;
      btn.addEventListener("click", async () => {
        if (!state.repo) return;
        for (const b of buttons) b.disabled = true;
        errorLine.hidden = true;
        try {
          const next = await window.uphill.recordDecision(state.repo, {
            from: link.from,
            to: link.to,
            decision,
            imports: link.imports,
            note: noteInput.value.trim() || undefined,
          });
          updateDecisions(next);
        } catch (err) {
          for (const b of buttons) b.disabled = false;
          errorLine.textContent = err instanceof Error ? err.message : String(err);
          errorLine.hidden = false;
        }
      });
      buttons.push(btn);
      row.append(btn);
    }

    section.append(row, noteInput);
  }

  section.append(errorLine);
  return section;
}

/** Render details for one selected folder-to-folder link. */
function renderLink(
  container: HTMLElement,
  state: State,
  step: Step,
  current: Level,
  from: FolderPath,
  to: FolderPath,
): void {
  const link =
    current.links.find((l) => l.from === from && l.to === to) ??
    step.levels.flatMap((lvl) => lvl.links).find((l) => l.from === from && l.to === to);

  container.append(el("h2", "mono", `${from} -> ${to}`));

  if (!link) {
    container.append(el("p", "muted", "Link does not exist at this commit."));
    return;
  }

  const dl = el("dl");
  addMetricRow(dl, "Steepness I(to) - I(from)", link.steepness.toFixed(2));
  addMetricRow(
    dl,
    "Steepness at PR start",
    link.steepnessAtStart === null ? "new link" : link.steepnessAtStart.toFixed(2),
  );
  addMetricRow(
    dl,
    "File imports",
    link.importsAdded > 0 ? `${link.imports} (+${link.importsAdded} in PR)` : String(link.imports),
  );
  addMetricRow(
    dl,
    "Dependency type",
    link.kind === "parent-to-child" ? "Parent -> child (entrypoint/barrel)" : "Cross-module",
  );
  container.append(dl);
  container.append(renderDecisionSection(state, link));

  const section = el("section", "panel-section");
  section.append(el("h3", "panel-heading", `Example file imports (${link.examples.length})`));
  const list = el("ul", "panel-list");
  for (const edge of link.examples) {
    const li = el("li");
    const btn = el("button", "panel-item");
    btn.type = "button";
    btn.append(el("span", "mono", `${edge.from} -> ${edge.to}`), el("span", "tag", edge.kind));
    btn.addEventListener("click", () => {
      if (state.repo) void window.uphill.openFile(state.repo, edge.from);
    });
    li.append(btn);
    list.append(li);
  }
  section.append(list);
  container.append(section);
}

/** Draw the side panel for the current selection (or PR summary when nothing is selected). */
export function drawPanel(container: HTMLElement, state: State): void {
  container.replaceChildren();
  const step = currentStep(state);
  const level = currentLevel(state);

  if (!state.review || !step || !level) {
    container.append(
      el("h2", undefined, "Ready"),
      el("p", "muted", "Pick a git repo (such as ../outline), set base (e.g. 1cc4d879d~1), and click Review change."),
    );
    return;
  }

  if (state.selection === null) {
    renderSummary(container, state, step, level);
  } else if (state.selection.kind === "folder") {
    renderFolder(container, state, step, level, state.selection.folder);
  } else {
    renderLink(container, state, step, level, state.selection.from, state.selection.to);
  }
}
