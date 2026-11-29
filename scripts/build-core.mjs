import { build } from "esbuild";

// Bundle the Node core into one CJS file so the Tauri installer can ship it as
// a resource next to the Node sidecar executable.
await build({
  entryPoints: ["server.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  outfile: "src-tauri/core/server.cjs",
  external: ["vite"],
  logLevel: "info",
});
