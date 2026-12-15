import { todo } from "./todo";

/**
 * Turning a specifier ("./money", "@/core/money", "@acme/ui") into a file in
 * the repo, or null for npm packages and anything outside.
 * Old file to read first: uphill-review/src/engine/resolve.ts
 *
 * Order of tries:
 * 1. relative ("./", "../"): join with the importing file's folder
 * 2. tsconfig "paths" and "baseUrl" (from every tsconfig*.json; follow "extends" inside the repo)
 * 3. workspace packages: a package.json "name" inside the repo maps to its folder
 * Then for the candidate path try, in order: as is, + .ts .tsx .js .jsx ...,
 * + /index.ts /index.tsx ..., and ".js" written in an import that is really ".ts".
 */

export type Resolver = (specifier: string, fromFile: string) => string | null;

export interface ResolverInput {
  /** Every source file at this commit, for existence checks. */
  files: Set<string>;
  /** tsconfig path -> its text. */
  tsconfigs: Map<string, string>;
  /** package.json path -> its text. */
  packageJsons: Map<string, string>;
}

export function makeResolver(input: ResolverInput): Resolver {
  return todo("makeResolver", input);
}
