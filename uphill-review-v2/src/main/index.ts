import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { execFile } from "node:child_process";
import * as path from "node:path";
import type { DecisionInput } from "../shared/types";
import { recordDecision, removeDecision, reviewChange } from "./engine/review";

// The main process owns everything that touches disk or git. The renderer
// only asks, through the five channels below (see src/preload/index.ts).

ipcMain.handle("pick-repo", async () => {
  const picked = await dialog.showOpenDialog({ properties: ["openDirectory"] });
  return picked.canceled ? null : picked.filePaths[0];
});

ipcMain.handle("review", (_event, repo: string, baseRef: string) => reviewChange({ repo, baseRef }));

ipcMain.handle("record-decision", (_event, repo: string, input: DecisionInput) => recordDecision(repo, input));

ipcMain.handle("remove-decision", (_event, repo: string, from: string, to: string) =>
  removeDecision(repo, from, to),
);

ipcMain.handle("open-file", async (_event, repo: string, file: string) => {
  const full = path.join(repo, file);
  // Prefer an editor: Windows maps .ts to a video player.
  for (const cli of ["cursor", "code"]) {
    if (await runEditor(cli, full)) return;
  }
  const failure = await shell.openPath(full);
  if (failure !== "") throw new Error(failure);
});

function runEditor(cli: string, file: string): Promise<boolean> {
  const windows = process.platform === "win32";
  return new Promise((resolve) => {
    execFile(windows ? `${cli}.cmd` : cli, [windows ? `"${file}"` : file], { shell: windows }, (error) =>
      resolve(error === null),
    );
  });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    backgroundColor: "#0e0f11",
    title: "Uphill review",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
    },
  });

  // electron-vite sets this in dev so the renderer hot-reloads.
  const devServer = process.env["ELECTRON_RENDERER_URL"];
  if (devServer) {
    win.loadURL(devServer);
  } else {
    win.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => app.quit());
