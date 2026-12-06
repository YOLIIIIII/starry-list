import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  // Worktrees may share dependency packages, never generated Vite/test caches.
  cacheDir: ".cache/vite",
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: [
        "**/src-tauri/**",
        "**/.cache/**",
        "**/.tools/**",
        "**/docs/screenshots/**",
        "**/artifacts/**",
        "**/dist/**",
        "**/*.tsbuildinfo",
      ],
    },
  },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
});
