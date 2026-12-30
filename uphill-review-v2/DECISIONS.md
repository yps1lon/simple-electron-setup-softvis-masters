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

## 2026-12-18 Hierarchical edge bundling on treemap and directional Crimson/Green link colours
- Problem: Straight dependency arrows on the treemap created heavy visual clutter and could not show import direction at a glance without clicking a folder; clicking a folder on the treemap also hid non-uphill links whenever `minSteepness > 0`.
- Options: (1) Force-directed edge bundling (FDEB, slow `O(E^2)` and non-deterministic), (2) Holten (2006) hierarchical edge bundling via `d3.curveBundle.beta(0.85)` routed through the treemap folder ancestors, (3) keep straight arrows with thicker arrowheads.
- Choice: Option 2 on the treemap only (force-directed graph stays straight). Added per-link `userSpaceOnUse` SVG gradients from Crimson (`#ff4d6d`, outgoing) to Green (`#22c55e`, incoming) in both views, plus instant hover and click highlighting in solid Crimson/Green. Opposite bidirectional links (`A -> B` and `B -> A`) offset intermediate control points to the right-hand lane so opposing flows stay separate; dense views (> 12 arrows) use translucent strands (`opacity: 0.42`) and hide inline count badges to prevent center clumping.
- Trade-off: Crimson/green has lower hue separability for deuteranopia (mitigated by directional arrowheads, opposing lanes, and hover/click isolation), and single-metric tile red was deepened (`#b8373e`) so bright crimson arrows stay visible over red tiles.
- Edge cases: Handled: horizontal/vertical zero-bbox gradients via `gradientUnits="userSpaceOnUse"`, `fill: none` on curved glow/hit paths, bidirectional lane separation, no PR glow on step 0 (`commit === null`), showing all crossing links on folder selection regardless of `minSteepness`. Out of scope: interactive beta slider.
- Nested model level: encoding & interaction
- Read more: Holten (2006), *Hierarchical Edge Bundles: Visualization of Adjacency Relations in Hierarchical Data* (IEEE TVCG); D3 Graph Gallery `bundle.html`; MDN `gradientUnits`.

## 2026-12-18 Optional 2-metric bivariate choropleth folder colouring (3x3 dark-adapted Blue/Purple matrix)
- Problem: Single-metric colouring forced users to toggle back and forth to see whether a folder had bad Instability offence (I), weak cohesion (H / semantic), or both simultaneously, and the initial Red/Blue/Magenta matrix collided with foreground arrow hues.
- Options: (1) Continuous 2D RGB colour interpolation (hard for readers to invert accurately), (2) 3x3 quantile bivariate choropleth (flickers across commits when many folders tie at 0), (3) 3x3 fixed-threshold (`1/3`, `2/3`) bivariate choropleth on a cool Blue/Purple/Ice-Lavender ramp (zero hue overlap with Crimson/Green arrows and Amber cycles) with optional second dropdown and live 3x3 SVG legend.
- Choice: Option 3. Single metric stays the default (neutral -> deep red); picking a second metric activates the 3x3 Blue/Purple matrix (Cerulean Blue `#2b82c9` = Metric 1 worse, Vivid Purple `#7e3af2` = Metric 2 worse, Bright Ice-Lavender `#e2d4ff` = both high / equally offending, neutral dark surface = both low, hatched = missing metric).
- Trade-off: Quantizing into 3 tiers hides tiny numeric differences within a tier (still visible in tooltips and the details panel) and adds a second colour scale to learn (mitigated by the inline 3x3 legend).
- Edge cases: Handled: disabling duplicate metric selection in dropdown 2, auto-resetting dropdown 2 when dropdown 1 matches it, null metric hatching (`#hatch` added to Graph SVG too so solo Graph mode works), stable colours across PR commit stepping. Out of scope: custom quantile breakpoints.
- Nested model level: encoding & interaction
- Read more: Observable `@observablehq/plot-bivariate-choropleth-explained`; Joshua Stevens, *Bivariate Choropleth Maps: A How-to Guide*; Munzner Ch. 10 (Map Color and Other Channels).

## 2026-12-18 Offload git/AST review to Electron utilityProcess and increment added/deleted files
- Problem: Replaying `HEAD~40` on Outline (2,253 files) froze the Electron window because `reviewChange` ran synchronously on the main process event loop, and `snapshot.ts` fell back to a full `snapshotAt` re-parse whenever any single commit added or deleted a `.ts` file or bumped a `package.json` dependency. Furthermore, Node `worker_threads` inside Electron 40 on Windows can stall when piping large `execFileSync` stdin buffers (`git cat-file --batch`).
- Options: (1) Rewrite all of `git.ts` to async `execFile` on the main thread (still blocks main during synchronous TypeScript AST parsing), (2) Node `worker_threads` (stalled in Electron 40 on Windows during large `cat-file --batch` stdin), (3) Electron's `utilityProcess.fork` (`src/main/review-worker.ts`) with progress IPC + incremental file add/delete in `snapshot.ts`.
- Choice: Option 3. Running `reviewChange` in an isolated Electron `utilityProcess` gives git and TypeScript AST parsing their own OS process and event loop, keeps Electron's window message pump completely unblocked, streams live commit progress to the status bar, and cleanly kills stale workers on retry/quit. Updating `advance()` to handle file adds/deletes and non-resolution `package.json` bumps incrementally cuts 40-commit replay time significantly.
- Trade-off: Adds one Rollup entry (`out/main/review-worker.js`) and IPC serialization of the final `Review` payload across the process boundary; adding a file that shadows an existing unedited file's barrel import is not re-resolved until that importer changes.
- Edge cases: Handled: worker cancellation on overlapping review requests or app quit, worker stderr capture and error propagation, flushing IPC before main kills the child, deleted-target edge cleanup (`!deleted.has(edge.to)`), `tsconfig` and workspace `package.json` (`name`/`main`/`module`) full fallback. Out of scope: persistent cross-session cache.
- Nested model level: algorithm
- Read more: Electron `utilityProcess` docs; Node.js `child_process` docs.

## 2026-12-19 Relational Cohesion (H) visual parity, isolated-file breakdown, and collapsible Display menu
- Problem: After implementing `relationalCohesionByFolder`, single-metric `H` mode looked visually flat compared to Instability (`I`): tooltips omitted `H`, tiles showed no inline `H` score, the toolbar slider only filtered unrelated `I` arrows, `panel.ts` only showed `Steepest uphill links`, and Holten edge bundling `beta` was hardcoded at `0.85`.
- Options: (1) Keep `H` as tile fill only, (2) add a second permanent toolbar row for `H` and bundling controls (crowds canvas height), (3) repurpose the primary slider for `H below` in single-metric `H` mode, add inline tile readouts + tooltips + clickable isolated files (`Abdeen2014`), and tuck bundling `beta` + arrow visibility + secondary steepness into a collapsible `Display` popover menu.
- Choice: Option 3. Keeps the toolbar single-row while giving `H` interactive threshold filtering (`0..3`, default `1.5`), muted cross-folder arrows in single-metric `H` mode, clickable isolated-file inspection (`isolatedFiles` + up to 12 `isolatedExamples` in `measure.ts`), and an interactive Holten `beta` slider (`0.00..1.00`) inside a click-to-open/close `Display` menu.
- Trade-off: Adds two optional fields (`isolatedFiles`, `isolatedExamples` capped at 12) to `FolderMetrics`, and hides arrow steepness inside the `Display` menu while in single-metric `H` mode.
- Edge cases: Handled: `cohesionThreshold <= 0` guarded against divide-by-zero (`0 / 0`), `bundleBeta` clamped to `[0, 1]`, popover closes on outside click or `Escape`, tile score readout suppressed on narrow/parent tiles to avoid text overflow, optional `isolatedFiles` keeps existing unit test fixtures valid. Out of scope: persisting Display settings across app restarts.
- Nested model level: encoding & interaction / abstraction
- Read more: `Abdeen2014_Package_Blueprint.pdf`; `Paixao2018_Empirical_Study_Cohesion_Coupling.pdf`; Holten (2006) *Hierarchical Edge Bundles* (`beta` parameter); see `RESEARCH_TRACE.md`.

## 2026-12-30 Iterative Tarjan's SCC for ADP folder cycles and Display cycle toggle
- Problem: `metrics/cycles.ts` was still stubbed on `main`, leaving amber cycle outlines, amber cycle arrows, and panel cycle readouts inert even though `origin/Ludvik` (`48685c7`) had already implemented cycle detection before the Display menu and bundled arrows landed.
- Options: (1) Recursive Tarjan's SCC (risks stack overflow on deep graphs), (2) Kosaraju's two-pass SCC (needs building a reversed graph), (3) iterative Tarjan's SCC ported from `origin/Ludvik` with deterministic sorted output + `showCycles` toggle tucked into the collapsible `Display` popover.
- Choice: Option 3. One linear `O(V + E)` pass with an explicit stack, deterministic `cycleId` ordering across runs, `showCycles` inside `Display` so the toolbar stays single-row, and full cycle member lists (`cycle.join(", ")`) in `panel.ts` and folder tooltips.
- Trade-off: Slightly more state bookkeeping than recursive Tarjan's, and when a folder is both changed in the PR and in a cycle, amber still takes outline precedence until `Show cycle marks (ADP)` is unchecked.
- Edge cases: Handled: empty graph, chains with no loops, self-loops excluded (`component.length >= 2`), duplicate edges, multi-folder cycles (size 2 and 3+), deterministic sorting. Out of scope: highlighting individual shortest feedback arcs to break a cycle.
- Nested model level: algorithm / encoding & interaction
- Read more: Robert Tarjan (1972), *Depth-First Search and Linear Graph Algorithms*; Robert C. Martin, *Clean Architecture* (Acyclic Dependencies Principle).

## 2026-12-30 Semantic cohesion via smoothed TF-IDF and exact mean pairwise cosine (`ConCoh`)
- Problem: `metrics/semantic-cohesion.ts` returned `null` for every folder, leaving the Semantic colour mode hatched and `panel.ts` showing `"stub (TODO)"`. Naive cosine to folder centroid also inflates small 2-file folders with zero shared words to `1 / sqrt(2) = 0.71` because each file makes up half of the centroid.
- Options: (1) Naive cosine similarity to folder centroid (`||S|| / k`, suffers from `1 / sqrt(k)` self-inclusion bias), (2) brute-force `O(k^2)` pairwise cosine loops per folder, (3) smoothed TF-IDF (`log((D + 1) / (df + 1)) + 1`, unit L2 vectors) + exact mean pairwise cosine (`ConCoh`, Candela et al. 2016) computed in linear `O(T)` time via the identity `(||S||^2 - k) / (k * (k - 1))`.
- Choice: Option 3. Gives exact `0.00` for disjoint files and `1.00` for identical files regardless of folder size `k`, avoids `O(k^2)` blowup on large folders, matches `Candela2016_Cohesion_Coupling_Remodularization.pdf` directly, and uses smoothed IDF so shared terms in small repos never collapse to zero weight.
- Trade-off: Identifier splitting (`imports.ts`) uses camelCase/snake_case + stop-words without a full Porter stemmer, so inflected forms (e.g. `invoice` vs `invoicing`) remain distinct terms.
- Edge cases: Handled: empty repos, single-file folders (`null`), folders with `< 2` named files such as barrel-only folders (`null`), ubiquitous terms across every file (smoothed IDF >= 1), floating-point drift clamped to `[0, 1]`, depth merging. Out of scope: Porter stemming and comment/string-literal text extraction.
- Nested model level: abstraction / algorithm
- Read more: `Candela2016_Cohesion_Coupling_Remodularization.pdf`; `Bavota2013_Developers_Perception_of_Coupling.pdf`; `OCinneide2012_Experimental_Assessment_Software_Metrics.pdf`; Manning, Raghavan & Schutze, *Introduction to Information Retrieval* (Ch. 6, TF-IDF and Cosine Similarity).

## 2026-12-30 Comment-preserving `architecture.yaml` persistence and panel decision controls
- Problem: `engine/decisions.ts` was stubbed and `panel.ts` had no UI to record or undo architectural decisions (`meant`, `move`, `flip`) on links.
- Options: (1) JSON file (no human comments, noisy diffs), (2) `yaml.stringify` from plain JS objects (wipes out hand-written comments on every save), (3) `yaml.parseDocument` AST editing ported from v1 + inline decision buttons, optional note, undo, and `grew` warning in `panel.ts`.
- Choice: Option 3. Preserves human comments and ordering in `architecture.yaml`, replaces duplicate `(from, to)` entries in place, and flags a `meant` link again (`grew` amber tag + warning) once its import count rises above the recorded baseline.
- Trade-off: Slightly more YAML AST code (`isMap`, `isSeq`, `YAMLSeq`) than plain `stringify`, and decisions are keyed by `(from, to)` at the selected depth rather than individual file paths.
- Edge cases: Handled: missing `architecture.yaml` (returns `[]` without creating a file on read/delete), empty or whitespace notes omitted, malformed entries skipped, invalid YAML syntax throws an error with the file path, async button disabling + error display in `panel.ts`. Out of scope: automatic PR comment generation.
- Nested model level: domain / encoding & interaction
- Read more: `yaml` package `parseDocument` API docs; `uphill-review` v1 `src/engine/decisions.ts`.


