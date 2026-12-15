import { defineConfig } from "electron-vite";

// Three builds, one per Electron process. Defaults are used on purpose:
//   main     src/main/index.ts       -> out/main/index.js
//   preload  src/preload/index.ts    -> out/preload/index.js
//   renderer src/renderer/index.html -> out/renderer/
// Node packages (typescript, yaml) stay external in main and are loaded at
// runtime; d3 is bundled into the renderer.
export default defineConfig({
  main: {},
  preload: {},
  renderer: {},
});
