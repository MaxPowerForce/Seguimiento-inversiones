import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import worker from "./src/worker/index.js";

function localApi() {
  return {
    name: "local-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        try {
          const response = await worker.fetch(new Request("http://localhost" + req.url, { method: req.method }), {});
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(await response.text());
        } catch {
          res.writeHead(502);
          res.end("Servicio de datos no disponible");
        }
      });
    },
  };
}

function offlineShell() {
  return {
    name: "offline-shell",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((name) => !name.endsWith(".map"));
      const version = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 12);
      const shell = ["/", "/manifest.json", "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", ...files.map((f) => "/" + f)];
      const template = readFileSync(new URL("./src/pwa/sw.js", import.meta.url), "utf8");
      this.emitFile({ type: "asset", fileName: "sw.js", source: template.replace("__VERSION__", version).replace("__SHELL__", JSON.stringify([...new Set(shell)])) });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi(), offlineShell()],
});
