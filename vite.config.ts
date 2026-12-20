import { defineConfig } from "vite";

export default defineConfig({
  // Relative URLs, so a build runs from any folder (or file server path).
  base: "./",
  build: {
    target: "esnext",
    // three.js alone is ~600 kB minified; one chunk is fine for a local app.
    chunkSizeWarningLimit: 800,
  },
});
