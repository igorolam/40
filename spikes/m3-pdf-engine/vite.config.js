import { defineConfig } from "vite";
export default defineConfig({
  build: {
    outDir: "dist",
    assetsInlineLimit: 0, // never inline fonts as data: (font-src/connect-src 'self')
    manifest: true,
    sourcemap: false,
  },
  server: { fs: { allow: ["../.."] } },
});
