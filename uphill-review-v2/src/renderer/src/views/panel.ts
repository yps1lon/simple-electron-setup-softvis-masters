import type { State } from "../state";

/**
 * The side panel: what the selection is, in numbers, and what to do about it.
 * Old file to read first: uphill-review/src/renderer/panel.js
 *
 * Folder selected:
 * - its four metrics: I (with Ca, Ce), H (with R, N), semantic cohesion, and
 *   which cycle it is in with the other folders of that cycle
 * - its uphill links out and in, each clickable (selects the link)
 *
 * Link selected:
 * - from -> to, steepness now and at the start of the PR, imports (+added)
 * - the example file imports; clicking one calls window.uphill.openFile
 * - Meant / Move / Flip buttons -> window.uphill.recordDecision, then put
 *   the returned records into state.review.decisions; show an existing
 *   decision with an Undo (removeDecision)
 *
 * Nothing selected: the PR summary (commits, agent-assisted commits, new
 * uphill links, cycles at this depth).
 */
export function drawPanel(container: HTMLElement, state: State): void {
  container.replaceChildren();
  const heading = document.createElement("h2");
  heading.textContent = state.selection === null ? "Nothing selected" : "Selection";
  const note = document.createElement("p");
  note.className = "muted";
  note.textContent = "drawPanel in src/renderer/src/views/panel.ts is not written yet.";
  container.append(heading, note);
}
