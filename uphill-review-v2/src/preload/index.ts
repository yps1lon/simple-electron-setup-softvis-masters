import { contextBridge, ipcRenderer } from "electron";
import type { UphillApi } from "../shared/types";

// The renderer's only way out. contextIsolation stays on and nodeIntegration
// off (Electron's defaults), so window.uphill is the one hole in the wall.
const api: UphillApi = {
  pickRepo: () => ipcRenderer.invoke("pick-repo"),
  review: (repo, baseRef) => ipcRenderer.invoke("review", repo, baseRef),
  onReviewProgress: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, message: string) => listener(message);
    ipcRenderer.on("review-progress", wrapped);
    return () => ipcRenderer.removeListener("review-progress", wrapped);
  },
  recordDecision: (repo, input) => ipcRenderer.invoke("record-decision", repo, input),
  removeDecision: (repo, from, to) => ipcRenderer.invoke("remove-decision", repo, from, to),
  openFile: (repo, file) => ipcRenderer.invoke("open-file", repo, file),
};

contextBridge.exposeInMainWorld("uphill", api);
