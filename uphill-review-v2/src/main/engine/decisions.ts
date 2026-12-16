import type { DecisionRecord, FolderPath } from "../../shared/types";

/**
 * Read saved architectural decisions from `architecture.yaml`.
 * MVP stub: returns [] so reviews run without YAML persistence yet.
 */
export function readDecisions(file: string): DecisionRecord[] {
  // TODO(me): Parse `file` with yaml.parseDocument when it exists.
  void file;
  return [];
}

/** Save or replace a decision record in `architecture.yaml`. */
export function saveDecision(file: string, record: DecisionRecord): DecisionRecord[] {
  // TODO(me): Update `file` in place using yaml.parseDocument so comments survive.
  void file;
  return [record];
}

/** Delete a decision record for `(from, to)` from `architecture.yaml`. */
export function deleteDecision(file: string, from: FolderPath, to: FolderPath): DecisionRecord[] {
  // TODO(me): Remove matching record from `file` and write it back.
  void file;
  void from;
  void to;
  return [];
}
