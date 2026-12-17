# Architectural Decision Log

## 2026-12-16 Read git directly via `cat-file --batch` instead of checking out commits
- Problem: We needed to inspect file contents at every commit in a pull request without mutating the user's working tree or waiting minutes for per-file git spawns on repositories like Outline (2,200+ files).
- Options: (1) `git checkout` per commit, (2) spawn `git show` per file, (3) pipe `<commit>:<path>` lines into one `git cat-file --batch` subprocess and slice a raw `Buffer` by byte length.
- Choice: `git cat-file --batch` with a `Buffer` byte cursor. It never touches disk, finishes in under a second, and handles UTF-8 multi-byte characters and embedded newlines accurately via length-prefixed framing.
- Trade-off: Slightly more parsing code than `git show`, and huge monorepos (50k+ files) may later require chunking paths into batches so stdout stays under `MAX_GIT_BUFFER`.
- Edge cases: Handled: empty path list, missing blobs (`null`), multi-byte UTF-8 files (`emoji.ts`). Out of scope for MVP: git submodules and symlinks.
- Nested model level: algorithm
- Read more: `git-cat-file(1)` BATCH OUTPUT section; DDIA Ch. 4 (length-prefixed binary framing).

## 2026-12-16 Instability metric counted in unique files (`Set<string>`) at configurable folder depth
- Problem: Compute Robert C. Martin's Instability `I = Ce / (Ca + Ce)` across folder hierarchies without letting one noisy file with 20 import lines dominate a folder's score.
- Options: (1) Count raw import statements, (2) count unique file pairs, (3) count unique importing files per folder using a `Set<string>` for `Ca` and `Ce`.
- Choice: Unique files per folder (`Set<string>`) merged via `folderAt(file, depth)`. Same-folder imports are ignored, and isolated folders (`Ca + Ce === 0`) default to `I = 0`.
- Trade-off: Loses weight of how many distinct target files one file imports (which is preserved separately on `FolderLink.imports` for arrow thickness).
- Edge cases: Handled: isolated folders, self-imports, duplicate imports from the same file, depth merging, external npm packages ignored by resolver. Deferred: barrel re-export flattening.
- Nested model level: abstraction / algorithm
- Read more: Robert C. Martin, Clean Architecture (Component Coupling, Stable Dependencies Principle).

## 2026-12-16 Replace DSM matrix with D3 Force-Directed Graph and 3-way view toggle
- Problem: Needed a second view beside the Cascaded Treemap to inspect folder dependency topology, with users able to view either view alone or both side by side (never an empty canvas).
- Options: (1) Keep DSM matrix, (2) replace with D3 Force-Directed Graph (`forceLink` + `forceManyBody` + `forceX`/`forceY`) and a segmented `Treemap | Graph | Both` toggle backed by shared `state.selection`.
- Choice: D3 Force-Directed Graph + `Treemap | Graph | Both` toggle. Both views share one `state.ts` store and one `colour.ts` scale (red always means worse), so clicking a node or folder highlights the same target across views and the details panel.
- Trade-off: Force layouts can become cluttered on hundreds of folders at deep depths (mitigated with `minSteepness` filtering, pan/zoom, and `forceCollide`), whereas a matrix scales more predictably in density.
- Edge cases: Handled: disconnected folders kept in view via `forceX`/`forceY`, old D3 simulations stopped via `WeakMap` on redraw/view switch to prevent CPU leaks, window resize re-layout.
- Nested model level: encoding & interaction
- Read more: Munzner, Visualization Analysis and Design (Ch. 6, Ch. 9, Ch. 12); Observable `@d3/force-directed-graph-component`.

## 2026-12-17 Classic cascaded treemap (down-right offset + feDropShadow)
- Problem: The nested treemap only used padding gaps, so parent folders did not read as cards stacked behind their children (the Lü / Fogarty cascade look the thesis view is named for).
- Options: (1) Keep nested padding only, (2) classic cascade after squarify (`heightRight` / `heightBottom`, shrink `x1`/`y1` by `2 * offset * steps`) plus SVG `feDropShadow` on parents, (3) nest child SVG groups under parents and rely on CSS box-shadow.
- Choice: Classic cascade from Observable `@d3/cascaded-treemap` / v1 `offender-map.js`: `paddingOuter === CASCADE_OFFSET`, post-order edge-touch counts, pre-order shrink, `feDropShadow` on nodes with children. `state.depth` clamping, click selection, and arrow `Box` coords stay on the post-cascade rectangles.
- Trade-off: Extra O(n) layout pass; float equality on padded edges can miss a touch if rounding drifts (mitigated with `.round(true)`); deep cascades eat area from leaves.
- Edge cases: Handled: no touching child (0 steps), degenerate rects filtered out, stable sort by value then folder name. Rejected: nesting children inside parent `<g>` for shadow (would complicate arrow midpoints). Out of scope: animated cascade transitions.
- Nested model level: encoding & interaction / algorithm
- Read more: Observable `@d3/cascaded-treemap`; Lü and Fogarty, Cascaded Treemaps; MDN `feDropShadow`.
