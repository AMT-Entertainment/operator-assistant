/**
 * In the packaged Tauri app the WebView runs on `tauri://localhost`, while the
 * Node core server listens on 127.0.0.1:3000. Relative `/api` URLs would hit
 * the asset protocol there, so point them at the local core explicitly.
 */
const PACKAGED_CORE_ORIGIN = "http://127.0.0.1:3000";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && window.location.protocol === "tauri:";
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
