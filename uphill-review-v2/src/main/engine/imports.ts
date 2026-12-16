import ts from "typescript";
import type { ImportKind } from "../../shared/types";

/** One raw import statement found in a file before path resolution. */
export interface RawImport {
  /** What is written in the quotes: "./money", "@/core", "lodash". */
  specifier: string;
  kind: ImportKind;
  /** 1-based line number in the file. */
  line: number;
}

/** Imports and semantic name terms extracted from one source file. */
export interface FileFacts {
  imports: RawImport[];
  terms: string[];
}

const SOURCE_EXT = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i;
const DECLARATION_EXT = /\.d\.[cm]?ts$/i;

const IGNORED_PATH =
  /(?:^|\/)(?:node_modules|dist|build|out|\.next|coverage|__tests__|__mocks__|__fixtures__|__snapshots__|migrations)(?:\/|$)|\.(?:test|spec|stories|story|generated|min)\.[cm]?[jt]sx?$/i;

const STOP_WORDS = new Set([
  "get", "set", "has", "the", "and", "for", "use", "from", "with", "into",
  "data", "item", "items", "type", "types", "props", "state", "value", "values",
  "index", "default", "utils", "util", "helper", "helpers", "config", "options",
  "result", "error", "input", "output", "params", "args", "list", "map",
]);

/** True for JS/TS source files, excluding TypeScript `.d.ts` declaration files. */
export function isSourceFile(path: string): boolean {
  return SOURCE_EXT.test(path) && !DECLARATION_EXT.test(path);
}

/** True for tests, stories, generated files, build outputs, and dependencies. */
export function isIgnored(path: string): boolean {
  return IGNORED_PATH.test(path);
}

/** Split camelCase, PascalCase, snake_case, and kebab-case into lowercase terms. */
export function splitName(name: string): string[] {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ");

  const terms: string[] = [];
  for (const part of spaced.trim().split(/\s+/)) {
    const word = part.toLowerCase();
    if (word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word)) {
      terms.push(word);
    }
  }
  return terms;
}

/** Pick the right TypeScript parser ScriptKind based on file extension. */
function scriptKindFor(path: string): ts.ScriptKind {
  const lower = path.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

/** Convert a TypeScript AST character offset into a 1-based line number. */
function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/** True when an import declaration only brings in TypeScript types. */
function isTypeOnlyImport(decl: ts.ImportDeclaration): boolean {
  const clause = decl.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    const elements = clause.namedBindings.elements;
    return elements.length > 0 && elements.every((el) => el.isTypeOnly);
  }
  return false;
}

/** Collect declared identifier names from a top-level statement for semantic terms. */
function collectDeclaredNames(stmt: ts.Statement, out: string[]): void {
  if (
    (ts.isFunctionDeclaration(stmt) ||
      ts.isClassDeclaration(stmt) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isEnumDeclaration(stmt)) &&
    stmt.name
  ) {
    out.push(stmt.name.text);
    return;
  }

  if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name)) out.push(decl.name.text);
    }
  }
}

/** Parse one JS/TS file with the TypeScript compiler API and extract imports + terms. */
export function analyzeFile(text: string, path: string): FileFacts | null {
  let source: ts.SourceFile;
  try {
    source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, scriptKindFor(path));
  } catch {
    return null;
  }

  const imports: RawImport[] = [];
  const declaredNames: string[] = [];

  for (const stmt of source.statements) {
    collectDeclaredNames(stmt, declaredNames);

    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      imports.push({
        specifier: stmt.moduleSpecifier.text,
        kind: isTypeOnlyImport(stmt) ? "type-only" : "load-time",
        line: lineOf(source, stmt),
      });
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      imports.push({
        specifier: stmt.moduleSpecifier.text,
        kind: stmt.isTypeOnly ? "type-only" : "re-export",
        line: lineOf(source, stmt),
      });
    }
  }

  // Walk the full AST for dynamic import("...") and CommonJS require("...").
  const walk = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const firstArg = node.arguments[0];
      if (ts.isStringLiteralLike(firstArg)) {
        const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
        if (isDynamicImport || isRequire) {
          imports.push({
            specifier: firstArg.text,
            kind: "deferred",
            line: lineOf(source, node),
          });
        }
      }
    }
    ts.forEachChild(node, walk);
  };
  ts.forEachChild(source, walk);

  const terms: string[] = [];
  for (const name of declaredNames) {
    terms.push(...splitName(name));
  }

  return { imports, terms };
}
