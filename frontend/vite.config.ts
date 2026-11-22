import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "../src/servus/web", emptyOutDir: true },
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:7865",
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("proxyReq", (request) =>
            request.setHeader("origin", "http://127.0.0.1:7865"),
          );
        },
      },
    },
  },
});
