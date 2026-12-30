import * as fs from "node:fs";
import { isMap, isSeq, parseDocument, YAMLSeq } from "yaml";
import type { Decision, DecisionRecord, FolderPath } from "../../shared/types";

/**
 * The intended architecture as an output: a YAML file of decisions, one per
 * folder link that an author judged. There is no spec to write up front.
 *
 * The file is edited as a YAML document AST rather than re-serialised from
 * scratch, so comments and hand-edited structure survive updates.
 */

const KEY = "decisions";

const NEW_FILE = [
  "# Intended architecture, recorded one decision at a time.",
  "#",
  "# Each entry is a folder link that turned uphill in a change and what",
  "# the author decided: meant, move, or flip.",
  "# `imports` records how many file imports the link had when judged;",
  "# a link marked meant is flagged again only when it grows past that.",
  "",
].join("\n");

const VALID_DECISIONS: readonly Decision[] = ["meant", "move", "flip"];

/** Read saved architectural decisions from `architecture.yaml` (or [] if absent). */
export function readDecisions(file: string): DecisionRecord[] {
  if (!fs.existsSync(file)) return [];
  const doc = parseDocument(fs.readFileSync(file, "utf8"));
  if (doc.errors.length > 0) {
    throw new Error(`${file}: ${doc.errors[0].message}`);
  }
  const raw: unknown = doc.toJS();
  if (raw === null || typeof raw !== "object") return [];
  const list = (raw as Record<string, unknown>)[KEY];
  if (!Array.isArray(list)) return [];

  const records: DecisionRecord[] = [];
  for (const item of list) {
    const record = toRecord(item);
    if (record !== null) records.push(record);
  }
  return records;
}

/** Save or replace the decision for `(record.from, record.to)`; returns all decisions. */
export function saveDecision(file: string, record: DecisionRecord): DecisionRecord[] {
  return editDecisions(file, (seq, add) => {
    removePair(seq, record.from, record.to);
    const entry: Record<string, string | number> = {
      from: record.from,
      to: record.to,
      decision: record.decision,
      imports: record.imports,
      by: record.by,
      date: record.date,
    };
    const trimmedNote = record.note?.trim() ?? "";
    if (trimmedNote !== "") entry.note = trimmedNote;
    add(entry);
  });
}

/** Delete the decision for `(from, to)` from `architecture.yaml`; returns all decisions. */
export function deleteDecision(file: string, from: FolderPath, to: FolderPath): DecisionRecord[] {
  if (!fs.existsSync(file)) return [];
  return editDecisions(file, (seq) => removePair(seq, from, to));
}

function editDecisions(
  file: string,
  change: (seq: YAMLSeq, add: (entry: Record<string, string | number>) => void) => void,
): DecisionRecord[] {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : NEW_FILE;
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    throw new Error(`${file}: ${doc.errors[0].message}`);
  }
  let seq: unknown = doc.get(KEY, true);
  if (!isSeq(seq)) {
    seq = new YAMLSeq(doc.schema);
    doc.set(KEY, seq);
  }
  const list = seq as YAMLSeq;
  change(list, (entry) => list.items.push(doc.createNode(entry)));
  fs.writeFileSync(file, doc.toString(), "utf8");
  return readDecisions(file);
}

function removePair(seq: YAMLSeq, from: FolderPath, to: FolderPath): void {
  seq.items = seq.items.filter(
    (item) => !(isMap(item) && item.get("from") === from && item.get("to") === to),
  );
}

function toRecord(item: unknown): DecisionRecord | null {
  if (item === null || typeof item !== "object") return null;
  const obj = item as Record<string, unknown>;
  const text = (key: string): string => {
    const v = obj[key];
    return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  };
  const decision = text("decision") as Decision;
  const from = text("from");
  const to = text("to");
  if (from === "" || to === "" || !VALID_DECISIONS.includes(decision)) return null;

  const note = text("note").trim();
  const record: DecisionRecord = {
    from,
    to,
    decision,
    imports: typeof obj.imports === "number" && Number.isFinite(obj.imports) ? obj.imports : 0,
    by: text("by"),
    date: text("date"),
  };
  if (note !== "") record.note = note;
  return record;
}
