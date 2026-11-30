# RecStudio — Pro Desktop Screen Recorder & Studio Editor

RecStudio is a desktop screen recording and studio editing app built with Electron, React, TypeScript, Vite, and Tailwind CSS.

## 🚀 Quick Start

```bash
npm install
npm run dev
```

The app opens automatically. Vite serves the React UI on `http://localhost:5173` and Electron connects to it.

## 📁 Project Structure

```
RecStudio/
├── assets/             # Runtime app & tray icons (icon.png, tray-rec.png)
├── build/              # Windows installer icon (icon.ico)
├── electron/           # Electron main process (TypeScript)
│   ├── brand.ts        # Shared APP_NAME / APP_ID brand constants
│   ├── main.ts         # Window, IPC handlers, mouse telemetry
│   └── preload.ts      # Context bridge API for renderer
├── src/                # React renderer (TypeScript + Tailwind)
│   ├── App.tsx
│   ├── constants/
│   │   └── brand.ts    # Re-exports shared brand constants
│   ├── hooks/
│   │   └── useRecorder.ts   # MediaRecorder logic
│   └── components/
│       ├── TitleBar.tsx
│       ├── SourcePicker.tsx
│       ├── AudioToggles.tsx
│       ├── RecorderControls.tsx
│       └── SavedBanner.tsx
├── dist-electron/      # Compiled Electron JS (auto-generated)
└── recordings/         # Saved recordings (auto-created on first save)
```

## 🎬 Features

- **Source Picker** — List all screens and windows with thumbnails
- **Audio Toggles** — Microphone and System Audio capture
- **Screen Recording** — Records selected source with cursor-free FFmpeg (`-draw_mouse 0`) or display capture
- **Mouse Telemetry** — Tracks mouse coordinates + click/keystroke events for Auto-Zoom and click effects
- **Auto-save** — Files saved to `Videos/RecStudio/recordings/` (and preserves legacy `Videos/Recodely/recordings/`) with timestamps
- **Saved Banner** — Shows file paths and "Open in Explorer" link

## 📋 Recordings Output

Each recording session produces files in `%USERPROFILE%\Videos\RecStudio\recordings\` (or `recordings/` in dev mode):
- `rec_YYYY-MM-DD_HH-MM-SS.mp4` / `.webm` — The screen recording
- `rec_YYYY-MM-DD_HH-MM-SS_events.json` — Mouse telemetry data
- `rec_YYYY-MM-DD_HH-MM-SS_project.json` — Companion studio editor state

### events.json format
```json
{
  "recordingStart": 1700000000000,
  "events": [
    { "type": "move",  "x": 500, "y": 300, "ts": 150 },
    { "type": "click", "x": 500, "y": 300, "ts": 2340 }
  ]
}
```

## 🔧 Development Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite + Electron in dev mode |
| `npm run build` | Build React + compile Electron TS |
| `npm run build:electron` | Compile Electron TypeScript only |
