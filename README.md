# Mexpol AI

Lightweight, glove-first shop-floor AI assistant built by **Mexpol** for **Mexpol machines** (`Mexpol TBA`, `Mexpol TUB`, and custom production lines), powered by **NVIDIA NIM** (`build.nvidia.com`) with deterministic `mathjs` calculations, local SQLite FTS5 indexing, Mexpol Orange & Blue themes, and trilingual voice input & output (`DE` / `PL` / `EN`).

## 1. Quick Start (Development & Local Preview)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. To bypass the first-run setup wizard immediately, append `?autostart=1`.

Run unit & tool-loop tests:
```bash
npm test
```

## 2. Where to Paste Your NVIDIA NIM API Key

1. Open `src/core/secrets.ts` (if missing, copy `src/core/secrets.example.ts` to `src/core/secrets.ts`).
2. Replace `"PASTE_KEY_HERE"` with your NVIDIA Build key (`nvapi-...`), or set the server environment variable `NVIDIA_API_KEY`.
3. `src/core/secrets.ts` is listed in `.gitignore` and is never exposed to the UI or written to logs.

## 3. Changing Model Profiles (`src/core/models.ts`)

All NIM model identifiers live in `src/core/models.ts` under `MODEL_PROFILES`:
- **FAST**: `nvidia/nemotron-3.5-bolt-e4b` (default low-latency line assistant)
- **QUALITY**: `nvidia/nemotron-3.5-lightning-30b-a3b` (multi-step reasoning & checks)
- **VISION**: `nvidia/nemotron-3.5-super-vl-120b-a12b` (shop-floor photos, labels & gauges)

On startup, the core checks `GET https://integrate.api.nvidia.com/v1/models` and falls back to `fallbackModelIds` if an ID has changed, showing a notice in **Settings → AI & Models**.

## 4. Adding Machines and Formulas

Create a new folder under your configured data directory (default: `data-sample/`):
```
data/
  machines/
    MY_MACHINE/
      specs.json
      formulas.json
      manuals/*.md|txt|pdf
      recipes/*.csv|xlsx
```

### `formulas.json` Schema
```json
[
  {
    "name": "tba_cycle_time",
    "description": {
      "en": "Calculate TBA cycle time per stroke.",
      "de": "Taktzeit pro Hub der TBA berechnen.",
      "pl": "Oblicz czas cyklu na takt dla maszyny TBA."
    },
    "inputs": [
      { "id": "strokes_per_min", "unit": "1/min", "min": 10, "max": 65, "default": 40 }
    ],
    "expression": "60 / strokes_per_min",
    "output_unit": "s"
  }
]
```
The file watcher (`chokidar`) automatically re-indexes changes into SQLite FTS5, or click **Re-index** in the Data Browser.

## 5. Installing Offline Voice Models (Whisper.cpp & Piper)

By default, Mexpol AI uses the free browser/WebView2 Web Speech API (`SpeechRecognition` + `speechSynthesis`). For air-gapped shop floors:
1. Open **Settings → Voice & Audio** to inspect the `voice-models` directory path inside `.appdata/voice-models` (or OS AppData).
2. Download `whisper-cli.exe` + `ggml-base.bin` (from `ggerganov/whisper.cpp` releases) into that folder for offline STT.
3. Download `piper.exe` + `.onnx` / `.onnx.json` voice files (e.g., `de_DE-thorsten-medium.onnx`, `pl_PL-gosia-medium.onnx`, `en_US-lessac-medium.onnx`) into that folder for offline neural TTS.

## 6. Building the Windows Installer (Tauri 2 + WebView2)

Prerequisites on Windows 10/11: Rust toolchain (`rustup`), Node.js 24+ (the bundled sidecar is `node.exe`), and Visual Studio C++ Build Tools.

```bash
npm install
npm run build:all
copy "%ProgramFiles%\nodejs\node.exe" src-tauri\binaries\mexpol-core-x86_64-pc-windows-msvc.exe
npm run package
```

Outputs a single NSIS `.exe` installer under `src-tauri/target/release/bundle/` with the WebView2 Evergreen bootstrapper embedded. The MSI target has been removed: NSIS is the only supported Windows package because it can reliably close running app/core processes, replace the bundled sidecar, and clean up firewall rules during repeated install, update and uninstall cycles.

The installer does **not** contain any chats or local settings. At runtime the app stores its data in `%APPDATA%\com.mexpol.mexpolai` (configurable with `OPERATOR_APPDATA_DIR`), and the bundled sample machine data is read-only reference data.

If you previously used the older MSI, run the NSIS `.exe`. It detects and removes the old MSI registration before installing. The NSIS installer and uninstaller also close `operator-assistant.exe`, `Mexpol AI.exe` and `mexpol-core.exe`, delete stale sidecars, and remove duplicate firewall rules, so switching versions or installing/uninstalling repeatedly will not leave a locked core behind.

### Easiest option: GitHub Actions

Push a `v*` tag, or run the **Package Windows Installer** workflow manually. It builds the NSIS installer on `windows-latest`, uploads it as a workflow artifact, and publishes the installer plus `latest.json` to the public updates repository:

```bash
git tag v1.0.6
git push origin v1.0.6
```

The source repository stays private. The workflow needs a repository secret `UPDATES_REPO_TOKEN` (a token with write access to `AMT-Entertainment/operator-assistant-updates`) so it can publish the public release assets.

## 7. Update checks

The app starts first, including the first-run setup wizard. Only after the wizard is closed does it quietly test the connection and check the update feed in the background — nothing blocks the UI. The default feed is the public, updates-only repository:

`https://github.com/AMT-Entertainment/operator-assistant-updates`

If the feed cannot be reached, the app shows a non-blocking notice:

> No connection to the Updater Client — update check will retry at next start.

The update panel in Settings still shows the detailed error and a **Check Now** button. When an installer update is downloaded and installed, its verified NSIS `.exe` is launched automatically; if you cancel the OS installer, the staged file remains available to run again.
