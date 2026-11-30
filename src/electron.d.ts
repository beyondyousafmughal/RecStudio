// Type declarations for the Electron context bridge API
declare global {
  interface DesktopSource {
    id: string
    name: string
    thumbnail: string
    appIcon: string | null
    display_id: string
  }

  interface RecordingResult {
    videoPath: string
    eventsPath: string
    camPath?: string | null
  }

  interface RecordingLibraryItem {
    id: string
    name: string
    videoPath: string
    eventsPath: string
    camPath: string | null
    videoUrl: string
    thumbnailUrl: string | null
    folder: string
    createdAtMs: number
    lastEditedMs: number
    durationMs: number
    sizeBytes: number
    hasWebcam: boolean
    displayTitle?: string | null
  }

  interface ExportedVideoItem {
    id: string
    name: string
    filePath: string
    folder: string
    videoUrl: string
    thumbnailUrl: string | null
    createdAtMs: number
    sizeBytes: number
  }

  interface TelemetryEvent {
    type: 'click' | 'move' | 'key' | 'scroll' | 'nav' | 'marker' | string
    x?: number
    y?: number
    normX?: number
    normY?: number
    keys?: string
    delta?: number
    action?: string
    ts: number
  }

  interface SessionTelemetry {
    recordingStart?: number
    durationMs?: number
    screenWidth?: number
    screenHeight?: number
    nativeCursorHidden?: boolean
    camPath?: string | null
    events?: TelemetryEvent[]
    fullCamSegments?: Array<{
      id: string
      startTime: number
      endTime: number
    }>
    liveAnnotations?: Array<{
      id: string
      tool: 'pen' | 'highlighter' | 'circle' | 'arrow' | 'box' | 'step'
      color: string
      strokeWidth: number
      startTime: number
      endTime: number
      mode: 'fade' | 'hold'
      points?: Array<{ normX: number; normY: number }>
      normX: number
      normY: number
      normW: number
      normH: number
      tailNormX?: number
      tailNormY?: number
      stepNumber?: number
    }>
  }

  interface LoadedSession {
    videoUrl: string
    camUrl: string | null
    telemetry: SessionTelemetry
  }

  interface HudStatePayload {
    elapsed: number
    isPaused: boolean
    micEnabled: boolean
    micLevels: number[]
    markerCount: number
    webcamEnabled?: boolean
    fullCamActive?: boolean
  }

  interface PickerCropRect {
    normX: number
    normY: number
    normW: number
    normH: number
    pixelW: number
    pixelH: number
  }

  interface SelectedPickerPayload {
    source: DesktopSource
    cropRect?: PickerCropRect | null
    displayLabel?: string
  }

  interface VisualWindowMatch {
    hwnd: string
    title: string
    source: DesktopSource
    rect: { x: number; y: number; width: number; height: number }
    pixelWidth: number
    pixelHeight: number
  }

  interface VisualPickerData {
    primaryBounds: { x: number; y: number; width: number; height: number }
    windowItems: VisualWindowMatch[]
    allSources: DesktopSource[]
  }

  interface ElectronAPI {
    minimize: () => Promise<void>
    maximize: () => Promise<void>
    close:    () => Promise<void>
    setMode:  (mode: 'recorder' | 'editor') => Promise<void>
    getSources: () => Promise<DesktopSource[]>
    prepareDisplayCapture: (sourceId: string, withAudio?: boolean) => Promise<{ ok: boolean }>
    startRecording: (
      outputDir: string,
      fromDock?: boolean,
      meta?: {
        sourceId?: string
        displayId?: string
        cropRect?: PickerCropRect | null
        nativeCursorHidden?: boolean
        preferFfmpegCapture?: boolean
        captureFps?: 30 | 60
        webcamEnabled?: boolean
      }
    ) => Promise<{ ok: boolean; mode?: 'ffmpeg' | 'fallback'; nativeCursorHidden?: boolean }>
    stopRecording: (
      blob: ArrayBuffer,
      outputDir: string,
      basename: string,
      camBlob?: ArrayBuffer | null,
      fromDock?: boolean,
      nativeCursorHidden?: boolean,
      fullCamSegments?: Array<{ id: string; startTime: number; endTime: number }>
    ) => Promise<RecordingResult>
    onBeforeHideToDock: (callback: () => void) => () => void
    abortRecording: (fromDock?: boolean) => Promise<void>
    setDockIgnoreMouse: (ignore: boolean) => void
    onDockBlur: (callback: () => void) => () => void
    setDockProtection: (enabled: boolean) => Promise<void>
    closeDock: () => Promise<void>
    openStudioLibrary: () => Promise<void>
    openStudioEditor: (videoPath: string, eventsPath: string) => Promise<void>
    getPendingEditorRecording: () => Promise<{
      videoPath: string
      eventsPath: string
      camPath?: string | null
    } | null>
    returnToDock: () => Promise<void>
    onStudioNavigate: (
      callback: (payload: {
        view: 'library' | 'editor' | 'settings'
        videoPath?: string
        eventsPath?: string
        camPath?: string | null
      }) => void
    ) => () => void
    openVisualSourcePicker: () => Promise<void>
    getVisualPickerData: () => Promise<VisualPickerData>
    completeVisualPicker: (result: SelectedPickerPayload | null) => Promise<void>
    onVisualPickerSelected: (callback: (payload: SelectedPickerPayload) => void) => () => void
    setRecordingPaused: (paused: boolean) => Promise<void>
    dropHighlightMarker: () => Promise<{ ok: boolean; ts: number }>
    toggleFullCam: () => Promise<{
      ok: boolean
      isFullCam: boolean
      segments?: Array<{ id: string; startTime: number; endTime: number }>
    }>
    notifyRecordingStarted: () => Promise<{ ok: boolean; recordingStartTimeMs: number }>
    getFullCamSegments: () => Promise<Array<{ id: string; startTime: number; endTime: number }>>
    onFullCamState: (
      callback: (payload: {
        isFullCam: boolean
        segments: Array<{ id: string; startTime: number; endTime: number }>
      }) => void
    ) => () => void
    syncHudState: (state: HudStatePayload) => Promise<void>
    sendHudCommand: (command: 'stop' | 'toggle-pause' | 'drop-marker' | 'toggle-full-cam') => Promise<void>
    onHudState: (callback: (state: HudStatePayload) => void) => () => void
    onHudCommand: (callback: (command: 'stop' | 'toggle-pause' | 'drop-marker' | 'toggle-full-cam') => void) => () => void
    onToggleRecordingHotkey: (callback: () => void) => () => void
    listRecordings: () => Promise<RecordingLibraryItem[]>
    listExports: () => Promise<ExportedVideoItem[]>
    saveRecordingThumbnail: (id: string, jpegBytes: Uint8Array) => Promise<string>
    importVideo: () => Promise<
      { ok: false } | { ok: true; videoPath: string; eventsPath: string; name: string }
    >
    deleteRecording: (
      videoPath: string,
      eventsPath?: string,
      camPath?: string | null
    ) => Promise<{ ok: boolean }>
    toggleTeleprompter: () => Promise<boolean>
    closeTeleprompter: () => Promise<void>
    getTeleprompterState: () => Promise<{ open: boolean }>
    onTeleprompterState: (callback: (payload: { open: boolean }) => void) => () => void
    toggleAnnotation: () => Promise<boolean>
    setAnnotationActive: (active: boolean) => Promise<boolean>
    getAnnotationState: () => Promise<{ active: boolean }>
    getAnnotationCaptureMap: () => Promise<{
      originX: number
      originY: number
      scaleX: number
      scaleY: number
    }>
    recordLiveAnnotation: (item: {
      id: string
      tool: 'pen' | 'highlighter' | 'circle' | 'arrow' | 'box' | 'step'
      color: string
      strokeWidth: number
      mode: 'fade' | 'hold'
      points?: Array<{ normX: number; normY: number }>
      normX: number
      normY: number
      normW: number
      normH: number
      tailNormX?: number
      tailNormY?: number
      stepNumber?: number
    }) => Promise<{ ok: boolean; startTime: number; endTime: number | null }>
    undoLiveAnnotation: (id?: string) => Promise<{ ok: boolean }>
    clearHeldLiveAnnotations: () => Promise<{ ok: boolean }>
    onAnnotationMode: (callback: (payload: { active: boolean }) => void) => () => void
    onAnnotationTransform: (
      callback: (map: { originX: number; originY: number; scaleX: number; scaleY: number }) => void
    ) => () => void
    saveProjectFile: (videoPath: string, state: unknown) => Promise<{ ok: boolean }>
    loadProjectFile: (videoPath: string) => Promise<Record<string, unknown> | null>
    loadSession: (videoPath: string, eventsPath: string) => Promise<LoadedSession>
    analyzeWaveform: (videoPath: string) => Promise<{ windowMs: number; rmsWindows: number[] }>
    extractAudioPcm: (
      videoPath: string
    ) => Promise<{ pcm: Uint8Array; sampleRate: number; channels: number } | null>
    pickMusicFile: () => Promise<{ filePath: string; name: string } | null>
    loadMusicPcm: (
      filePath: string
    ) => Promise<{ pcm: Uint8Array; sampleRate: number; channels: number } | null>
    readCachedMusicLoop: (presetId: string) => Promise<Uint8Array | null>
    saveCachedMusicLoop: (
      presetId: string,
      wavBytes: Uint8Array
    ) => Promise<{ ok: boolean; filePath?: string }>
    transcribeAudio: (
      videoPath: string,
      durationMs?: number
    ) => Promise<{
      ok: boolean
      engine: 'whisper' | 'windows-speech' | 'speech-activity' | 'none'
      segments: Array<{
        id: string
        startTime: number
        endTime: number
        text: string
        words: Array<{ word: string; start: number; end: number }>
      }>
      message?: string
    }>
    onTranscribeProgress: (
      callback: (payload: { pct: number; stage: string }) => void
    ) => () => void
    probeGpu: () => Promise<{
      available: boolean
      encoder: 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264'
      label: string
    }>
    getDefaultExportFolder: (videoPath?: string) => Promise<string>
    selectExportFolder: (currentDir?: string) => Promise<string | null>
    openInFolder: (filePath: string) => Promise<void>
    exportStart: (
      videoPath: string,
      fps: number,
      audioWav?: Uint8Array | null,
      useGpu?: boolean,
      voiceEnhancerEnabled?: boolean,
      sfxWav?: Uint8Array | null,
      outputDir?: string
    ) => Promise<{ outputPath: string; exportsDir: string; encoder: string; encoderLabel: string }>
    exportWriteFrame: (
      frameBytes: Uint8Array
    ) => Promise<{ ok: boolean; cancelled?: boolean }>
    exportFinish: () => Promise<{
      ok: boolean
      cancelled?: boolean
      outputPath?: string
      folder?: string
    }>
    exportCancel: () => Promise<{ ok: boolean; cancelled: boolean }>
    // Shell & App paths & global settings
    openFolder: (folderPath: string) => Promise<void>
    getRecordingsPath: () => Promise<string>
    getAppStorageInfo: () => Promise<{
      recordingsDir: string
      projectsDir: string
      appName: string
      appVersion: string
    }>
    pickRecordingsFolder: () => Promise<string | null>
    loadAppSettings: () => Promise<Record<string, unknown> | null>
    saveAppSettings: (prefs: Record<string, unknown>) => Promise<{ ok: boolean }>
    setThemeMode: (mode: 'light' | 'dark' | 'system') => Promise<{ ok: boolean; isDark: boolean }>
    getThemeMode: () => Promise<{ mode: string; resolved: 'light' | 'dark' }>
    onThemeChanged: (
      callback: (payload: { mode: string; resolved: 'light' | 'dark' }) => void
    ) => () => void
    setLoginItem: (enabled: boolean) => Promise<{ ok: boolean; openAtLogin: boolean }>
    setTaskbarVisible: (visible: boolean) => Promise<{ ok: boolean }>
    getMediaPermissions: () => Promise<{
      micStatus: string
      camStatus: string
      platform: string
    }>
    openSystemPrivacy: (kind: 'microphone' | 'camera' | 'screen') => Promise<{ ok: boolean }>
    getGroqConfig: () => Promise<{
      apiKey: string
      model: 'whisper-large-v3-turbo' | 'whisper-large-v3'
      language: string
    }>
    saveGroqConfig: (payload: {
      apiKey?: string
      model?: 'whisper-large-v3-turbo' | 'whisper-large-v3'
      language?: string
    }) => Promise<{ ok: boolean; error?: string }>
    selectTranscribeMediaFile: () => Promise<{ filePath: string; fileName: string } | null>
    runGroqTranscribe: (payload: {
      filePath: string
      language?: string
      model?: 'whisper-large-v3-turbo' | 'whisper-large-v3'
    }) => Promise<{
      ok: boolean
      text?: string
      segments?: Array<{ id: string; start: number; end: number; text: string }>
      language?: string
      error?: string
    }>
    exportTranscriptFile: (payload: {
      content: string
      defaultName: string
      extension: 'srt' | 'txt'
    }) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean; error?: string }>
    openExternalUrl: (url: string) => Promise<{ ok: boolean }>
    checkAppUpdates: (channel?: 'stable' | 'beta') => Promise<{
      currentVersion: string
      latestVersion: string
      upToDate: boolean
      checkedAtMs: number
      channel: string
    }>
    getUpdaterStatus: () => Promise<{
      status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
      currentVersion: string
      isPackaged: boolean
      version?: string
      percent?: number
      releaseNotes?: string
      error?: string
    }>
    checkForUpdates: (channel?: 'stable' | 'beta') => Promise<{
      ok: boolean
      packaged: boolean
      currentVersion: string
      latestVersion: string
      upToDate: boolean
      checkedAtMs: number
      channel: string
      error?: string
    }>
    downloadUpdate: () => Promise<{ ok: boolean; error?: string }>
    installUpdate: () => Promise<{ ok: boolean }>
    onUpdaterStatus: (
      callback: (payload: {
        status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
        currentVersion: string
        isPackaged: boolean
        version?: string
        percent?: number
        releaseNotes?: string
        error?: string
      }) => void
    ) => () => void
    onUpdateAvailable: (
      callback: (payload: { version: string; releaseNotes?: string }) => void
    ) => () => void
    onUpdateNotAvailable: (
      callback: (payload: { version: string }) => void
    ) => () => void
    onUpdateDownloadProgress: (
      callback: (payload: {
        percent: number
        transferred: number
        total: number
        bytesPerSecond: number
      }) => void
    ) => () => void
    onUpdateDownloaded: (
      callback: (payload: { version: string }) => void
    ) => () => void
    onUpdateError: (
      callback: (payload: { message: string }) => void
    ) => () => void
  }

  interface Window {
    electronAPI: ElectronAPI
  }
}

export {}
