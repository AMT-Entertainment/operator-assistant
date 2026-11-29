/**
 * In the packaged Tauri app the WebView can use `tauri://localhost` on macOS
 * and `https://tauri.localhost` on Windows. Relative `/api` URLs would hit the
 * asset protocol there, so point them at the local core explicitly.
 */
const PACKAGED_CORE_ORIGIN = "http://127.0.0.1:3000";

type TauriWindow = Window & {
  __TAURI_INTERNALS__?: unknown;
};

export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as TauriWindow;
  if (w.location?.protocol === "tauri:") return true;
  if (w.location?.hostname?.toLowerCase() === "tauri.localhost") return true;
  return Boolean(w.__TAURI_INTERNALS__);
}

export function apiUrl(path: string): string {
  if (isTauriRuntime()) {
    return `${PACKAGED_CORE_ORIGIN}${path}`;
  }
  return path;
}

export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(path), init);
}

function previewBody(raw: string, limit = 140): string {
  const compact = raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return compact.slice(0, limit) || "(empty body)";
}

/**
 * Fetch JSON from the local core with a readable error when the app shell is
 * returned instead. That happens if a relative API URL is served by the WebView
 * asset protocol, and used to surface as `Unexpected token '<'`.
 */
export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init);
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const raw = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned HTTP ${response.status}: ${previewBody(raw, 100)}`);
  }

  if (!contentType.includes("json")) {
    throw new Error(
      `Expected JSON from ${path}, received ${contentType || "unknown content type"}: ${previewBody(raw)}`
    );
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Invalid JSON from ${path}: ${previewBody(raw)}`);
  }
}
