# Windows Desktop Performance & Reliability Optimization Report

## Verification Status
- `node_modules\.bin\tsc --noEmit` — **Passed** (0 errors)
- `node_modules\.bin\tsc -p tsconfig.electron.json --noEmit` — **Passed** (0 errors)
- `npm run build` (`vite build && tsc -p tsconfig.electron.json`) — **Passed** (`dist/index.html`, `dist/assets/index-*.js`, `dist/assets/index-*.css`, `dist-electron/main.js`, `dist-electron/preload.js`)

---

## 1. Eliminated 60fps React Re-Render Bottlenecks & GPU Canvas Redraws
- **Decoupled Editor playback RAF from React state ([EditorView.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/EditorView.tsx), [TimelineScrubber.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/TimelineScrubber.tsx)):**
  - Replaced per-frame 60fps `setCurrentTimeMs` and `setActiveZoomDisplay` React state updates inside `tick()` with a mutable subscription ref (`subscribePlayhead` / `playheadSubscribersRef`), committing React state only on pause/end.
  - Updated `TimelineScrubber` (`playheadNeedleRef`, `timecodeCurRef`, `livePlayheadMsRef`, `ResizeObserver`) to position the playhead directly via GPU-composited `translate3d(...)` and update the formatted `00:00.0` DOM text only when the string changes. Toolbar actions (`Split`, `Freeze`, `+ Add`) read `livePlayheadMsRef.current`.
  - Updated the Editor live zoom badge (`zoomBadgeRef`) directly via DOM `textContent` and `data-zoomed` during playback.
- **Offscreen Canvas Caching for Static Layers ([canvasRenderer.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/utils/canvasRenderer.ts)):**
  - Added `drawCachedBackground` (`cachedBgCanvas`) so wallpaper/gradient fills and `ctx.filter = 'blur(...)'` are rendered once per cache key change (`w`, `h`, `backgroundId`, `sceneBlur`, `uiScale`, custom image dimensions/source) instead of every frame.
  - Added `drawCachedDeviceMockupShell` (`cachedDevShellCanvas`) so 3D Device Mockup shells (`MacBook Pro`, `iPhone Pro`, `Studio Glass`) and drop shadows are cached across frames and rebuilt only when device kind, finish, dimensions, corner radius, `uiScale`, or shadow settings change.
- **Idle-Stopped Annotation Loop & Throttled Telemetry ([AnnotationOverlay.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/AnnotationOverlay.tsx), [FloatingDock.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/FloatingDock.tsx)):**
  - Stopped `AnnotationOverlay`'s continuous 60fps `requestAnimationFrame` loop whenever `itemsRef.current` and `activeItemRef.current` are empty after clearing the canvas, waking automatically on pointer down, undo, clear, or exit via `wakeRenderRef`.
  - Throttled `FloatingDock`'s live mic RMS meter React state updates (`setMicMeterMap`) to ~15fps (`>= 66ms` interval).
- **Subtree Memoization ([EditorSidebar.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/EditorSidebar.tsx), [TimelineScrubber.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/TimelineScrubber.tsx), [LibraryView.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/LibraryView.tsx)):**
  - Wrapped `EditorSidebar` and `TimelineScrubber` in `React.memo` backed by stable `useCallback` handlers in `EditorView`.
  - Extracted `memo`-wrapped `ProjectGridCard` and `ExportGridCard` components in `LibraryView` with stable `useCallback` action handlers.

## 2. Project Library Memory & VRAM Optimization
- **Zero Simultaneous Video Decoders ([LibraryView.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/LibraryView.tsx)):**
  - Project and export cards render cached JPEG thumbnails (`.thumbs/<id>.jpg`) using `<img loading="lazy" decoding="async" />` rather than mounting concurrent `<video>` decoders in the grid.
- **Immediate Lightbox & Thumbnail Capture Decoder Release ([LibraryView.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/LibraryView.tsx), [libraryStore.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/utils/libraryStore.ts)):**
  - Updated `closePreviewExport` / unmount cleanup on `previewVideoRef` and `captureAndCacheThumbnail` cleanup to call `pause()`, `removeAttribute('src')`, and `load()` so Chromium immediately frees video decoders and releases Windows file handles.

## 3. Memory Leak, Zombie Process & Windows File-Lock (`EBUSY`) Cleanup
- **Central Child Process Registry & Clean Shutdown ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Added `activeChildProcesses` (`Set<ChildProcess>`), `trackChildProcess()`, `terminateChildProcess()` (with Windows `taskkill /pid <pid> /T /F` process-tree fallback), and `killAllChildProcesses()`.
  - Tracked every `spawn()` call across FFmpeg `gdigrab` recording, muxing, audio extraction, encoder probing, export piping, Whisper CLI, PowerShell mouse telemetry, PowerShell window enumeration, and PowerShell Speech Recognition—with `windowsHide: true` added to background spawns.
  - Enforced `killAllChildProcesses()` on `before-quit`, `will-quit`, and `window-all-closed`.
- **Hardware Streams, AudioContexts & Stale Temp Files ([EditorView.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/EditorView.tsx), [useRecorder.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/hooks/useRecorder.ts), [electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Closed temporary decode `AudioContext` instances in `EditorView` (`handleSelectBuiltInMusic`, `handleImportMusicFile`, `applySnapshot`), closed playback audio chains, and released `videoRef` / `camVideoRef` handles on project teardown.
  - Added unmount cleanup in `useRecorder` to guarantee `clearTimers()` and `cleanupStreams()` run if the hook unmounts unexpectedly.
  - Added startup `cleanupStaleTempArtifacts()` for expired `os.tmpdir()/recodely_asr_*` folders and updated `export:cancel` to terminate the active export process and remove temporary WAV/SFX files (`tempAudioPath`, `tempSfxPath`, `outputPath`).
- **Windows `EBUSY` Retry & Multi-Root Delete ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Added `safeUnlinkWithRetry()` (8 retries with incremental backoff for `EBUSY`/`EPERM`/`EACCES`) in `recordings:delete`.
  - Updated `recordings:delete` path validation (case-insensitive on `win32`) to cover both `getDefaultRecordingsDir()` and `getFallbackRecordingsDir()` (along with `.thumbs/` and `exports/`).

## 4. Windows FFmpeg Capture & Hardware Export Reliability
- **Low-Overhead `gdigrab` Capture ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Added `-probesize 32M`, `-analyzeduration 0`, `-rtbufsize 128M` (60fps) / `64M` (30fps), and `-threads 0` to `spawnFfmpegGdiSegmentWithFps` while preserving `-draw_mouse 0`, `-preset ultrafast`, `-tune zerolatency`, and audio telemetry sync.
- **Expanded GPU Probe & Automatic CPU Fallback ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts), [electron/preload.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/preload.ts), [src/electron.d.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/electron.d.ts), [EditorView.tsx](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/components/EditorView.tsx)):**
  - Extended `probeGpuEncoder` to validate exact encoder flags against FFmpeg before caching, testing `h264_nvenc` (modern `-preset p4 -cq 20` and legacy `-preset fast`), `h264_qsv` (`-preset faster -global_quality 20` and compatibility fallback), and `h264_amf` (`-quality balanced` and compatibility fallback), defaulting to `libx264` (`-preset veryfast -crf 18 -pix_fmt yuv420p`).
  - Hardened `export:writeFrame` so backpressure waiting (`drain`) also aborts cleanly if the encoder exits or errors mid-export.
  - Updated `handleStartExport` in `EditorView` to automatically fall back to CPU (`useGpu = false`) if a hardware-accelerated export pass fails before completion.

## 5. Windows High-DPI Scaling, Lifecycle & Path Polish
- **Single-Instance Lock ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Enforced `app.requestSingleInstanceLock()`, focusing/restoring the active window or Dock on `'second-instance'` and quitting duplicate launches cleanly.
- **Zero White/Black Startup Flash ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Configured `mainWindow`'s initial `backgroundColor` dynamically from saved theme preferences (`#F5F5F7` for Light Mode, `#09090B` for Dark Mode).
- **Multi-Monitor High-DPI Fallback Fix ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Updated `computeAnnotationCaptureMap()`'s fallback scaling to use `screen.getDisplayMatching(dipBounds)?.scaleFactor` instead of always assuming the primary display's scale factor.

## 6. Production `.exe` Packaging & Log Hygiene
- **Packaged Asset & `ffmpeg-static` Resolution ([electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts), [package.json](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/package.json)):**
  - Verified `electron-builder` configuration (`asarUnpack: ["node_modules/ffmpeg-static/**/*"]`, `files: ["dist/**/*", "dist-electron/**/*", "assets/**/*", "package.json"]`, `win.icon: "assets/icon.ico"`), presence of `assets/` (`icon.ico`, `icon.png`, `tray-rec.png`) and `dist-electron/` (`main.js`, `preload.js`), and hardened `getFfmpegBinary()` to verify unpacked/resources fallback paths with `fs.existsSync`.
  - Kept `framer-motion` (actively used in `CommandPalette.tsx` and `FloatingDock.tsx`).
- **Hot-Loop / Debug Log Cleanup ([canvasRenderer.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/src/utils/canvasRenderer.ts), [electron/main.ts](file:///c:/Users/Yousaf%20Mughal/Downloads/My%20Recodely/electron/main.ts)):**
  - Removed the per-frame `console.warn` inside `canvasRenderer.ts` webcam rendering and routine `console.log` calls across `src/` and `electron/`.
