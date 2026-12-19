import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  utilityProcess,
  type UtilityProcess,
} from "electron";
import { execFile } from "node:child_process";
import * as path from "node:path";
import type { DecisionInput, Review } from "../shared/types";
import { recordDecision, removeDecision } from "./engine/review";
import type { WorkerMessage } from "./review-worker";

// The main process owns everything that touches disk or git. Heavy git/AST
// review work runs in an Electron utilityProcess (isolated Node child process)
// so Electron's UI and Windows message loop never freeze during large replays.

let activeReviewProcess: UtilityProcess | null = null;

function stopActiveReview(): void {
  if (activeReviewProcess) {
    activeReviewProcess.kill();
    activeReviewProcess = null;
  }
}

function runReviewInUtilityProcess(
  repo: string,
  baseRef: string,
  onProgress: (message: string) => void,
): Promise<Review> {
  stopActiveReview();

  return new Promise((resolve, reject) => {
    const workerPath = path.join(__dirname, "review-worker.js");
    const child = utilityProcess.fork(workerPath, [], { stdio: "pipe" });
    activeReviewProcess = child;
    let settled = false;
    let stderrText = "";

    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      if (activeReviewProcess === child) activeReviewProcess = null;
      cb();
    };

    child.stderr?.on("data", (chunk: Buffer) => {
      stderrText += chunk.toString("utf8");
      console.error("[review-worker]", chunk.toString("utf8"));
    });

    child.on("message", (msg: WorkerMessage) => {
      if (msg.type === "progress") {
        onProgress(msg.message);
      } else if (msg.type === "done") {
        finish(() => {
          child.kill();
          resolve(msg.review);
        });
      } else if (msg.type === "error") {
        finish(() => {
          child.kill();
          reject(new Error(msg.message));
        });
      }
    });

    child.on("exit", (code) => {
      finish(() => {
        const detail = stderrText.trim();
        reject(new Error(detail || (code === 0 ? "Review ended unexpectedly." : "Review cancelled.")));
      });
    });

    child.postMessage({ repo, baseRef });
  });
}

ipcMain.handle("pick-repo", async () => {
  const picked = await dialog.showOpenDialog({ properties: ["openDirectory"] });
  return picked.canceled ? null : picked.filePaths[0];
});

ipcMain.handle("review", (event, repo: string, baseRef: string) =>
  runReviewInUtilityProcess(repo, baseRef, (message) => {
    if (!event.sender.isDestroyed()) {
      event.sender.send("review-progress", message);
    }
  }),
);

ipcMain.handle("record-decision", (_event, repo: string, input: DecisionInput) =>
  recordDecision(repo, input),
);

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

app.on("window-all-closed", () => {
  stopActiveReview();
  app.quit();
});
