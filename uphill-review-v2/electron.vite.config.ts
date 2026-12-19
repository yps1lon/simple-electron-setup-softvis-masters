import { resolve } from "node:path";
import { defineConfig } from "electron-vite";

// Three builds, one per Electron process.
//   main     src/main/index.ts + review-worker.ts -> out/main/
//   preload  src/preload/index.ts                 -> out/main/../preload/index.js
//   renderer src/renderer/index.html              -> out/renderer/
// Node packages (typescript, yaml) stay external in main and are loaded at
// runtime; d3 is bundled into the renderer.
export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "src/main/index.ts"),
          "review-worker": resolve(__dirname, "src/main/review-worker.ts"),
        },
      },
    },
  },
  preload: {},
  renderer: {},
});
