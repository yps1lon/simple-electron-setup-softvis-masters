import type { ImportKind } from "../../shared/types";
import { todo } from "./todo";

/**
 * Reading one file: its imports and the names it declares.
 * Old file to read first: uphill-review/src/engine/imports.ts
 *
 * Parse with the TypeScript compiler API:
 *   import ts from "typescript";
 *   const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, scriptKindFor(path));
 * then walk source.statements (and, for dynamic import() and require(), the
 * whole tree with ts.forEachChild).
 */

export interface RawImport {
  /** What is written in the quotes: "./money", "@/core", "lodash". */
  specifier: string;
  kind: ImportKind;
  /** 1-based line, so a finding can point at the exact statement. */
  line: number;
}

export interface FileFacts {
  imports: RawImport[];
  /**
   * Names declared in the file (functions, classes, interfaces, types, enums,
   * top-level variables, and their exported names), split into lowercase
   * terms: "parseInvoiceLine" -> ["parse", "invoice", "line"]. Keep terms of
   * 3+ letters and drop a small stop list (get, set, the, use, ...).
   * This is the input to semantic cohesion.
   */
  terms: string[];
}

/** .ts .tsx .mts .cts .js .jsx .mjs .cjs, minus .d.ts. */
export function isSourceFile(path: string): boolean {
  return todo("isSourceFile", path);
}

/**
 * Files that are not part of the architecture: tests, stories, fixtures,
 * mocks, generated code, and anything under node_modules, dist or build.
 */
export function isIgnored(path: string): boolean {
  return todo("isIgnored", path);
}

/** Read one file. Null when it does not parse. */
export function analyzeFile(text: string, path: string): FileFacts | null {
  return todo("analyzeFile", text, path);
}

/** camelCase, PascalCase, snake_case and kebab-case into lowercase terms. */
export function splitName(name: string): string[] {
  return todo("splitName", name);
}
