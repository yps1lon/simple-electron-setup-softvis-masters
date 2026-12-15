# uphill-review v2

Rewrite of `../uphill-review`. Same idea, fewer views, four metrics, TypeScript
in every process, built with electron-vite.

Kept: cascaded treemap, matrix, PR commit stepper, side panel, decisions YAML.
Dropped: ladder, history race, list, copy piece, the twelve-month replay.

## Run

```
npm install
npm run dev        # window with hot reload
npm run typecheck  # both halves
```

Try it on the demo repo the old app makes (`cd ../uphill-review && npm run demo`,
then pick `../uphill-review/demo-shop`, base `main`), and on Outline PR #11186
(base `1cc4d879d~1`).

## How it fits together

```
renderer (src/renderer)            preload            main (src/main)
  main.ts  shell + controls  --->  window.uphill  ---> index.ts  IPC handlers
  state.ts one state object                               |
  views/   treemap, matrix, panel                         v
  colour.ts metrics -> colour                         engine/review.ts
                                                          |
                     git.ts -> snapshot.ts (imports.ts, resolve.ts)
                                  |
                     measure.ts  (metrics/instability, relational-cohesion,
                                  semantic-cohesion, cycles)
```

`src/shared/types.ts` is the contract between the two halves. Change it
first, then fix whatever stops compiling.

## The metrics

| Metric | Question | Formula | Where |
|---|---|---|---|
| I | Which way should dependencies point? | Ce / (Ca + Ce), counted in files | metrics/instability.ts |
| H | Is the folder wired together? | (R + 1) / N | metrics/relational-cohesion.ts |
| Semantic cohesion | Is the folder about one thing? | mean cosine of each file's TF-IDF name vector to the folder average | metrics/semantic-cohesion.ts |
| ADP | Are there loops? | folders in a strongly connected component (Tarjan) | metrics/cycles.ts |

Steepness of a link = I(to) - I(from). Above 0 is uphill.

## How they are drawn

- Red always means worse, so switching the colour mode never flips the meaning.
- Treemap: area = files; fill = offence (I), H or semantic cohesion (switch);
  amber dashed outline = in a cycle; blue outline = changed in this PR;
  arrows = links at or above the slider.
- Matrix: rows and columns sorted by I, stablest first, so every uphill link
  sits above the diagonal; red cells = uphill at or above the slider; amber
  outline = inside a cycle; blue dot = imports added by the PR.

## Order of work

Every unwritten function throws "<name> is not written yet", so the status
line tells you where you are.

**Day 1: engine, raw facts**
1. `engine/git.ts`
2. `engine/imports.ts` (imports and terms)
3. `engine/resolve.ts`
4. `engine/snapshot.ts` (snapshotAt first, advance second)

**Day 2: metrics and the first view**
5. `metrics/instability.ts`, `metrics/relational-cohesion.ts`
6. `metrics/cycles.ts`, `metrics/semantic-cohesion.ts`
7. `engine/measure.ts`, `engine/decisions.ts`, `engine/review.ts`
8. `colour.ts` offenceByFolder, `views/treemap.ts`

**Day 3: the rest**
9. `views/matrix.ts`
10. `views/panel.ts` with decisions
11. legend, design pass, run on Outline, hand in

Thursday is the target; Sunday is the buffer.
