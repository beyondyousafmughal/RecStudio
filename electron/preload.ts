import { contextBridge, ipcRenderer } from 'electron'

type DesktopSource = {
  id: string
  name: string
  thumbnail: string
  appIcon: string | null
  display_id: string
}

type RecordingResult = {
  videoPath: string
  eventsPath: string
  camPath?: string | null
}

type RecordingLibraryItem = {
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

type ExportedVideoItem = {
  id: string
  name: string
  filePath: string
  folder: string
  videoUrl: string
  thumbnailUrl: string | null
  createdAtMs: number
  sizeBytes: number
}

type TelemetryEvent = {
  type: 'click' | 'move' | 'key' | string
  x?: number
  y?: number
  keys?: string
  ts: number
}

type LoadedSession = {
  videoUrl: string
  camUrl: string | null
  telemetry: {
    recordingStart?: number
    durationMs?: number
    screenWidth?: number
    screenHeight?: number
    camPath?: string | null
    events?: TelemetryEvent[]
    fullCamSegments?: Array<{ id: string; startTime: number; endTime: number }>
  }
}

type PickerCropRect = {
  normX: number
  normY: number
  normW: number
  normH: number
  pixelW: number
  pixelH: number
}

type SelectedPickerPayload = {
  source: DesktopSource
  cropRect?: PickerCropRect | null
  displayLabel?: string
}

type VisualWindowMatch = {
  hwnd: string
  title: string
  source: DesktopSource
  rect: { x: number; y: number; width: number; height: number }
  pixelWidth: number
  pixelHeight: number
}

type VisualPickerData = {
  primaryBounds: { x: number; y: number; width: number; height: number }
  windowItems: VisualWindowMatch[]
  allSources: DesktopSource[]
}

contextBridge.exposeInMainWorld('electronAPI', {
  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close:    () => ipcRenderer.invoke('window:close'),
  setMode:  (mode: 'recorder' | 'editor'): Promise<void> =>
    ipcRenderer.invoke('window:setMode', mode),

  // Sources
  getSources: (): Promise<DesktopSource[]> =>
    ipcRenderer.invoke('recorder:getSources'),

  prepareDisplayCapture: (sourceId: string, withAudio = false): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('recorder:prepareDisplayCapture', { sourceId, withAudio }),

  // Recording lifecycle
  startRecording: (
    outputDir: string,
    fromDock = false,
    meta?: {
      sourceId?: string
      displayId?: string
      cropRect?: PickerCropRect | null
      nativeCursorHidden?: boolean
      preferFfmpegCapture?: boolean
      captureFps?: 30 | 60
      webcamEnabled?: boolean
    }
  ): Promise<{ ok: boolean; mode?: 'ffmpeg' | 'fallback'; nativeCursorHidden?: boolean }> =>
    ipcRenderer.invoke('recorder:start', { outputDir, fromDock, ...(meta ?? {}) }),

  stopRecording: (
    blob: ArrayBuffer,
    outputDir: string,
    basename: string,
    camBlob?: ArrayBuffer | null,
    fromDock = false,
    nativeCursorHidden?: boolean,
    fullCamSegments?: Array<{ id: string; startTime: number; endTime: number }>
  ): Promise<RecordingResult> =>
    ipcRenderer.invoke('recorder:stop', {
      blob,
      camBlob,
      outputDir,
      basename,
      fromDock,
      nativeCursorHidden,
      fullCamSegments,
    }),

  onBeforeHideToDock: (callback: () => void): (() => void) => {
    const handler = () => callback()
    ipcRenderer.on('studio:before-hide-to-dock', handler)
    return () => ipcRenderer.removeListener('studio:before-hide-to-dock', handler)
  },

  abortRecording: (fromDock = false): Promise<void> =>
    ipcRenderer.invoke('recorder:abort', fromDock),

  // Floating Dock, Studio Navigation & Visual Source Picker
  setDockIgnoreMouse: (ignore: boolean): void => {
    ipcRenderer.send('dock:set-ignore-mouse', ignore)
  },

  onDockBlur: (callback: () => void): (() => void) => {
    const handler = () => callback()
    ipcRenderer.on('dock:blurred', handler)
    return () => ipcRenderer.removeListener('dock:blurred', handler)
  },

  setDockProtection: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('dock:setProtection', enabled),

  closeDock: (): Promise<void> =>
    ipcRenderer.invoke('dock:close'),

  openStudioLibrary: (): Promise<void> =>
    ipcRenderer.invoke('studio:openLibrary'),

  openStudioEditor: (videoPath: string, eventsPath: string): Promise<void> =>
    ipcRenderer.invoke('studio:openEditor', { videoPath, eventsPath }),

  getPendingEditorRecording: (): Promise<{
    videoPath: string
    eventsPath: string
    camPath?: string | null
  } | null> => ipcRenderer.invoke('editor:get-pending-recording'),

  returnToDock: (): Promise<void> =>
    ipcRenderer.invoke('studio:returnToDock'),

  onStudioNavigate: (
    callback: (payload: {
      view: 'library' | 'editor' | 'settings'
      videoPath?: string
      eventsPath?: string
      camPath?: string | null
    }) => void
  ): (() => void) => {
    const handler = (_e: unknown, data: any) => callback(data)
    ipcRenderer.on('studio:navigate', handler)
    return () => ipcRenderer.removeListener('studio:navigate', handler)
  },

  openVisualSourcePicker: (): Promise<void> =>
    ipcRenderer.invoke('picker:open'),

  getVisualPickerData: (): Promise<VisualPickerData> =>
    ipcRenderer.invoke('picker:getVisualData'),

  completeVisualPicker: (result: SelectedPickerPayload | null): Promise<void> =>
    ipcRenderer.invoke('picker:complete', result),

  onVisualPickerSelected: (
    callback: (payload: SelectedPickerPayload) => void
  ): (() => void) => {
    const handler = (_e: unknown, data: any) => callback(data)
    ipcRenderer.on('picker:selected', handler)
    return () => ipcRenderer.removeListener('picker:selected', handler)
  },

  setRecordingPaused: (paused: boolean): Promise<void> =>
    ipcRenderer.invoke('recorder:setPaused', paused),

  dropHighlightMarker: (): Promise<{ ok: boolean; ts: number }> =>
    ipcRenderer.invoke('recorder:dropMarker'),

  toggleFullCam: (): Promise<{
    ok: boolean
    isFullCam: boolean
    segments?: Array<{ id: string; startTime: number; endTime: number }>
  }> => ipcRenderer.invoke('recording:toggleFullCam'),

  notifyRecordingStarted: (): Promise<{ ok: boolean; recordingStartTimeMs: number }> =>
    ipcRenderer.invoke('recording:started'),

  getFullCamSegments: (): Promise<Array<{ id: string; startTime: number; endTime: number }>> =>
    ipcRenderer.invoke('recording:getFullCamSegments'),

  onFullCamState: (
    callback: (payload: {
      isFullCam: boolean
      segments: Array<{ id: string; startTime: number; endTime: number }>
    }) => void
  ): (() => void) => {
    const handler = (_e: unknown, data: any) => callback(data)
    ipcRenderer.on('recorder:fullCamState', handler)
    return () => ipcRenderer.removeListener('recorder:fullCamState', handler)
  },

  // Floating HUD sync & command relay
  syncHudState: (state: {
    elapsed: number
    isPaused: boolean
    micEnabled: boolean
    micLevels: number[]
    markerCount: number
    webcamEnabled?: boolean
    fullCamActive?: boolean
  }): Promise<void> => ipcRenderer.invoke('hud:syncState', state),

  sendHudCommand: (
    command: 'stop' | 'toggle-pause' | 'drop-marker' | 'toggle-full-cam'
  ): Promise<void> => ipcRenderer.invoke('hud:command', command),

  onHudState: (
    callback: (state: {
      elapsed: number
      isPaused: boolean
      micEnabled: boolean
      micLevels: number[]
      markerCount: number
      webcamEnabled?: boolean
      fullCamActive?: boolean
    }) => void
  ): (() => void) => {
    const handler = (_e: unknown, data: any) => callback(data)
    ipcRenderer.on('hud:state', handler)
    return () => ipcRenderer.removeListener('hud:state', handler)
  },

  onHudCommand: (
    callback: (command: 'stop' | 'toggle-pause' | 'drop-marker' | 'toggle-full-cam') => void
  ): (() => void) => {
    const handler = (_e: unknown, cmd: any) => callback(cmd)
    ipcRenderer.on('hud:command', handler)
    return () => ipcRenderer.removeListener('hud:command', handler)
  },

  // Hotkey listener (Ctrl+Shift+R / Tray)
  onToggleRecordingHotkey: (callback: () => void): (() => void) => {
    const handler = () => callback()
    ipcRenderer.on('hotkey:toggle-recording', handler)
    return () => ipcRenderer.removeListener('hotkey:toggle-recording', handler)
  },

  // Recordings & Exports Library
  listRecordings: (): Promise<RecordingLibraryItem[]> =>
    ipcRenderer.invoke('recordings:list'),

  listExports: (): Promise<ExportedVideoItem[]> =>
    ipcRenderer.invoke('recordings:listExports'),

  saveRecordingThumbnail: (id: string, jpegBytes: Uint8Array): Promise<string> =>
    ipcRenderer.invoke('recordings:saveThumbnail', { id, jpegBytes }),

  importVideo: (): Promise<
    { ok: false } | { ok: true; videoPath: string; eventsPath: string; name: string }
  > => ipcRenderer.invoke('recordings:import'),

  deleteRecording: (
    videoPath: string,
    eventsPath?: string,
    camPath?: string | null
  ): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('recordings:delete', { videoPath, eventsPath, camPath }),

  // Teleprompter & Live Annotation Overlays
  toggleTeleprompter: (): Promise<boolean> =>
    ipcRenderer.invoke('teleprompter:toggle'),

  closeTeleprompter: (): Promise<void> =>
    ipcRenderer.invoke('teleprompter:close'),

  getTeleprompterState: (): Promise<{ open: boolean }> =>
    ipcRenderer.invoke('teleprompter:getState'),

  onTeleprompterState: (callback: (payload: { open: boolean }) => void): (() => void) => {
    const handler = (_e: unknown, data: { open: boolean }) => callback(data)
    ipcRenderer.on('teleprompter:state', handler)
    return () => ipcRenderer.removeListener('teleprompter:state', handler)
  },

  toggleAnnotation: (): Promise<boolean> =>
    ipcRenderer.invoke('annotate:toggle'),

  setAnnotationActive: (active: boolean): Promise<boolean> =>
    ipcRenderer.invoke('annotate:setActive', active),

  getAnnotationState: (): Promise<{ active: boolean }> =>
    ipcRenderer.invoke('annotate:getState'),

  getAnnotationCaptureMap: (): Promise<{
    originX: number
    originY: number
    scaleX: number
    scaleY: number
  }> => ipcRenderer.invoke('annotate:getCaptureMap'),

  recordLiveAnnotation: (item: unknown): Promise<{ ok: boolean; startTime: number; endTime: number | null }> =>
    ipcRenderer.invoke('annotate:recordItem', item),

  undoLiveAnnotation: (id?: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('annotate:undoLast', id),

  clearHeldLiveAnnotations: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('annotate:clearHeld'),

  onAnnotationMode: (callback: (payload: { active: boolean }) => void): (() => void) => {
    const handler = (_e: unknown, data: { active: boolean }) => callback(data)
    ipcRenderer.on('annotate:mode', handler)
    return () => ipcRenderer.removeListener('annotate:mode', handler)
  },

  onAnnotationTransform: (
    callback: (map: { originX: number; originY: number; scaleX: number; scaleY: number }) => void
  ): (() => void) => {
    const handler = (_e: unknown, data: { originX: number; originY: number; scaleX: number; scaleY: number }) =>
      callback(data)
    ipcRenderer.on('annotate:transform', handler)
    return () => ipcRenderer.removeListener('annotate:transform', handler)
  },

  // Companion project auto-save JSON
  saveProjectFile: (videoPath: string, state: unknown): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('project:saveState', { videoPath, state }),

  loadProjectFile: (videoPath: string): Promise<Record<string, unknown> | null> =>
    ipcRenderer.invoke('project:loadState', videoPath),

  // Editor
  loadSession: (videoPath: string, eventsPath: string): Promise<LoadedSession> =>
    ipcRenderer.invoke('editor:loadSession', { videoPath, eventsPath }),

  analyzeWaveform: (videoPath: string): Promise<{ windowMs: number; rmsWindows: number[] }> =>
    ipcRenderer.invoke('editor:analyzeWaveform', videoPath),

  extractAudioPcm: (
    videoPath: string
  ): Promise<{ pcm: Uint8Array; sampleRate: number; channels: number } | null> =>
    ipcRenderer.invoke('editor:extractAudioPcm', videoPath),

  pickMusicFile: (): Promise<{ filePath: string; name: string } | null> =>
    ipcRenderer.invoke('music:pickFile'),

  loadMusicPcm: (
    filePath: string
  ): Promise<{ pcm: Uint8Array; sampleRate: number; channels: number } | null> =>
    ipcRenderer.invoke('music:loadPcm', filePath),

  readCachedMusicLoop: (presetId: string): Promise<Uint8Array | null> =>
    ipcRenderer.invoke('music:readCachedLoop', presetId),

  saveCachedMusicLoop: (
    presetId: string,
    wavBytes: Uint8Array
  ): Promise<{ ok: boolean; filePath?: string }> =>
    ipcRenderer.invoke('music:saveCachedLoop', { presetId, wavBytes }),

  transcribeAudio: (
    videoPath: string,
    durationMs?: number
  ): Promise<{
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
  }> => ipcRenderer.invoke('editor:transcribeAudio', { videoPath, durationMs }),

  onTranscribeProgress: (
    callback: (payload: { pct: number; stage: string }) => void
  ): (() => void) => {
    const handler = (_e: unknown, data: { pct: number; stage: string }) => callback(data)
    ipcRenderer.on('editor:transcribeProgress', handler)
    return () => ipcRenderer.removeListener('editor:transcribeProgress', handler)
  },

  // Groq Whisper Speech-to-Text
  getGroqConfig: (): Promise<{
    apiKey: string
    model: 'whisper-large-v3-turbo' | 'whisper-large-v3'
    language: string
  }> => ipcRenderer.invoke('settings:getGroqConfig'),

  saveGroqConfig: (payload: {
    apiKey?: string
    model?: 'whisper-large-v3-turbo' | 'whisper-large-v3'
    language?: string
  }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('settings:saveGroqConfig', payload),

  selectTranscribeMediaFile: (): Promise<{ filePath: string; fileName: string } | null> =>
    ipcRenderer.invoke('transcribe:selectMediaFile'),

  runGroqTranscribe: (payload: {
    filePath: string
    language?: string
    model?: 'whisper-large-v3-turbo' | 'whisper-large-v3'
  }): Promise<{
    ok: boolean
    text?: string
    segments?: Array<{ id: string; start: number; end: number; text: string }>
    language?: string
    error?: string
  }> => ipcRenderer.invoke('transcribe:run', payload),

  exportTranscriptFile: (payload: {
    content: string
    defaultName: string
    extension: 'srt' | 'txt'
  }): Promise<{ ok: boolean; filePath?: string; canceled?: boolean; error?: string }> =>
    ipcRenderer.invoke('transcribe:exportFile', payload),

  openExternalUrl: (url: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('shell:openExternalUrl', url),

  // MP4 Export
  probeGpu: (): Promise<{
    available: boolean
    encoder: 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264'
    label: string
  }> => ipcRenderer.invoke('export:probeGpu'),

  getDefaultExportFolder: (videoPath?: string): Promise<string> =>
    ipcRenderer.invoke('export:getDefaultFolder', videoPath),

  selectExportFolder: (currentDir?: string): Promise<string | null> =>
    ipcRenderer.invoke('export:selectFolder', currentDir),

  openInFolder: (filePath: string): Promise<void> =>
    ipcRenderer.invoke('export:openInFolder', filePath),

  exportStart: (
    videoPath: string,
    fps: number,
    audioWav?: Uint8Array | null,
    useGpu?: boolean,
    voiceEnhancerEnabled?: boolean,
    sfxWav?: Uint8Array | null,
    outputDir?: string
  ): Promise<{ outputPath: string; exportsDir: string; encoder: string; encoderLabel: string }> =>
    ipcRenderer.invoke('export:start', {
      videoPath,
      fps,
      audioWav,
      sfxWav,
      useGpu,
      voiceEnhancerEnabled,
      outputDir,
    }),

  exportWriteFrame: (
    frameBytes: Uint8Array
  ): Promise<{ ok: boolean; cancelled?: boolean }> =>
    ipcRenderer.invoke('export:writeFrame', frameBytes),

  exportFinish: (): Promise<{
    ok: boolean
    cancelled?: boolean
    outputPath?: string
    folder?: string
  }> => ipcRenderer.invoke('export:finish'),

  exportCancel: (): Promise<{ ok: boolean; cancelled: boolean }> =>
    ipcRenderer.invoke('export:cancel'),

  // Shell
  openFolder: (folderPath: string): Promise<void> =>
    ipcRenderer.invoke('shell:openFolder', folderPath),

  // App paths & global settings
  getRecordingsPath: (): Promise<string> =>
    ipcRenderer.invoke('app:getRecordingsPath'),

  getAppStorageInfo: (): Promise<{
    recordingsDir: string
    projectsDir: string
    appName: string
    appVersion: string
  }> => ipcRenderer.invoke('app:getStorageInfo'),

  pickRecordingsFolder: (): Promise<string | null> =>
    ipcRenderer.invoke('app:pickRecordingsFolder'),

  loadAppSettings: (): Promise<Record<string, unknown> | null> =>
    ipcRenderer.invoke('settings:load'),

  saveAppSettings: (prefs: Record<string, unknown>): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('settings:save', prefs),

  setThemeMode: (mode: 'light' | 'dark' | 'system'): Promise<{ ok: boolean; isDark: boolean }> =>
    ipcRenderer.invoke('settings:setTheme', mode),

  getThemeMode: (): Promise<{ mode: string; resolved: 'light' | 'dark' }> =>
    ipcRenderer.invoke('theme:getMode'),

  onThemeChanged: (
    callback: (payload: { mode: string; resolved: 'light' | 'dark' }) => void
  ): (() => void) => {
    const handler = (_e: unknown, payload: { mode: string; resolved: 'light' | 'dark' }) =>
      callback(payload)
    ipcRenderer.on('theme:changed', handler)
    return () => ipcRenderer.removeListener('theme:changed', handler)
  },

  setLoginItem: (enabled: boolean): Promise<{ ok: boolean; openAtLogin: boolean }> =>
    ipcRenderer.invoke('settings:setLoginItem', enabled),

  setTaskbarVisible: (visible: boolean): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('settings:setTaskbarVisible', visible),

  getMediaPermissions: (): Promise<{
    micStatus: string
    camStatus: string
    platform: string
  }> => ipcRenderer.invoke('settings:getMediaPermissions'),

  openSystemPrivacy: (kind: 'microphone' | 'camera' | 'screen'): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('settings:openSystemPrivacy', kind),

  checkAppUpdates: (channel?: 'stable' | 'beta'): Promise<{
    currentVersion: string
    latestVersion: string
    upToDate: boolean
    checkedAtMs: number
    channel: string
  }> => ipcRenderer.invoke('settings:checkUpdates', channel),

  // GitHub Releases Auto-Updater
  getUpdaterStatus: (): Promise<{
    status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
    currentVersion: string
    isPackaged: boolean
    version?: string
    percent?: number
    releaseNotes?: string
    error?: string
  }> => ipcRenderer.invoke('updater:getStatus'),

  checkForUpdates: (channel?: 'stable' | 'beta'): Promise<{
    ok: boolean
    packaged: boolean
    currentVersion: string
    latestVersion: string
    upToDate: boolean
    checkedAtMs: number
    channel: string
    error?: string
  }> => ipcRenderer.invoke('updater:check', channel),

  downloadUpdate: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('updater:download'),

  installUpdate: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('updater:install'),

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
  ): (() => void) => {
    const handler = (_e: unknown, payload: any) => callback(payload)
    ipcRenderer.on('updater:status', handler)
    return () => ipcRenderer.removeListener('updater:status', handler)
  },

  onUpdateAvailable: (
    callback: (payload: { version: string; releaseNotes?: string }) => void
  ): (() => void) => {
    const handler = (_e: unknown, payload: any) => callback(payload)
    ipcRenderer.on('updater:update-available', handler)
    return () => ipcRenderer.removeListener('updater:update-available', handler)
  },

  onUpdateNotAvailable: (
    callback: (payload: { version: string }) => void
  ): (() => void) => {
    const handler = (_e: unknown, payload: any) => callback(payload)
    ipcRenderer.on('updater:update-not-available', handler)
    return () => ipcRenderer.removeListener('updater:update-not-available', handler)
  },

  onUpdateDownloadProgress: (
    callback: (payload: {
      percent: number
      transferred: number
      total: number
      bytesPerSecond: number
    }) => void
  ): (() => void) => {
    const handler = (_e: unknown, payload: any) => callback(payload)
    ipcRenderer.on('updater:download-progress', handler)
    return () => ipcRenderer.removeListener('updater:download-progress', handler)
  },

  onUpdateDownloaded: (
    callback: (payload: { version: string }) => void
  ): (() => void) => {
    const handler = (_e: unknown, payload: any) => callback(payload)
    ipcRenderer.on('updater:update-downloaded', handler)
    return () => ipcRenderer.removeListener('updater:update-downloaded', handler)
  },

  onUpdateError: (
    callback: (payload: { message: string }) => void
  ): (() => void) => {
    const handler = (_e: unknown, payload: any) => callback(payload)
    ipcRenderer.on('updater:error', handler)
    return () => ipcRenderer.removeListener('updater:error', handler)
  },
})
