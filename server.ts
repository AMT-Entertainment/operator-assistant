import "dotenv/config";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  createCommandRouter,
  createDiagnosticsRouter,
  initializeCore,
  type CoreContext,
} from "./src/core/command-api.ts";
import { logger } from "./src/core/logger.ts";
import { DEFAULT_UPDATE_MANIFEST_URL } from "./src/core/settings-store.ts";

const NO_HMR_VITE_CLIENT = `
const sheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    const id = el.getAttribute("data-vite-dev-id");
    if (id) sheetsMap.set(id, el);
  });
}
export function updateStyle(id, content) {
  if (typeof document === "undefined") return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    prune: noop,
    dispose: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
const BaseOverlay = typeof HTMLElement !== "undefined" ? HTMLElement : Object;
export class ErrorOverlay extends BaseOverlay {
  constructor(err) {
    super();
    if (err && typeof this === "object" && "textContent" in this) {
      this.textContent = err.message || "";
    }
  }
  close() {}
}
if (typeof customElements !== "undefined" && !customElements.get("vite-error-overlay")) {
  customElements.define("vite-error-overlay", ErrorOverlay);
}
`;

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === "production";
  const hmrDisabled = process.env.DISABLE_HMR === "true";

  // Security headers + strict CSP in production
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (isProd) {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:3000;"
      );
    }
    next();
  });

  // The packaged Tauri WebView uses tauri://localhost on macOS and
  // https://tauri.localhost on Windows, so allow both before calling the local
  // core over http://127.0.0.1:3000.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (origin.startsWith("tauri://") ||
        origin === "https://tauri.localhost" ||
        origin === "http://tauri.localhost" ||
        origin === "http://localhost:3000" ||
        origin === "http://127.0.0.1:3000")
    ) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  let core: CoreContext | null = null;
  const distDir = path.resolve(process.cwd(), "dist");

  // Diagnostics are mounted before the readiness gate so the loading screen
  // can inspect the local port and Windows Firewall rule while the core starts.
  app.use(
    "/api",
    createDiagnosticsRouter(
      () => process.env.MEXPOL_UPDATE_MANIFEST_URL || DEFAULT_UPDATE_MANIFEST_URL
    )
  );

  // Start listening before indexing the data folder. The packaged WebView can
  // then connect immediately, while /api requests wait for the core with a
  // clear 503 instead of hanging on a connection that does not exist yet.
  app.get("/api/cmd/health", (_req, res) => {
    res.json({ status: core ? "ready" : "starting" });
  });
  app.use("/api", (req, res, next) => {
    if (!core) {
      res.status(503).json({ error: "Core is starting" });
      return;
    }
    next();
  });

  const coreReady = initializeCore();

  if (!isProd) {
    if (hmrDisabled) {
      app.get("/@vite/client", (_req, res) => {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(NO_HMR_VITE_CLIENT);
      });
    }
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : undefined,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
  }

  httpServer.listen(port, "0.0.0.0", () => {
    logger.info("Server", `Mexpol AI listening on http://localhost:${port}`);
    console.log(`Mexpol AI running on http://localhost:${port}`);
  });

  void coreReady
    .then((ctx) => {
      core = ctx;
      app.use("/api", createCommandRouter(ctx));
      if (isProd) {
        app.get("*", (_req, res) => {
          const indexHtml = path.join(distDir, "index.html");
          if (fs.existsSync(indexHtml)) {
            res.sendFile(indexHtml);
          } else {
            res.status(404).send("Build artifacts not found. Run npm run build first.");
          }
        });
      }
      logger.info("Server", "Local core ready");
    })
    .catch((err) => {
      console.error("Failed to initialize Mexpol AI core:", err);
      process.exit(1);
    });
}

startServer().catch((err) => {
  console.error("Failed to start Mexpol AI server:", err);
  process.exit(1);
});
