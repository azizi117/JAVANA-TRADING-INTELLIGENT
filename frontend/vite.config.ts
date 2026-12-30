import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/JAVANA-TRADING-INTELLIGENT/",
  plugins: [react()],
  server: { port: 5173 },
});
// GitHub Pages deployment trigger.
