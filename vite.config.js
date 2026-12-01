import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    // Für GitHub Pages: VITE_BASE=/schwimmbad/ (der Repo-Name). Lokal: "/".
    base: env.VITE_BASE || "/",
    build: { target: "es2022", chunkSizeWarningLimit: 1200, rollupOptions: { output: { manualChunks: { maplibre: ["maplibre-gl"] } } } },
    plugins: [
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: false,
        includeAssets: ["icons/*.svg", "icons/apple-touch-icon.png", "data/countries.json"],
        manifest: {
          name: "Bahnfrei",
          short_name: "Bahnfrei",
          description: "Schwimmbäder sammeln: einchecken, bewerten, Badges.",
          lang: "de",
          start_url: ".",
          scope: ".",
          display: "standalone",
          orientation: "portrait",
          background_color: "#ffffff",
          theme_color: "#0a6ebd",
          icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,json}"],
          maximumFileSizeToCacheInBytes: 3_000_000,
          navigateFallbackDenylist: [/^\/auth/],
          runtimeCaching: [
            { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//, handler: "CacheFirst", options: { cacheName: "fonts", expiration: { maxEntries: 20 } } },
            { urlPattern: /^https:\/\/tiles\.openfreemap\.org\//, handler: "StaleWhileRevalidate", options: { cacheName: "map", expiration: { maxEntries: 800, maxAgeSeconds: 14 * 86400 } } },
          ],
        },
      }),
    ],
  };
});
