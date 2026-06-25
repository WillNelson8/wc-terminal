import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// UI on :3000, proxied to the backend on :4000 so the browser talks same-origin
// (no CORS). SSE is proxied with buffering off.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      "/stream": { target: "http://localhost:4000", changeOrigin: true },
      "/api": { target: "http://localhost:4000", changeOrigin: true },
    },
  },
});
