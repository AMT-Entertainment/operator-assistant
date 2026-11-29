# Architecture Decision Record: Mexpol AI Stack

## 1. Framework Selection: Tauri 2 + WebView2 + Lightweight Node Core Sidecar (React/Vite UI)

We evaluated three desktop candidates against the shop-floor constraints (Windows 10+ primary target, installer < 30–50 MB, idle RAM < 150 MB, cold start < 2 s, reliable voice/mic access, strict UI/backend isolation):

| Criterion | Tauri 2 + WebView2 (Chosen) | Electron | Native WebView Wrapper (Custom) |
| :--- | :--- | :--- | :--- |
| **Installer Size** | ~8–18 MB (NSIS/MSI with WebView2 bootstrapper) | ~95–130 MB (bundles Chromium + Node) | ~10–20 MB (high maintenance) |
| **Idle RAM** | ~65–110 MB (shared OS WebView2 process) | ~180–300 MB | ~70–115 MB |
| **Cold Start** | ~0.8–1.4 s on Windows 10/11 | ~2.5–4.0 s on older shop-floor PCs | ~1.0–1.8 s |
| **Security / IPC** | Strict command allow-list + CSP + zero direct FS/net in UI | Requires careful preload/contextIsolation | Manual IPC boilerplate |
| **SQLite + File Watcher** | Built-in `node:sqlite` FTS5 + `chokidar` in core sidecar (or Rust) | `better-sqlite3` native rebuild risks | Manual |

**Decision**: Use **Tauri 2** (`src-tauri/`) with **Windows WebView2** (Edge Chromium engine, bundled/bootstrapped automatically on Windows 10 via NSIS/MSI) paired with a clean **TypeScript UI (`src/ui/`)** and **isolated backend core (`src/core/`)** running over a strict typed Command/IPC API (`server.ts` / `command-api.ts`).

Why this hybrid core works cleanly across both desktop packaging and live preview:
1. **Zero C++ Native Addon Fragility**: Using Node 22's built-in `node:sqlite` (with FTS5 full-text search) and pure-JS parsers (`mathjs`, `fflate` for `.xlsx`, `node:zlib` for `.pdf`) eliminates Visual Studio Build Tools / `node-gyp` native compilation failures on Windows 10.
2. **Strict Separation of Concerns**: The UI layer has zero filesystem access, zero network secrets, and communicates exclusively through typed `/api/cmd/*` and `/api/chat/stream` endpoints (mapped to Tauri IPC in desktop mode).
3. **Small UI Footprint**: React 19 + Tailwind CSS v4 + Lucide icons without heavy component libraries or runtime animation engines; all 6B animations use CSS transitions, keyframes, and the Web Animations API.

## 2. Early Voice & Footprint Spike Results

Executed on Chromium Headless (`playwright-cli` spike) and Node v22.23.5 before building the application:

- **Web Speech Recognition (`webkitSpeechRecognition`)**: Detected (`true` in Chromium/Edge WebView2). Requires secure origin (`http://localhost` or `https://`) for `navigator.mediaDevices.getUserMedia`. On Windows 10 Edge WebView2, speech recognition routes audio to Microsoft/Google cloud speech endpoints and fails when offline or blocked on shop-floor VLANs.
- **Web Speech Synthesis (`window.speechSynthesis`)**: Detected (`true`). Uses OS SAPI5 voices on Windows 10/11 (`de-DE`, `pl-PL`, `en-US` language packs); in minimal headless Linux containers `getVoices()` returns `0` voices until `speech-dispatcher` / `espeak-ng` is installed.
- **Web Audio API (`AudioContext`)**: Detected (`true`). Reliable for real-time microphone RMS level rings and calm industrial earcon tones without external audio files.
- **SQLite FTS5 (`node:sqlite`)**: Verified working natively in Node v22.23.5 (`CREATE VIRTUAL TABLE ... USING fts5(...)`) with zero external native binaries.

### Resulting Voice Architecture
1. **`SttProvider` Dual-Engine**:
   - Primary: `BrowserSpeechProvider` (`SpeechRecognition` / `webkitSpeechRecognition`) with `continuous = false`, `interimResults = true`, noise suppression & echo cancellation constraints.
   - Offline Fallback: `OfflineWhisperProvider` delegating recorded WAV/PCM chunks to a local `whisper.cpp` sidecar (`--language de|pl|en`), automatically selected when offline or when browser STT is unavailable.
2. **`TtsEngine` Dual-Engine**:
   - Primary: System `speechSynthesis` with automatic best-voice selection matching the model JSON `"lang"` field (`de` / `pl` / `en`), friendly OS voice-pack installation hints if missing, locale number formatting (`3,5` in DE/PL, `3.5` in EN), unit expansion into spoken words, and immediate barge-in cancellation on Talk Button press.
   - Offline Fallback: Optional **Piper** neural TTS sidecar returning deterministic WAV audio to the UI.
