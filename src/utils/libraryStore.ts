import { APP_HANDLE } from '../constants/brand'

export interface LibraryFolder {
  id: string
  name: string
  createdAtMs: number
}

export interface ProjectMeta {
  title?: string
  folderId?: string | null
  updatedAtMs?: number
}

export type MotionPresetId = 'focused' | 'cinematic'
export type DefaultExportResolution = '1080p' | '4k'
export type DefaultExportFps = 30 | 60
export type AppThemeMode = 'light' | 'dark' | 'system'
export type AppLanguage = 'en' | 'es' | 'fr' | 'de'

export interface StudioPreferences {
  // General
  themeMode: AppThemeMode
  language: AppLanguage
  showInTaskbar: boolean
  hideFromTaskbarWhileRecording: boolean
  launchAtLogin: boolean
  customRecordingsDir: string | null
  autoDownloadUpdates: boolean
  experimentalUpdates: boolean
  updateChannel: 'stable' | 'beta'
  defaultExportResolution: DefaultExportResolution
  defaultExportFps: DefaultExportFps
  defaultGpuExport: boolean
  dockFirstStartup: boolean
  // Recording
  defaultCountdown: 0 | 3 | 5
  preferFfmpegCapture: boolean
  captureFps: 30 | 60
  defaultMicEnabled: boolean
  defaultSysAudioEnabled: boolean
  hideRecordingControls: boolean
  // Motion (global defaults remembered for new projects)
  autoAddZooms: boolean
  connectZooms: boolean
  motionPreset: MotionPresetId
  // Account (Local Profile)
  profileName: string
  profileInitials: string
  defaultHandle: string
}

export const DEFAULT_STUDIO_PREFERENCES: StudioPreferences = {
  themeMode: 'dark',
  language: 'en',
  showInTaskbar: true,
  hideFromTaskbarWhileRecording: true,
  launchAtLogin: false,
  customRecordingsDir: null,
  autoDownloadUpdates: true,
  experimentalUpdates: false,
  updateChannel: 'stable',
  defaultExportResolution: '1080p',
  defaultExportFps: 60,
  defaultGpuExport: true,
  dockFirstStartup: true,
  defaultCountdown: 0,
  preferFfmpegCapture: true,
  captureFps: 60,
  defaultMicEnabled: false,
  defaultSysAudioEnabled: false,
  hideRecordingControls: true,
  autoAddZooms: true,
  connectZooms: false,
  motionPreset: 'cinematic',
  profileName: 'Local profile',
  profileInitials: 'LP',
  defaultHandle: APP_HANDLE,
}

const FOLDERS_KEY = 'recstudio_library_folders_v1'
const LEGACY_FOLDERS_KEY = 'recodely_library_folders_v1'
const META_KEY = 'recstudio_library_project_meta_v1'
const LEGACY_META_KEY = 'recodely_library_project_meta_v1'
const PREFS_KEY = 'recstudio_studio_preferences_v1'
const LEGACY_PREFS_KEY = 'recodely_studio_preferences_v1'

function readWithLegacyFallback(newKey: string, legacyKey: string): string | null {
  const cur = localStorage.getItem(newKey)
  if (cur !== null) return cur
  const legacy = localStorage.getItem(legacyKey)
  if (legacy !== null) {
    try {
      localStorage.setItem(newKey, legacy)
    } catch {
      // ignore storage quota errors
    }
  }
  return legacy
}

export function loadFolders(): LibraryFolder[] {
  try {
    const raw = readWithLegacyFallback(FOLDERS_KEY, LEGACY_FOLDERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveFolders(folders: LibraryFolder[]) {
  try {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders))
  } catch {
    // ignore storage quota errors
  }
}

export function createFolder(name: string): LibraryFolder[] {
  const trimmed = name.trim()
  const existing = loadFolders()
  if (!trimmed) return existing
  const next: LibraryFolder[] = [
    ...existing,
    {
      id: `folder-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: trimmed,
      createdAtMs: Date.now(),
    },
  ]
  saveFolders(next)
  return next
}

export function deleteFolder(folderId: string): LibraryFolder[] {
  const next = loadFolders().filter((f) => f.id !== folderId)
  saveFolders(next)

  const meta = loadProjectMetaMap()
  let changed = false
  for (const key of Object.keys(meta)) {
    if (meta[key]?.folderId === folderId) {
      meta[key] = { ...meta[key], folderId: null }
      changed = true
    }
  }
  if (changed) saveProjectMetaMap(meta)
  return next
}

export function loadProjectMetaMap(): Record<string, ProjectMeta> {
  try {
    const raw = readWithLegacyFallback(META_KEY, LEGACY_META_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveProjectMetaMap(map: Record<string, ProjectMeta>) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(map))
  } catch {
    // ignore
  }
}

export function updateProjectMeta(id: string, patch: Partial<ProjectMeta>): Record<string, ProjectMeta> {
  const map = loadProjectMetaMap()
  map[id] = {
    ...(map[id] ?? {}),
    ...patch,
    updatedAtMs: Date.now(),
  }
  saveProjectMetaMap(map)
  return map
}

export function removeProjectMetaIds(ids: string[]): Record<string, ProjectMeta> {
  const map = loadProjectMetaMap()
  for (const id of ids) {
    delete map[id]
  }
  saveProjectMetaMap(map)
  return map
}

export function normalizeStudioPreferences(raw: unknown): StudioPreferences {
  const parsed = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const cd = parsed.defaultCountdown
  const res = parsed.defaultExportResolution
  const expFps = parsed.defaultExportFps
  const capFps = parsed.captureFps
  const preset = parsed.motionPreset
  const theme = parsed.themeMode
  const lang = parsed.language
  const recDir =
    typeof parsed.customRecordingsDir === 'string' && parsed.customRecordingsDir.trim().length > 0
      ? parsed.customRecordingsDir.trim()
      : null
  const rawName = typeof parsed.profileName === 'string' && parsed.profileName.trim().length > 0
    ? parsed.profileName.trim().slice(0, 40)
    : DEFAULT_STUDIO_PREFERENCES.profileName
  const rawInitials =
    typeof parsed.profileInitials === 'string' && parsed.profileInitials.trim().length > 0
      ? parsed.profileInitials.trim().toUpperCase().slice(0, 2)
      : rawName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('') || DEFAULT_STUDIO_PREFERENCES.profileInitials
  const rawHandle =
    typeof parsed.defaultHandle === 'string' && parsed.defaultHandle.trim().length > 0
      ? parsed.defaultHandle.trim().slice(0, 32)
      : DEFAULT_STUDIO_PREFERENCES.defaultHandle

  return {
    themeMode: theme === 'light' || theme === 'system' ? theme : 'dark',
    language: lang === 'es' || lang === 'fr' || lang === 'de' ? lang : 'en',
    showInTaskbar:
      typeof parsed.showInTaskbar === 'boolean'
        ? parsed.showInTaskbar
        : DEFAULT_STUDIO_PREFERENCES.showInTaskbar,
    hideFromTaskbarWhileRecording:
      typeof parsed.hideFromTaskbarWhileRecording === 'boolean'
        ? parsed.hideFromTaskbarWhileRecording
        : DEFAULT_STUDIO_PREFERENCES.hideFromTaskbarWhileRecording,
    launchAtLogin:
      typeof parsed.launchAtLogin === 'boolean'
        ? parsed.launchAtLogin
        : DEFAULT_STUDIO_PREFERENCES.launchAtLogin,
    customRecordingsDir: recDir,
    autoDownloadUpdates:
      typeof parsed.autoDownloadUpdates === 'boolean'
        ? parsed.autoDownloadUpdates
        : DEFAULT_STUDIO_PREFERENCES.autoDownloadUpdates,
    experimentalUpdates:
      typeof parsed.experimentalUpdates === 'boolean'
        ? parsed.experimentalUpdates
        : DEFAULT_STUDIO_PREFERENCES.experimentalUpdates,
    updateChannel: parsed.updateChannel === 'beta' ? 'beta' : 'stable',
    defaultExportResolution: res === '4k' ? '4k' : '1080p',
    defaultExportFps: expFps === 30 ? 30 : 60,
    defaultGpuExport:
      typeof parsed.defaultGpuExport === 'boolean'
        ? parsed.defaultGpuExport
        : DEFAULT_STUDIO_PREFERENCES.defaultGpuExport,
    dockFirstStartup:
      typeof parsed.dockFirstStartup === 'boolean'
        ? parsed.dockFirstStartup
        : DEFAULT_STUDIO_PREFERENCES.dockFirstStartup,
    defaultCountdown: cd === 3 || cd === 5 ? cd : 0,
    preferFfmpegCapture:
      typeof parsed.preferFfmpegCapture === 'boolean'
        ? parsed.preferFfmpegCapture
        : DEFAULT_STUDIO_PREFERENCES.preferFfmpegCapture,
    captureFps: capFps === 30 ? 30 : 60,
    defaultMicEnabled:
      typeof parsed.defaultMicEnabled === 'boolean' ? parsed.defaultMicEnabled : false,
    defaultSysAudioEnabled:
      typeof parsed.defaultSysAudioEnabled === 'boolean' ? parsed.defaultSysAudioEnabled : false,
    hideRecordingControls:
      typeof parsed.hideRecordingControls === 'boolean'
        ? parsed.hideRecordingControls
        : DEFAULT_STUDIO_PREFERENCES.hideRecordingControls,
    autoAddZooms:
      typeof parsed.autoAddZooms === 'boolean'
        ? parsed.autoAddZooms
        : DEFAULT_STUDIO_PREFERENCES.autoAddZooms,
    connectZooms:
      typeof parsed.connectZooms === 'boolean'
        ? parsed.connectZooms
        : DEFAULT_STUDIO_PREFERENCES.connectZooms,
    motionPreset: preset === 'focused' ? 'focused' : 'cinematic',
    profileName: rawName,
    profileInitials: rawInitials,
    defaultHandle: rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`,
  }
}

export function applyDocumentTheme(mode: AppThemeMode) {
  try {
    const resolved =
      mode === 'system'
        ? window.matchMedia?.('(prefers-color-scheme: light)')?.matches
          ? 'light'
          : 'dark'
        : mode
    document.documentElement.setAttribute('data-theme', resolved)
    document.documentElement.setAttribute('data-theme-mode', mode)
  } catch {
    // ignore
  }
}

export function initWindowThemeSync() {
  if (typeof window === 'undefined') return
  applyDocumentTheme(loadStudioPreferences().themeMode)
  window.electronAPI?.getThemeMode?.().then((res) => {
    if (!res) return
    document.documentElement.setAttribute('data-theme', res.resolved)
    document.documentElement.setAttribute('data-theme-mode', res.mode)
  }).catch(() => {})
  window.electronAPI?.onThemeChanged?.((payload) => {
    document.documentElement.setAttribute('data-theme', payload.resolved)
    document.documentElement.setAttribute('data-theme-mode', payload.mode)
  })
  window.addEventListener('storage', (e) => {
    if (e.key === PREFS_KEY && e.newValue) {
      try {
        const parsed = normalizeStudioPreferences(JSON.parse(e.newValue))
        applyDocumentTheme(parsed.themeMode)
      } catch {
        // ignore
      }
    }
  })
  const mq = window.matchMedia?.('(prefers-color-scheme: light)')
  mq?.addEventListener?.('change', () => {
    if (document.documentElement.getAttribute('data-theme-mode') === 'system') {
      applyDocumentTheme('system')
    }
  })
}

export function loadStudioPreferences(): StudioPreferences {
  try {
    const raw = readWithLegacyFallback(PREFS_KEY, LEGACY_PREFS_KEY)
    if (!raw) return { ...DEFAULT_STUDIO_PREFERENCES }
    return normalizeStudioPreferences(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_STUDIO_PREFERENCES }
  }
}

export function saveStudioPreferences(prefs: StudioPreferences) {
  const normalized = normalizeStudioPreferences(prefs)
  applyDocumentTheme(normalized.themeMode)
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(normalized))
    window.dispatchEvent(new CustomEvent('recstudio:prefs-updated', { detail: normalized }))
  } catch {
    // ignore
  }
  try {
    void window.electronAPI?.saveAppSettings?.(normalized as unknown as Record<string, unknown>)
  } catch {
    // ignore outside Electron
  }
}

export interface SavedProjectEditorState {
  settings: Record<string, unknown>
  blurRegions?: unknown[]
  callouts?: unknown[]
  splitPointsMs?: number[]
  manualCuts?: unknown[]
  speedRanges?: unknown[]
  silenceRemoved?: boolean
  zoomSegments?: unknown[]
  zoomSchemaVersion?: number
  savedAtMs: number
}

function getEditorStateKey(videoPath: string): string {
  const file = videoPath.split(/[\\/]/).pop() ?? videoPath
  return `recstudio_editor_autosave_v1_${file.replace(/\.(webm|mp4)$/i, '')}`
}

function getLegacyEditorStateKey(videoPath: string): string {
  const file = videoPath.split(/[\\/]/).pop() ?? videoPath
  return `recodely_editor_autosave_v1_${file.replace(/\.(webm|mp4)$/i, '')}`
}

export function loadProjectEditorState(videoPath: string): SavedProjectEditorState | null {
  try {
    const raw = readWithLegacyFallback(
      getEditorStateKey(videoPath),
      getLegacyEditorStateKey(videoPath)
    )
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as SavedProjectEditorState) : null
  } catch {
    return null
  }
}

export function saveProjectEditorState(videoPath: string, state: Omit<SavedProjectEditorState, 'savedAtMs'>) {
  try {
    localStorage.setItem(
      getEditorStateKey(videoPath),
      JSON.stringify({ ...state, savedAtMs: Date.now() })
    )
  } catch {
    // ignore storage limits
  }
}

// ── Queued offscreen thumbnail generator (single active slot = zero scroll jank) ──
let thumbQueueChain: Promise<void> = Promise.resolve()
const inFlightIds = new Set<string>()

async function captureAndCacheThumbnail(
  id: string,
  videoUrl: string,
  durationMsHint: number
): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.src = videoUrl
    video.muted = true
    video.preload = 'auto'
    video.playsInline = true

    let settled = false
    const cleanup = (result: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      video.removeEventListener('loadeddata', onLoadedData)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
      try {
        video.pause()
        video.removeAttribute('src')
        video.load()
      } catch {
        // ignore
      }
      resolve(result)
    }

    const hardTimer = setTimeout(() => cleanup(null), 4000)

    const onError = () => cleanup(null)

    const captureFrame = () => {
      try {
        const vw = video.videoWidth || 1280
        const vh = video.videoHeight || 720
        const targetW = 480
        const targetH = 270
        const canvas = document.createElement('canvas')
        canvas.width = targetW
        canvas.height = targetH
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          cleanup(null)
          return
        }
        ctx.fillStyle = '#0A0A0C'
        ctx.fillRect(0, 0, targetW, targetH)
        const scale = Math.max(targetW / vw, targetH / vh)
        const dw = vw * scale
        const dh = vh * scale
        ctx.drawImage(video, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh)

        canvas.toBlob(
          async (blob) => {
            if (!blob) {
              cleanup(null)
              return
            }
            try {
              const bytes = new Uint8Array(await blob.arrayBuffer())
              const cachedUrl = await window.electronAPI.saveRecordingThumbnail(id, bytes)
              cleanup(cachedUrl)
            } catch {
              cleanup(null)
            }
          },
          'image/jpeg',
          0.82
        )
      } catch {
        cleanup(null)
      }
    }

    const onSeeked = () => {
      setTimeout(captureFrame, 40)
    }

    const onLoadedData = () => {
      const hintSec = durationMsHint > 0 ? durationMsHint / 1000 : 2
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : hintSec
      const seekSec = Math.min(0.5, Math.max(0.05, dur * 0.25))
      try {
        video.currentTime = seekSec
      } catch {
        captureFrame()
      }
    }

    video.addEventListener('loadeddata', onLoadedData)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
  })
}

export function enqueueThumbnailExtraction(
  id: string,
  videoUrl: string,
  durationMsHint: number,
  onReady: (id: string, thumbnailUrl: string) => void
) {
  if (inFlightIds.has(id)) return
  inFlightIds.add(id)

  thumbQueueChain = thumbQueueChain.then(async () => {
    try {
      const url = await captureAndCacheThumbnail(id, videoUrl, durationMsHint)
      if (url) onReady(id, url)
    } finally {
      inFlightIds.delete(id)
    }
  })
}
