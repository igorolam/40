import { execSync } from "node:child_process";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { brandConfig } from "@app/core";
import { assertBrandAllowed, scanDistForPlaceholders } from "./build/brandGuard.ts";

function buildId(): string {
  if (process.env.BUILD_ID) return process.env.BUILD_ID;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

function brandGuard(isProduction: boolean, allowPlaceholder: boolean): Plugin {
  let outDir = "dist";
  return {
    name: "brand-guard",
    configResolved(cfg) {
      outDir = cfg.build.outDir;
      assertBrandAllowed({ isProduction, allowPlaceholder, brand: brandConfig });
    },
    closeBundle() {
      if (!isProduction || allowPlaceholder) return;
      const hits = scanDistForPlaceholders(outDir);
      if (hits.length) throw new Error(`[brand-guard] placeholder marker found in build output: ${hits.join(", ")}`);
    },
  };
}

function htmlVars(id: string): Plugin {
  return {
    name: "html-vars",
    transformIndexHtml: (html) => html.replace("%BUILD_ID%", id).replace("%BRAND_TITLE%", brandConfig.displayName.he),
  };
}

export default defineConfig(({ command, mode }) => {
  const isProduction = command === "build" && mode === "production";
  return {
    plugins: [
      brandGuard(isProduction, process.env.ALLOW_PLACEHOLDER_BRAND === "true"),
      react(),
      tailwindcss(),
      htmlVars(buildId()),
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: "script", // never 'inline' (ADR-001: CSP script-src 'self')
        manifestFilename: "manifest.webmanifest",
        includeAssets: [],
        manifest: {
          id: "/",
          scope: "/",
          start_url: "/",
          name: brandConfig.displayName.en,
          short_name: brandConfig.displayName.en,
          lang: "he",
          dir: "rtl",
          display: "standalone",
          background_color: "#FAF8F5",
          theme_color: "#FAF8F5",
          icons: [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,woff2,ttf,png,webmanifest}"],
          navigateFallback: "index.html",
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
      }),
    ],
    build: {
      target: "es2022",
      // data: URIs would violate font-src/img-src 'self'; always emit files.
      assetsInlineLimit: 0,
      sourcemap: false,
    },
  };
});
