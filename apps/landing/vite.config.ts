import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { brandConfig } from "@app/core";
import { assertBrandAllowed } from "../web-app/build/brandGuard.ts";

// Landing (M5-D3): static pages on brandConfig.landingOrigin. The client build emits ONE tiny module (toggle) + CSS +
// local fonts; `vite build --ssr src/prerender.tsx` then renders the HTML (React at build time only).
export default defineConfig(({ command, mode, isSsrBuild }) => {
  const isProduction = command === "build" && mode === "production";
  assertBrandAllowed({ isProduction, allowPlaceholder: process.env.ALLOW_PLACEHOLDER_BRAND === "true", brand: brandConfig });
  return {
    plugins: [react(), tailwindcss()],
    build: isSsrBuild
      ? { copyPublicDir: false, target: "node22" }
      : { manifest: true, outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0, target: "es2022", rollupOptions: { input: "src/client.ts" } },
    ssr: { noExternal: true },
  };
});
