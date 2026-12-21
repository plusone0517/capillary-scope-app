// レポートの見本（sample-report.html）を、1つのフォルダに書き出す設定。本番には影響しない。
import path from "node:path";
import { defineConfig, mergeConfig } from "vite";
import preview from "./vite.preview.config";

export default mergeConfig(
  preview,
  defineConfig({
    base: "./",
    build: {
      outDir: "dist-sample",
      emptyOutDir: true,
      rollupOptions: { input: path.join(__dirname, "sample-report.html") },
    },
  }),
);
