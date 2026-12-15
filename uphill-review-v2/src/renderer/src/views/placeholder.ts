/** Shown in place of a view that is not written yet. Delete when no view uses it. */
export function placeholder(container: HTMLElement, title: string, where: string): void {
  container.replaceChildren();
  const box = document.createElement("div");
  box.className = "placeholder";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const note = document.createElement("p");
  note.className = "muted mono";
  note.textContent = where;
  box.append(heading, note);
  container.append(box);
}
