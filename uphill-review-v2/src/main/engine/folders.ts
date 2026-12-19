import type { FolderPath } from "../../shared/types";

/** A file's folder: its directory, "." for a file at the repository root. */
export function folderOf(file: string): FolderPath {
  const cut = file.lastIndexOf("/");
  return cut === -1 ? "." : file.slice(0, cut);
}

/** How many path segments a folder has. "." is 0, "src/core" is 2. */
export function depthOf(folder: FolderPath): number {
  return folder === "." ? 0 : folder.split("/").length;
}

/** A folder merged to its first `depth` segments: mergeFolder("src/core/money", 1) is "src". */
export function mergeFolder(folder: FolderPath, depth: number): FolderPath {
  if (folder === ".") return folder;
  const parts = folder.split("/");
  return parts.length <= depth ? folder : parts.slice(0, depth).join("/");
}

/** The folder a file counts toward at a given depth. */
export function folderAt(file: string, depth: number): FolderPath {
  return mergeFolder(folderOf(file), depth);
}

/** One string key for a link, for Maps and Sets. */
export function linkKey(from: FolderPath, to: FolderPath): string {
  return from + "\0" + to;
}

/**
 * A parent folder importing its own subfolder (an entrypoint or barrel file) is
 * uphill almost by construction, so we distinguish it from cross-module links.
 * In the ten-codebase replay 45% of new uphill links were parent-to-child.
 */
export function linkKind(from: FolderPath, to: FolderPath): "cross-module" | "parent-to-child" {
  return from === "." || to.startsWith(from + "/") ? "parent-to-child" : "cross-module";
}
