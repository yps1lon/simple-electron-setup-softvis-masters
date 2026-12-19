import type { Review } from "../shared/types";
import { reviewChange } from "./engine/review";

interface WorkerInput {
  repo: string;
  baseRef: string;
}

export type WorkerMessage =
  | { type: "progress"; message: string }
  | { type: "done"; review: Review }
  | { type: "error"; message: string };

const port = process.parentPort;
if (port) {
  port.once("message", (event) => {
    const { repo, baseRef } = event.data as WorkerInput;
    try {
      const review = reviewChange({
        repo,
        baseRef,
        onProgress: (message) => {
          port.postMessage({ type: "progress", message } satisfies WorkerMessage);
        },
      });
      port.postMessage({ type: "done", review } satisfies WorkerMessage);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      port.postMessage({ type: "error", message } satisfies WorkerMessage);
    }
  });
}
