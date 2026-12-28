import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Laver manifestet til "Føj til hjemmeskærm". På test hedder appen "Deskflow TEST", så de to ikke forveksles. */
function hjemmeskaerm(env: Record<string, string>): Plugin {
  const miljoe = env.VITE_DESKFLOW_ENV || "prod";
  const navn = miljoe === "prod" ? "Deskflow" : `Deskflow ${miljoe.toUpperCase()}`;
  // Test-versionen får ikoner med et rødt TEST-bånd (laves af scripts/lav_ikoner.py)
  const ikon = miljoe === "prod" ? "ikon" : "ikon-test";
  return {
    name: "deskflow-hjemmeskaerm",
    transformIndexHtml: (html) => html.replaceAll("%APP_NAVN%", navn).replaceAll("%IKON%", ikon),
    generateBundle() {
      // Bruges af opdateringsbjælken til at opdage en ny version
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: process.env.DESKFLOW_VERSION || "lokal" }) });
      this.emitFile({
        type: "asset",
        fileName: "manifest.webmanifest",
        source: JSON.stringify({
          name: navn,
          short_name: navn,
          lang: "da",
          start_url: "/",
          scope: "/",
          display: "standalone",
          background_color: "#ffffff",
          theme_color: "#141416",
          icons: [
            { src: `/${ikon}-192.png`, sizes: "192x192", type: "image/png" },
            { src: `/${ikon}-512.png`, sizes: "512x512", type: "image/png" },
          ],
        }, null, 2),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env } as Record<string, string>;
  return {
    plugins: [react(), hjemmeskaerm(env)],
    define: { __DESKFLOW_VERSION__: JSON.stringify(process.env.DESKFLOW_VERSION || "lokal") },
    build: { outDir: "dist", sourcemap: false },
  };
});
