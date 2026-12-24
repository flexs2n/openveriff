import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  publicDir: path.resolve(import.meta.dirname, "public"),
  optimizeDeps: {
    exclude: ["@yowasp/yosys"],
  },
  worker: {
    format: "es",
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    target: "es2022",
  },
});
