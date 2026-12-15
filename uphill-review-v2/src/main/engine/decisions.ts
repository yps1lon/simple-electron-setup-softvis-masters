import type { DecisionRecord, FolderPath } from "../../shared/types";
import { todo } from "./todo";

/**
 * architecture.yaml in the reviewed repo: one record per decided link.
 * Old file to read first: uphill-review/src/engine/decisions.ts
 *
 * Use yaml's parseDocument (not parse) when saving, so comments a person
 * wrote in the file survive. A missing file means no decisions yet.
 * Deciding the same link again replaces its record. Keep records sorted by
 * from, then to, so the file diffs cleanly.
 */

export function readDecisions(file: string): DecisionRecord[] {
  return todo("readDecisions", file);
}

export function saveDecision(file: string, record: DecisionRecord): DecisionRecord[] {
  return todo("saveDecision", file, record);
}

export function deleteDecision(file: string, from: FolderPath, to: FolderPath): DecisionRecord[] {
  return todo("deleteDecision", file, from, to);
}
