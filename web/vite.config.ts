import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { __DESKFLOW_VERSION__: JSON.stringify(process.env.DESKFLOW_VERSION || "lokal") },
  build: { outDir: "dist", sourcemap: false },
});
