import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath, URL } from "node:url";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  // 首次恢复含代码块的对话时，避免按需发现插件后重新拆分高亮模块。
  optimizeDeps: {
    include: [
      "streamdown",
      "@streamdown/code",
      "@streamdown/cjk",
      "@streamdown/math",
    ],
  },
  plugins: [
    tailwindcss(),
    tanstackRouter({
      target: "react",
      routesDirectory: "./src/pages",
      quoteStyle: "double",
      semicolons: true,
    }),
    react(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
  test: {
    setupFiles: ["./src/test/setup.ts"],
    server: { deps: { inline: ["@platejs/math"] } },
  },
}));
