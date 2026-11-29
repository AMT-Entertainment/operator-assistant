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

Outputs NSIS `.exe` and `.msi` installers under `src-tauri/target/release/bundle/` with the WebView2 Evergreen bootstrapper embedded.

The installers do **not** contain any chats or local settings. At runtime the app stores its data in `%APPDATA%\com.mexpol.mexpolai` (configurable with `OPERATOR_APPDATA_DIR`), and the bundled sample machine data is read-only reference data.

### Easiest option: GitHub Actions

Push a `v*` tag, or run the **Package Windows Installer** workflow manually. It builds both installers on `windows-latest` and publishes them to the GitHub Release / workflow artifacts:

```bash
git tag v1.0.1
git push origin v1.0.1
```

## 7. Updater Connection Prompt

If automatic update checks are enabled but no update URL is configured, or the update URL cannot be reached, the app opens a blocking dialog at startup:

> No connection to the Updater Client

Choose **Continue** to use the app normally or **Quit** to close it. The manual check in Settings still shows its normal error toast.
