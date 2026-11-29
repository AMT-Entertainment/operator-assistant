/**
 * NVIDIA NIM API Key Configuration (Example Template)
 *
 * Copy this file to `src/core/secrets.ts` and paste your NVIDIA NIM API key
 * from https://build.nvidia.com (or set NVIDIA_API_KEY in the server environment).
 *
 * SECURITY:
 * - `src/core/secrets.ts` is listed in `.gitignore` and must NEVER be committed.
 * - Never import this file from `src/ui/` or log the key.
 */
export const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || "PASTE_KEY_HERE";
