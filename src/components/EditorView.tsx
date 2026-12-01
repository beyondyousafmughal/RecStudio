import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import {
  Home,
  Film,
  ChevronDown,
  Undo2,
  Redo2,
  Search,
  Minus,
  Square,
  X,
  Download,
  Crop,
  Video,
  Check,
  Smartphone,
  FolderOpen,
} from 'lucide-react'
import EditorSidebar from './EditorSidebar'
import AspectRatioPopover from './AspectRatioPopover'
import VideoCropOverlay from './VideoCropOverlay'
import type { ActiveProjectMotionState, SettingsTabId } from './SettingsModal'
import TimelineScrubber, {
  OverlayTimelineItem,
  SelectionRange,
  TimelineOverlayRef,
} from './TimelineScrubber'
import {
  ASPECT_RATIO_DIMENSIONS,
  AspectRatioMode,
  BlurRegion,
  CALLOUT_COLOR_PRESETS,
  CameraState,
  CalloutKind,
  CanvasCallout,
  DEFAULT_ADVANCED_ENABLED,
  DEFAULT_EDITOR_SETTINGS,
  DEFAULT_MOBILE_EDITOR_SETTINGS,
  DEFAULT_SOURCE_CROP,
  EditorSettings,
  FullCamSegment,
  LiveAnnotation,
  MotionPresetId,
  SourceCropInsets,
  SpotlightRegion,
  WebcamAnchor,
  WebcamCorner,
  WebcamPositionPreset,
  ZoomSegment,
  applyMotionPresetToSettings,
  clampWebcamCenterPixels,
  computeFullCamBlend,
  computeSourceCropNorm,
  createManualZoomSegment,
  evaluateCameraAtTime,
  evaluateCursorAtTime,
  extractClickPoints,
  extractCursorSamples,
  extractHighlightMarkers,
  extractKeystrokeEvents,
  extractScrollNavEvents,
  generateAutoZoomBlocks,
  getEffectiveProjectSettings,
  normalizeAdvancedEnabled,
  sanitizeZoomBlocks,
  ZOOM_MIN_GAP_MS,
  getCornerCenterPixels,
  getWebcamPresetCenterPixels,
  hasActiveSourceCrop,
  isMobileAspectRatio,
  isWebcamCornerPreset,
  loadBrandPresetFromStorage,
  normalizeSourceCrop,
  resolveCanvasDimensions,
  resolveEffectiveWebcamAnchor,
  resolveSmartWebcamCorner,
  stepSpringCamera,
  stepWebcamPosition,
} from '../utils/autoZoom'
import {
  CaptionSegment,
  distributeScriptAcrossSpeech,
  parseSrtToCaptions,
  rebuildWordsFromText,
} from '../utils/captions'
import {
  OverlayDragMode,
  SelectedOverlayRef,
  computeFrameLayout,
  getFloatingWebcamBubbleBox,
  getOverlayCanvasBox,
  hitTestOverlaysInCanvas,
  renderEditorFrame,
  resetLastValidFrameCache,
} from '../utils/canvasRenderer'
import { autoDetectBlurRange } from '../utils/blurAutoDetect'
import {
  CutRange,
  FreezeFrameItem,
  SpeedMultiplier,
  SpeedRange,
  buildEditedTimeline,
  detectSilenceCutsFromRms,
  findCutAtSourceTime,
  getSpeedAtSourceTime,
  getTotalTimelineDurationMs,
  mapSourceToTimelineTime,
  mapTimelineToSourceTime,
  outputTimeToSourceTime,
} from '../utils/timelineEdit'
import {
  buildEditedAudioWav,
  buildSfxTrackWav,
  pcmBytesToAudioBuffer,
  playClickSoundPreview,
  playSwooshSound,
} from '../utils/soundFx'
import {
  BackgroundMusicConfig,
  BuiltInMusicLoopId,
  computeSpeechDuckingCurve,
  evaluateMusicGainAtOutputTime,
  extractMiniWaveformBars,
  loadBuiltInMusicLoop,
  loadMusicBufferFromConfig,
} from '../utils/musicEngine'
import {
  loadProjectEditorState,
  loadProjectMetaMap,
  loadStudioPreferences,
  saveProjectEditorState,
  updateProjectMeta,
} from '../utils/libraryStore'

export interface EditorCommandBridge {
  toggleShortsMode: () => void
  setAspectRatio: (mode: AspectRatioMode) => void
  applyBrandPreset: () => void
  exportMp4: () => void
  toggleWebcam: () => void
  toggleWindowFrame: () => void
  toggleDynamicTilt: () => void
}

interface EditorViewProps {
  videoPath: string
  eventsPath: string
  onBack: () => void
  onNewRecording?: () => void
  onRegisterCommands?: (cmds: EditorCommandBridge | null) => void
  onOpenCommandPalette?: () => void
  onSwitchSession?: (videoPath: string, eventsPath: string) => void
  onOpenSettings?: (tab?: SettingsTabId) => void
  onActiveMotionChange?: (motion: ActiveProjectMotionState | null) => void
}

interface EditorSnapshot {
  projectTitle: string
  activeAspectRatio: AspectRatioMode
  desktopSettings: EditorSettings
  mobileSettings: EditorSettings
  segments: ZoomSegment[]
  blurRegions: BlurRegion[]
  spotlightRegions: SpotlightRegion[]
  callouts: CanvasCallout[]
  liveAnnotations: LiveAnnotation[]
  fullCamSegments: FullCamSegment[]
  captions: CaptionSegment[]
  splitPointsMs: number[]
  manualCuts: CutRange[]
  speedRanges: SpeedRange[]
  freezeFrames: FreezeFrameItem[]
  musicConfig: BackgroundMusicConfig | null
  silenceRemoved: boolean
}

interface PreviewAudioChain {
  ctx: AudioContext
  dryGain: GainNode
  wetGain: GainNode
  analyser: AnalyserNode
  timeData: Uint8Array<ArrayBuffer>
}

function getAudioEnergyAtTime(rms: number[], timeMs: number): number {
  if (!Array.isArray(rms) || rms.length === 0) return 0
  const idx = Math.floor(Math.max(0, timeMs) / 50)
  const raw = idx >= 0 && idx < rms.length ? rms[idx] : 0
  return Number.isFinite(raw) ? Math.max(0, Math.min(1, raw * 4.5)) : 0
}

type ExportPresetId = '1080p-60' | '4k-60' | 'shorts-hd' | '1080p-30'

function estimateExportPresetMetrics(
  presetId: ExportPresetId,
  editedDurationMs: number,
  usingGpu: boolean
): { sizeText: string; timeText: string } {
  const durationSec = Math.max(0.1, editedDurationMs / 1000)
  const spec =
    presetId === '4k-60'
      ? { videoMbps: 35, fps: 60, pixelFactor: 3.5 }
      : presetId === '1080p-30'
      ? { videoMbps: 8, fps: 30, pixelFactor: 1.0 }
      : { videoMbps: 12, fps: 60, pixelFactor: 1.0 }

  // Target H.264 video bitrate + 192 kbps AAC audio
  const totalMbps = spec.videoMbps + 0.192
  const sizeMb = (totalMbps * durationSec) / 8
  const sizeText =
    sizeMb >= 1024
      ? `~${(sizeMb / 1024).toFixed(2)} GB`
      : sizeMb >= 10
      ? `~${Math.round(sizeMb)} MB`
      : `~${Math.max(0.1, sizeMb).toFixed(1)} MB`

  const totalFrames = Math.max(1, Math.round(durationSec * spec.fps))
  const baseFramesPerSec = usingGpu ? 85 : 38
  const effectiveFps = baseFramesPerSec / spec.pixelFactor
  const estSeconds = Math.max(1, Math.round(1.5 + totalFrames / effectiveFps))
  const timeText =
    estSeconds < 60
      ? `~${estSeconds}s`
      : estSeconds % 60 === 0
      ? `~${Math.floor(estSeconds / 60)}m`
      : `~${Math.floor(estSeconds / 60)}m ${estSeconds % 60}s`

  return { sizeText, timeText }
}

type ExportModalState =
  | { status: 'idle' }
  | { status: 'configure' }
  | { status: 'rendering'; frame: number; totalFrames: number; pct: number; label: string }
  | { status: 'finalizing'; pct: number; label: string }
  | { status: 'done'; outputPath: string; folder: string }
  | { status: 'error'; message: string }

function formatExportErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
  return cleaned || 'An unexpected error occurred while exporting the MP4.'
}

function formatElapsedClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function seekVideoSafely(video: HTMLVideoElement, targetSec: number): Promise<void> {
  if (Math.abs(video.currentTime - targetSec) < 0.004 && video.readyState >= 2) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      video.removeEventListener('seeked', done)
      resolve()
    }
    video.addEventListener('seeked', done)
    video.currentTime = targetSec
    setTimeout(done, 450)
  })
}

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.92): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode canvas frame'))
          return
        }
        const buf = await blob.arrayBuffer()
        resolve(new Uint8Array(buf))
      },
      'image/jpeg',
      quality
    )
  })
}

async function resolveVideoDurationMs(
  video: HTMLVideoElement,
  fallbackDurationMs: number
): Promise<number> {
  const safeFallback =
    Number.isFinite(fallbackDurationMs) && fallbackDurationMs > 0
      ? fallbackDurationMs
      : 1000

  let resolvedMs =
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration * 1000
      : safeFallback

  if (!Number.isFinite(video.duration) || video.duration === Infinity || Number.isNaN(video.duration)) {
    await new Promise<void>((resolve) => {
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        video.removeEventListener('seeked', onSeeked)
        video.removeEventListener('timeupdate', onTimeUpdate)
        resolve()
      }
      const onTimeUpdate = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          resolvedMs = video.duration * 1000
        }
      }
      const onSeeked = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          resolvedMs = video.duration * 1000
        }
        try {
          video.currentTime = 0
        } catch {
          // ignore
        }
        setTimeout(finish, 60)
      }
      video.addEventListener('timeupdate', onTimeUpdate)
      video.addEventListener('seeked', onSeeked)
      try {
        video.currentTime = 1e7
      } catch {
        finish()
      }
      // Hard safety timeout so slow WebM Infinity duration probes don't clip the timeline early
      setTimeout(finish, 5000)
    })
  } else if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      let finished = false
      const done = () => {
        if (finished) return
        finished = true
        video.removeEventListener('loadeddata', done)
        resolve()
      }
      video.addEventListener('loadeddata', done)
      setTimeout(done, 2500)
    })
  }

  return Number.isFinite(resolvedMs) && resolvedMs > 0
    ? Math.max(100, Math.max(resolvedMs, safeFallback > 0 && !Number.isFinite(video.duration) ? safeFallback : 0))
    : safeFallback
}

export default function EditorView({
  videoPath,
  eventsPath,
  onBack,
  onNewRecording,
  onRegisterCommands,
  onOpenCommandPalette,
  onSwitchSession,
  onOpenSettings,
  onActiveMotionChange,
}: EditorViewProps) {
  const [activeAspectRatio, setActiveAspectRatio] = useState<AspectRatioMode>('16:9')
  const [desktopSettings, setDesktopSettings] = useState<EditorSettings>(DEFAULT_EDITOR_SETTINGS)
  const [mobileSettings, setMobileSettings] = useState<EditorSettings>(
    DEFAULT_MOBILE_EDITOR_SETTINGS
  )
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 })
  const activeCustomDims = useMemo(() => {
    const base = isMobileAspectRatio(activeAspectRatio) ? mobileSettings : desktopSettings
    return { width: base.customWidth, height: base.customHeight }
  }, [activeAspectRatio, desktopSettings, mobileSettings])
  const canvasDims = useMemo(
    () =>
      resolveCanvasDimensions(
        activeAspectRatio,
        videoDims,
        activeCustomDims.width,
        activeCustomDims.height
      ),
    [activeAspectRatio, videoDims, activeCustomDims.width, activeCustomDims.height]
  )
  const isMobileMode = isMobileAspectRatio(activeAspectRatio, canvasDims)
  const settings: EditorSettings = useMemo(
    () => ({
      ...(isMobileMode ? mobileSettings : desktopSettings),
      aspectRatio: activeAspectRatio,
      customWidth: canvasDims.width,
      customHeight: canvasDims.height,
    }),
    [isMobileMode, mobileSettings, desktopSettings, activeAspectRatio, canvasDims.width, canvasDims.height]
  )

  const [focusTabRequest, setFocusTabRequest] = useState<{
    tab: 'scene' | 'cursor' | 'camera' | 'mobile' | 'captions' | 'audio' | 'settings'
    nonce: number
  } | null>(null)
  const [showMobileSafeZone, setShowMobileSafeZone] = useState(false)
  const [captions, setCaptions] = useState<CaptionSegment[]>([])
  const [selectedCaptionId, setSelectedCaptionId] = useState<string | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const [transcribeProgress, setTranscribeProgress] = useState<{
    pct: number
    stage: string
  } | null>(null)
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null)

  const videoDimsRefForSwitch = useRef(videoDims)
  videoDimsRefForSwitch.current = videoDims
  const canvasDimsRef = useRef(canvasDims)
  canvasDimsRef.current = canvasDims

  const switchAspectRatio = useCallback(
    (mode: AspectRatioMode, customDims?: { w: number; h: number }) => {
      const targetDims = resolveCanvasDimensions(
        mode,
        videoDimsRefForSwitch.current,
        customDims?.w ?? settingsRef.current.customWidth,
        customDims?.h ?? settingsRef.current.customHeight
      )
      const wasMobile = isMobileAspectRatio(activeAspectRatio, canvasDimsRef.current)
      const willBeMobile = isMobileAspectRatio(mode, targetDims)
      setActiveAspectRatio(mode)
      if (willBeMobile) {
        setMobileSettings((m) => ({
          ...m,
          aspectRatio: mode,
          ...(customDims ? { customWidth: targetDims.width, customHeight: targetDims.height } : {}),
        }))
        if (!wasMobile) {
          setFocusTabRequest((prev) => ({ tab: 'mobile', nonce: (prev?.nonce ?? 0) + 1 }))
        }
      } else {
        setDesktopSettings((d) => ({
          ...d,
          aspectRatio: mode,
          ...(customDims ? { customWidth: targetDims.width, customHeight: targetDims.height } : {}),
        }))
      }
    },
    [activeAspectRatio]
  )

  const regenerateZoomSegmentsRef = useRef<(s: EditorSettings, preserveManual?: boolean) => void>(() => {})

  const setSettings = useCallback(
    (updater: EditorSettings | ((prev: EditorSettings) => EditorSettings)) => {
      const current = settingsRef.current
      const resolved = typeof updater === 'function' ? updater(current) : updater
      if (resolved.aspectRatio !== current.aspectRatio) {
        switchAspectRatio(resolved.aspectRatio)
        return
      }
      const nextAdv = normalizeAdvancedEnabled(resolved.advancedEnabled)
      const prevAdv = normalizeAdvancedEnabled(current.advancedEnabled)
      const advChanged =
        nextAdv.scene !== prevAdv.scene ||
        nextAdv.cursor !== prevAdv.cursor ||
        nextAdv.camera !== prevAdv.camera ||
        nextAdv.mobile !== prevAdv.mobile ||
        nextAdv.audio !== prevAdv.audio
      const resolvedDims = resolveCanvasDimensions(
        resolved.aspectRatio,
        videoDimsRefForSwitch.current,
        resolved.customWidth,
        resolved.customHeight
      )
      if (isMobileAspectRatio(resolved.aspectRatio, resolvedDims)) {
        setMobileSettings({ ...resolved, advancedEnabled: nextAdv })
        if (advChanged) {
          setDesktopSettings((d) => ({ ...d, advancedEnabled: nextAdv }))
        }
      } else {
        setDesktopSettings({ ...resolved, advancedEnabled: nextAdv })
        if (advChanged) {
          setMobileSettings((m) => ({ ...m, advancedEnabled: nextAdv }))
        }
      }
      if (resolved.clickZoomDurationMs !== current.clickZoomDurationMs) {
        regenerateZoomSegmentsRef.current(resolved, true)
      }
    },
    [switchAspectRatio]
  )

  const [telemetry, setTelemetry] = useState<SessionTelemetry | null>(null)
  const [hasWebcam, setHasWebcam] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTimeMs, setCurrentTimeMs] = useState(0)
  const [durationMs, setDurationMs] = useState(0)
  const [activeZoomDisplay, setActiveZoomDisplay] = useState(1)
  const [exportState, setExportState] = useState<ExportModalState>({ status: 'idle' })
  const fallbackExportDir = useMemo(() => {
    const sep = videoPath.includes('\\') ? '\\' : '/'
    const lastSep = Math.max(videoPath.lastIndexOf('\\'), videoPath.lastIndexOf('/'))
    return lastSep > 0 ? `${videoPath.slice(0, lastSep)}${sep}exports` : ''
  }, [videoPath])
  const [exportOutputDir, setExportOutputDir] = useState<string>(fallbackExportDir)
  const exportOutputDirRef = useRef<string>(exportOutputDir)
  exportOutputDirRef.current = exportOutputDir
  const [exportCancelledToast, setExportCancelledToast] = useState(false)
  const exportCancelToastTimerRef = useRef<number | null>(null)
  const [exportStartTimeMs, setExportStartTimeMs] = useState<number | null>(null)
  const [exportElapsedSec, setExportElapsedSec] = useState<number>(0)
  const [confirmingCancelExport, setConfirmingCancelExport] = useState(false)

  // Header & Stage UI state: inline project title, Clips popover, Auto|Crop bar, Aspect popover
  const defaultTitle =
    (videoPath.split(/[\\/]/).pop() ?? 'Untitled Recording').replace(/\.(webm|mp4)$/i, '')
  const [projectMetaId, setProjectMetaId] = useState<string | null>(null)
  const [projectTitle, setProjectTitle] = useState<string>(defaultTitle)
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [clipsMenuOpen, setClipsMenuOpen] = useState(false)
  const [availableClips, setAvailableClips] = useState<RecordingLibraryItem[]>([])
  const [stageMode, setStageMode] = useState<'auto' | 'crop'>('auto')
  const [draftCrop, setDraftCrop] = useState<SourceCropInsets>({ ...DEFAULT_SOURCE_CROP })
  const stageModeRef = useRef<'auto' | 'crop'>('auto')
  stageModeRef.current = stageMode
  const [aspectPopoverOpen, setAspectPopoverOpen] = useState(false)
  const clipsMenuRef = useRef<HTMLDivElement | null>(null)
  const stageBarRef = useRef<HTMLDivElement | null>(null)

  // Phase 4 & Pro Timeline state: Blur Tool, Spotlight, Callouts, Splits, Silence Cuts, Speed Ramps, Freeze, Music, Export Config
  const [blurToolActive, setBlurToolActive] = useState(false)
  const [blurRegions, setBlurRegions] = useState<BlurRegion[]>([])
  const [autoDetectingBlurId, setAutoDetectingBlurId] = useState<string | null>(null)
  const [autoDetectProgressPct, setAutoDetectProgressPct] = useState<number>(0)
  const [autoDetectConfirmedBlurId, setAutoDetectConfirmedBlurId] = useState<string | null>(null)
  const blurAutoDetectAbortRef = useRef<{ blurId: string; controller: AbortController } | null>(null)
  const autoDetectNoticeTimerRef = useRef<number | null>(null)
  const videoUrlRef = useRef<string>('')
  const [draftBlurRect, setDraftBlurRect] = useState<{
    normX: number
    normY: number
    normW: number
    normH: number
  } | null>(null)

  const [spotlightToolActive, setSpotlightToolActive] = useState(false)
  const [spotlightRegions, setSpotlightRegions] = useState<SpotlightRegion[]>([])
  const [draftSpotlightRect, setDraftSpotlightRect] = useState<{
    normX: number
    normY: number
    normW: number
    normH: number
  } | null>(null)
  const [freezeFrames, setFreezeFrames] = useState<FreezeFrameItem[]>([])
  const [musicConfig, setMusicConfig] = useState<BackgroundMusicConfig | null>(null)
  const [musicLoading, setMusicLoading] = useState(false)
  const musicBufferRef = useRef<AudioBuffer | null>(null)
  const musicPlayNodeRef = useRef<{
    ctx: AudioContext
    source: AudioBufferSourceNode
    gain: GainNode
  } | null>(null)

  const [calloutToolKind, setCalloutToolKind] = useState<CalloutKind | null>(null)
  const [calloutColor, setCalloutColor] = useState<string>(CALLOUT_COLOR_PRESETS[0])
  const [calloutText, setCalloutText] = useState<string>('Key Step')
  const [callouts, setCallouts] = useState<CanvasCallout[]>([])
  const [draftCallout, setDraftCallout] = useState<Omit<
    CanvasCallout,
    'id' | 'startMs' | 'endMs'
  > | null>(null)
  const [liveAnnotations, setLiveAnnotations] = useState<LiveAnnotation[]>([])
  const [fullCamSegments, setFullCamSegments] = useState<FullCamSegment[]>([])
  const [selectedOverlay, setSelectedOverlay] = useState<SelectedOverlayRef>(null)
  const [inlineBadgeEdit, setInlineBadgeEdit] = useState<{
    id: string
    text: string
    leftPct: number
    topPct: number
  } | null>(null)
  const [commitDragTick, setCommitDragTick] = useState(0)

  const [rmsWindows, setRmsWindows] = useState<number[]>([])
  const [detectedSilences, setDetectedSilences] = useState<CutRange[]>([])
  const [silenceRemoved, setSilenceRemoved] = useState(false)
  const [manualCuts, setManualCuts] = useState<CutRange[]>([])
  const [splitPointsMs, setSplitPointsMs] = useState<number[]>([])
  const [speedRanges, setSpeedRanges] = useState<SpeedRange[]>([])
  const [selection, setSelection] = useState<SelectionRange | null>(null)

  const [exportPreset, setExportPreset] = useState<ExportPresetId>(() => {
    const p = loadStudioPreferences()
    if (p.defaultExportResolution === '4k') return '4k-60'
    return p.defaultExportFps === 30 ? '1080p-30' : '1080p-60'
  })
  const [useGpuExport, setUseGpuExport] = useState(true)
  const [gpuInfo, setGpuInfo] = useState<{
    available: boolean
    encoder: string
    label: string
  }>({ available: false, encoder: 'libx264', label: 'Checking GPU…' })

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const camVideoRef = useRef<HTMLVideoElement | null>(null)
  const customBgImageRef = useRef<HTMLImageElement | null>(null)
  const bgImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const cameraRef = useRef<CameraState>({ scale: 1, focusX: 0.5, focusY: 0.5 })
  const tiltRef = useRef<{ pitch: number; yaw: number }>({ pitch: 0, yaw: 0 })
  const webcamCornerRef = useRef<WebcamCorner>(DEFAULT_EDITOR_SETTINGS.webcamCorner)
  const webcamPosRef = useRef<{ x: number; y: number } | null>(null)
  const [hoveringWebcamBubble, setHoveringWebcamBubble] = useState(false)
  const [isDraggingWebcam, setIsDraggingWebcam] = useState(false)
  const webcamDragRef = useRef<{
    startClientX: number
    startClientY: number
    startCanvasX: number
    startCanvasY: number
    origCenterCanvasX: number
    origCenterCanvasY: number
    bubbleSize: number
    canvasW: number
    canvasH: number
    uiScale: number
    moved: boolean
  } | null>(null)
  const webcamGlideRef = useRef<{
    from: { x: number; y: number }
    to: { x: number; y: number }
    startTs: number
    durationMs: number
    rafId: number
  } | null>(null)
  const exportCancelledRef = useRef(false)
  const exportAbortRef = useRef<AbortController | null>(null)
  const prevPlayTimeMsRef = useRef(0)
  const lastFiredClickPlayRef = useRef(-9999)
  const lastFiredSwooshPlayRef = useRef(-9999)
  const blurDragStartRef = useRef<{ normX: number; normY: number } | null>(null)
  const spotlightDragStartRef = useRef<{ normX: number; normY: number } | null>(null)
  const calloutDragStartRef = useRef<{ normX: number; normY: number } | null>(null)
  const overlayDragRef = useRef<{
    ref: NonNullable<SelectedOverlayRef>
    mode: OverlayDragMode
    startNormX: number
    startNormY: number
    startCanvasX: number
    startCanvasY: number
    centerCanvasX: number
    centerCanvasY: number
    origStartCanvasDist: number
    startClientX: number
    startClientY: number
    moved: boolean
    origBlur?: BlurRegion
    origSpotlight?: SpotlightRegion
    origCallout?: CanvasCallout
    origLive?: LiveAnnotation
  } | null>(null)
  const canvasClickBlockedRef = useRef(false)
  const suppressUndoSnapshotRef = useRef(false)
  const audioChainRef = useRef<PreviewAudioChain | null>(null)
  const playheadSubscribersRef = useRef<Set<(timeMs: number) => void>>(new Set())
  const zoomBadgeRef = useRef<HTMLSpanElement | null>(null)
  const subscribePlayhead = useCallback((cb: (timeMs: number) => void) => {
    playheadSubscribersRef.current.add(cb)
    return () => {
      playheadSubscribersRef.current.delete(cb)
    }
  }, [])

  const settingsRef = useRef(settings)
  const isPlayingRef = useRef(isPlaying)
  const durationMsRef = useRef(durationMs)
  const currentTimeMsRef = useRef(currentTimeMs)
  const seekEpochRef = useRef(0)
  const videoDimsRef = useRef(videoDims)
  const blurRegionsRef = useRef(blurRegions)
  const draftBlurRef = useRef(draftBlurRect)
  const blurToolRef = useRef(blurToolActive)
  const spotlightRegionsRef = useRef(spotlightRegions)
  const draftSpotlightRef = useRef(draftSpotlightRect)
  const spotlightToolRef = useRef(spotlightToolActive)
  const freezeFramesRef = useRef(freezeFrames)
  const musicConfigRef = useRef(musicConfig)
  const calloutsRef = useRef(callouts)
  const draftCalloutRef = useRef(draftCallout)
  const calloutToolRef = useRef(calloutToolKind)
  const liveAnnotationsRef = useRef(liveAnnotations)
  const fullCamSegmentsRef = useRef(fullCamSegments)
  const selectedOverlayRef = useRef(selectedOverlay)
  const selectedCaptionIdRef = useRef(selectedCaptionId)
  const exportStateStatusRef = useRef(exportState.status)
  const inlineBadgeEditRef = useRef(inlineBadgeEdit)
  const timelineDeleteActionRef = useRef<(() => boolean) | null>(null)
  const captionsRef = useRef(captions)
  const showMobileSafeZoneRef = useRef(showMobileSafeZone)
  const mobileSettingsRef = useRef(mobileSettings)
  const desktopSettingsRef = useRef(desktopSettings)

  settingsRef.current = settings
  isPlayingRef.current = isPlaying
  durationMsRef.current = durationMs
  videoDimsRef.current = videoDims
  blurRegionsRef.current = blurRegions
  draftBlurRef.current = draftBlurRect
  blurToolRef.current = blurToolActive
  spotlightRegionsRef.current = spotlightRegions
  draftSpotlightRef.current = draftSpotlightRect
  spotlightToolRef.current = spotlightToolActive
  freezeFramesRef.current = freezeFrames
  musicConfigRef.current = musicConfig
  calloutsRef.current = callouts
  draftCalloutRef.current = draftCallout
  calloutToolRef.current = calloutToolKind
  liveAnnotationsRef.current = liveAnnotations
  fullCamSegmentsRef.current = fullCamSegments
  selectedOverlayRef.current = selectedOverlay
  selectedCaptionIdRef.current = selectedCaptionId
  exportStateStatusRef.current = exportState.status
  inlineBadgeEditRef.current = inlineBadgeEdit
  captionsRef.current = captions
  showMobileSafeZoneRef.current = showMobileSafeZone
  mobileSettingsRef.current = mobileSettings
  desktopSettingsRef.current = desktopSettings

  const totalTimelineDurationMs = useMemo(
    () => getTotalTimelineDurationMs(durationMs, freezeFrames),
    [durationMs, freezeFrames]
  )
  const totalTimelineDurationMsRef = useRef(totalTimelineDurationMs)
  totalTimelineDurationMsRef.current = totalTimelineDurationMs

  const {
    settings: effectiveSettings,
    musicConfig: effectiveMusicConfig,
    showMobileSafeZone: effectiveShowMobileSafeZone,
    silenceRemoved: effectiveSilenceRemoved,
  } = useMemo(
    () => getEffectiveProjectSettings(settings, musicConfig, showMobileSafeZone, silenceRemoved),
    [settings, musicConfig, showMobileSafeZone, silenceRemoved]
  )

  const effectiveSettingsRef = useRef(effectiveSettings)
  const effectiveMusicConfigRef = useRef(effectiveMusicConfig)
  const effectiveShowMobileSafeZoneRef = useRef(effectiveShowMobileSafeZone)
  effectiveSettingsRef.current = effectiveSettings
  effectiveMusicConfigRef.current = effectiveMusicConfig
  effectiveShowMobileSafeZoneRef.current = effectiveShowMobileSafeZone

  const clicks = useMemo(
    () => extractClickPoints(telemetry, videoDims.w, videoDims.h),
    [telemetry, videoDims.w, videoDims.h]
  )
  const scrollNavEvents = useMemo(
    () => extractScrollNavEvents(telemetry, videoDims.w, videoDims.h),
    [telemetry, videoDims.w, videoDims.h]
  )
  const keystrokes = useMemo(() => extractKeystrokeEvents(telemetry), [telemetry])
  const markers = useMemo(() => extractHighlightMarkers(telemetry), [telemetry])
  const cursorSamples = useMemo(
    () =>
      extractCursorSamples(
        telemetry,
        videoDims.w,
        videoDims.h,
        effectiveSettings.cursorSmoothingStrength
      ),
    [telemetry, videoDims.w, videoDims.h, effectiveSettings.cursorSmoothingStrength]
  )

  const [segments, setSegments] = useState<ZoomSegment[]>([])
  const MAX_HISTORY = 50
  const historyPastRef = useRef<EditorSnapshot[]>([])
  const historyFutureRef = useRef<EditorSnapshot[]>([])
  const lastSnapshotJsonRef = useRef<string>('')
  const lastSnapshotObjRef = useRef<EditorSnapshot | null>(null)
  const lastHistoryCoalesceRef = useRef<{ key: string; ts: number } | null>(null)
  const skipNextSnapshotRef = useRef(false)
  const isHydratingRef = useRef(true)
  const [, setHistoryTick] = useState(0)

  const allCuts = useMemo(
    () => (effectiveSilenceRemoved ? [...detectedSilences, ...manualCuts] : [...manualCuts]),
    [effectiveSilenceRemoved, detectedSilences, manualCuts]
  )
  const editedTimeline = useMemo(
    () => buildEditedTimeline(durationMs, allCuts, speedRanges, splitPointsMs, freezeFrames),
    [durationMs, allCuts, speedRanges, splitPointsMs, freezeFrames]
  )

  const duckCurve = useMemo(
    () =>
      computeSpeechDuckingCurve({
        rmsWindows,
        windowMs: 50,
        segments: editedTimeline.segments,
        editedDurationMs: editedTimeline.editedDurationMs,
        autoDuck: effectiveMusicConfig?.autoDuck === true,
        duckLevelPct: effectiveMusicConfig?.duckLevel ?? 28,
      }),
    [
      rmsWindows,
      editedTimeline.segments,
      editedTimeline.editedDurationMs,
      effectiveMusicConfig?.autoDuck,
      effectiveMusicConfig?.duckLevel,
    ]
  )
  const duckCurveRef = useRef(duckCurve)
  duckCurveRef.current = duckCurve
  const editedTimelineRef = useRef(editedTimeline)
  editedTimelineRef.current = editedTimeline

  const clicksRef = useRef(clicks)
  const scrollNavRef = useRef(scrollNavEvents)
  const keystrokesRef = useRef(keystrokes)
  const cursorSamplesRef = useRef(cursorSamples)
  const segmentsRef = useRef(segments)
  const cutsRef = useRef(allCuts)
  const speedRangesRef = useRef(speedRanges)
  const rmsWindowsRef = useRef(rmsWindows)
  clicksRef.current = clicks
  scrollNavRef.current = scrollNavEvents
  keystrokesRef.current = keystrokes
  cursorSamplesRef.current = cursorSamples
  segmentsRef.current = segments
  cutsRef.current = allCuts
  speedRangesRef.current = speedRanges
  rmsWindowsRef.current = rmsWindows

  const regenerateZoomSegments = useCallback((s: EditorSettings, preserveManual = true) => {
    const eff = getEffectiveProjectSettings(s).settings
    const regenerated = generateAutoZoomBlocks(
      clicksRef.current,
      [],
      durationMsRef.current,
      {
        zoomOnClicks: eff.autoZoom && eff.autoZoomOnClicks,
        clickStrength: eff.zoomStrength,
        clickZoomDurationMs: eff.clickZoomDurationMs,
      }
    )
    if (!preserveManual) {
      setSegments(regenerated)
      return
    }
    setSegments((prev) => {
      const manual = prev.filter((seg) => seg.isManual)
      if (manual.length === 0) return sanitizeZoomBlocks(regenerated, durationMsRef.current)
      const nonCollidingAuto = regenerated.filter(
        (autoSeg) =>
          !manual.some(
            (m) =>
              autoSeg.inStartMs < m.outEndMs + ZOOM_MIN_GAP_MS &&
              autoSeg.outEndMs + ZOOM_MIN_GAP_MS > m.inStartMs
          )
      )
      return sanitizeZoomBlocks([...manual, ...nonCollidingAuto], durationMsRef.current)
    })
  }, [])
  regenerateZoomSegmentsRef.current = regenerateZoomSegments

  const handleRegenerateSmartZooms = useCallback(() => {
    regenerateZoomSegments(settingsRef.current, true)
  }, [regenerateZoomSegments])

  const computeWebcamTarget = useCallback(
    (
      timeMs: number,
      camera: CameraState,
      s: EditorSettings,
      prevCorner: WebcamCorner
    ): {
      corner: WebcamCorner
      targetPx: { x: number; y: number }
      norm: { x: number; y: number }
    } => {
      const dims = resolveCanvasDimensions(
        s.aspectRatio,
        videoDimsRef.current,
        s.customWidth,
        s.customHeight
      )
      const baseDims = ASPECT_RATIO_DIMENSIONS[s.aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['16:9']
      const refWidth =
        s.aspectRatio === 'auto' || s.aspectRatio === 'custom'
          ? dims.height > dims.width
            ? 1080
            : 1920
          : baseDims.width
      const baseUiScale = Math.max(0.55, dims.width / Math.max(1, refWidth))
      const effPad = s.showBackground !== false ? s.padding : 0
      const margin = Math.max(28, Math.min(effPad * 0.65, 56))
      const scaledSize = s.webcamSize * baseUiScale
      const scaledMargin = margin * baseUiScale

      const anchor = resolveEffectiveWebcamAnchor(s)
      if (
        anchor === 'custom' &&
        typeof s.camX === 'number' &&
        Number.isFinite(s.camX) &&
        typeof s.camY === 'number' &&
        Number.isFinite(s.camY)
      ) {
        const targetPx = clampWebcamCenterPixels(
          s.camX * dims.width,
          s.camY * dims.height,
          dims.width,
          dims.height,
          scaledSize,
          8 * baseUiScale
        )
        return {
          corner: prevCorner,
          targetPx,
          norm: {
            x: targetPx.x / Math.max(1, dims.width),
            y: targetPx.y / Math.max(1, dims.height),
          },
        }
      }

      if (anchor === 'left' || anchor === 'right' || anchor === 'bottom') {
        const targetPx = getWebcamPresetCenterPixels(
          anchor,
          dims.width,
          dims.height,
          scaledSize,
          scaledMargin
        )
        return {
          corner: prevCorner,
          targetPx,
          norm: {
            x: targetPx.x / Math.max(1, dims.width),
            y: targetPx.y / Math.max(1, dims.height),
          },
        }
      }

      const cursor = evaluateCursorAtTime(timeMs, cursorSamplesRef.current)

      const pad = Math.max(0, Math.min(effPad, Math.min(dims.width, dims.height) * 0.25))
      const availW = dims.width - pad * 2
      const availH = dims.height - pad * 2
      let frameW = availW
      let frameH = availH
      const userCrop = normalizeSourceCrop(s.crop)
      const croppedVw = videoDimsRef.current.w * Math.max(0.15, 1 - userCrop.left - userCrop.right)
      const croppedVh = videoDimsRef.current.h * Math.max(0.15, 1 - userCrop.top - userCrop.bottom)
      if (
        s.aspectRatio === '16:9' ||
        s.aspectRatio === 'auto' ||
        s.aspectRatio === 'yt-banner' ||
        s.aspectRatio === 'yt-thumb' ||
        s.aspectRatio === 'yt-video' ||
        s.aspectRatio === 'twitter-tweet' ||
        (s.showBackground === false && s.aspectRatio === 'custom')
      ) {
        const va = croppedVw / Math.max(1, croppedVh)
        const aa = availW / Math.max(1, availH)
        if (va > aa) frameH = availW / va
        else frameW = availH * va
      }
      const crop = computeSourceCropNorm(
        videoDimsRef.current.w,
        videoDimsRef.current.h,
        frameW / Math.max(1, frameH),
        camera,
        userCrop
      )
      const viewX = (cursor.normX - crop.normSx) / crop.normSw
      const viewY = (cursor.normY - crop.normSy) / crop.normSh

      const cornerAnchor: WebcamCorner = isWebcamCornerPreset(anchor) ? anchor : s.webcamCorner
      const nextCorner = resolveSmartWebcamCorner(
        cornerAnchor,
        viewX,
        viewY,
        camera.scale > 1.08,
        s.smartDodge,
        prevCorner
      )
      const targetPx = getCornerCenterPixels(
        nextCorner,
        dims.width,
        dims.height,
        scaledSize,
        scaledMargin
      )
      return {
        corner: nextCorner,
        targetPx,
        norm: {
          x: targetPx.x / Math.max(1, dims.width),
          y: targetPx.y / Math.max(1, dims.height),
        },
      }
    },
    []
  )

  const drawStaticFrame = useCallback(() => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const s = effectiveSettingsRef.current
    const vMs = currentTimeMsRef.current
    const mapped = mapTimelineToSourceTime(vMs, freezeFramesRef.current)
    const tMs = mapped.srcMs
    const baseCam = evaluateCameraAtTime(
      tMs,
      segmentsRef.current,
      s.zoomStrength,
      s.autoZoom,
      s.aspectRatio,
      cursorSamplesRef.current,
      s.connectZooms,
      s.motionEaseStyle
    )
    const driftMul =
      mapped.isFreeze && mapped.activeFreeze?.slowZoomDrift
        ? 1 + 0.06 * (mapped.freezeProgress * mapped.freezeProgress * (3 - 2 * mapped.freezeProgress))
        : 1
    const targetCam = driftMul > 1 ? { ...baseCam, scale: baseCam.scale * driftMul } : baseCam
    cameraRef.current = targetCam
    setActiveZoomDisplay(targetCam.scale)

    const { corner, targetPx, norm } = computeWebcamTarget(tMs, targetCam, s, s.webcamCorner)
    webcamCornerRef.current = corner
    const glidingPos = webcamGlideRef.current && webcamPosRef.current ? webcamPosRef.current : null
    if (!glidingPos) {
      webcamPosRef.current = targetPx
    }
    const activePos = glidingPos ?? targetPx
    const activeNorm = glidingPos
      ? {
          x: glidingPos.x / Math.max(1, canvasDimsRef.current.width),
          y: glidingPos.y / Math.max(1, canvasDimsRef.current.height),
        }
      : norm

    const speed = mapped.isFreeze ? 1 : getSpeedAtSourceTime(tMs, speedRangesRef.current)

    renderEditorFrame({
      ctx,
      video,
      camVideo: camVideoRef.current,
      camera: targetCam,
      settings: s,
      customBgImage: customBgImageRef.current,
      timeMs: tMs,
      overlayTimeMs: vMs,
      clicks: clicksRef.current,
      cursorSamples: cursorSamplesRef.current,
      keystrokes: keystrokesRef.current,
      blurRegions: blurRegionsRef.current,
      draftBlurRect: draftBlurRef.current,
      showBlurGuides: blurToolRef.current,
      spotlightRegions: spotlightRegionsRef.current,
      draftSpotlightRect: draftSpotlightRef.current,
      callouts: calloutsRef.current,
      draftCallout: draftCalloutRef.current,
      liveAnnotations: liveAnnotationsRef.current,
      selectedOverlay: selectedOverlayRef.current,
      captions: captionsRef.current,
      showMobileSafeZone: effectiveShowMobileSafeZoneRef.current,
      playbackSpeed: speed,
      tilt: { pitch: 0, yaw: 0 },
      webcamCenterPx: activePos,
      webcamCenterNorm: activeNorm,
      fullCamSegments: fullCamSegmentsRef.current,
      outputDims: canvasDimsRef.current,
      audioEnergy: mapped.isFreeze ? 0 : getAudioEnergyAtTime(rmsWindowsRef.current, tMs),
      durationMs: totalTimelineDurationMsRef.current,
    })
  }, [computeWebcamTarget])

  const cancelWebcamGlide = useCallback(() => {
    if (webcamGlideRef.current) {
      cancelAnimationFrame(webcamGlideRef.current.rafId)
      webcamGlideRef.current = null
    }
  }, [])

  const handleSelectWebcamPreset = useCallback(
    (preset: WebcamPositionPreset) => {
      cancelWebcamGlide()
      const s = settingsRef.current
      const dims = canvasDimsRef.current
      const baseDims = ASPECT_RATIO_DIMENSIONS[s.aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['16:9']
      const refWidth =
        s.aspectRatio === 'auto' || s.aspectRatio === 'custom'
          ? dims.height > dims.width
            ? 1080
            : 1920
          : baseDims.width
      const baseUiScale = Math.max(0.55, dims.width / Math.max(1, refWidth))
      const effPad = s.showBackground !== false ? s.padding : 0
      const margin = Math.max(28, Math.min(effPad * 0.65, 56))
      const targetPx = getWebcamPresetCenterPixels(
        preset,
        dims.width,
        dims.height,
        s.webcamSize * baseUiScale,
        margin * baseUiScale
      )
      const camX = targetPx.x / Math.max(1, dims.width)
      const camY = targetPx.y / Math.max(1, dims.height)

      if (!isPlayingRef.current && webcamPosRef.current) {
        const from = { ...webcamPosRef.current }
        const dist = Math.hypot(targetPx.x - from.x, targetPx.y - from.y)
        if (dist > 2) {
          const startTs = performance.now()
          const durationMs = 170
          const step = (now: number) => {
            if (!webcamGlideRef.current) return
            const t = Math.min(1, (now - startTs) / durationMs)
            const eased = 1 - Math.pow(1 - t, 3)
            webcamPosRef.current = {
              x: from.x + (targetPx.x - from.x) * eased,
              y: from.y + (targetPx.y - from.y) * eased,
            }
            drawStaticFrame()
            if (t < 1) {
              webcamGlideRef.current.rafId = requestAnimationFrame(step)
            } else {
              webcamGlideRef.current = null
              webcamPosRef.current = targetPx
              drawStaticFrame()
            }
          }
          webcamGlideRef.current = {
            from,
            to: targetPx,
            startTs,
            durationMs,
            rafId: requestAnimationFrame(step),
          }
        }
      }

      setSettings((prev) => ({
        ...prev,
        camX,
        camY,
        webcamAnchor: preset,
        ...(isWebcamCornerPreset(preset)
          ? {
              webcamCorner: preset,
              ...(isMobileAspectRatio(prev.aspectRatio, dims)
                ? { mobileBubbleCorner: preset }
                : {}),
            }
          : {}),
      }))
    },
    [cancelWebcamGlide, drawStaticFrame, setSettings]
  )

  // Probe hardware GPU encoder availability once on mount
  useEffect(() => {
    window.electronAPI
      .probeGpu()
      .then((res) => {
        setGpuInfo(res)
        setUseGpuExport(res.available && loadStudioPreferences().defaultGpuExport)
      })
      .catch(() => {
        setGpuInfo({ available: false, encoder: 'libx264', label: 'CPU (libx264)' })
        setUseGpuExport(false)
      })
  }, [])

  // Resolve preferred/default export folder on mount, recording change & when Export modal opens
  useEffect(() => {
    let active = true
    window.electronAPI
      ?.getDefaultExportFolder?.(videoPath)
      .then((dir) => {
        if (active && typeof dir === 'string' && dir.trim()) {
          setExportOutputDir(dir)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [videoPath])

  useEffect(() => {
    if (exportState.status !== 'rendering' && exportState.status !== 'finalizing') {
      setConfirmingCancelExport(false)
      return
    }
    if (exportStartTimeMs === null) return
    const updateElapsed = () => {
      setExportElapsedSec(Math.max(0, Math.floor((Date.now() - exportStartTimeMs) / 1000)))
    }
    updateElapsed()
    const intervalId = window.setInterval(updateElapsed, 1000)
    return () => {
      window.clearInterval(intervalId)
    }
  }, [exportState.status, exportStartTimeMs])

  useEffect(() => {
    if (exportState.status !== 'configure') return
    let active = true
    window.electronAPI
      ?.getDefaultExportFolder?.(videoPath)
      .then((dir) => {
        if (active && typeof dir === 'string' && dir.trim()) {
          setExportOutputDir(dir)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [exportState.status, videoPath])

  const loadCachedBgImage = useCallback((url: string): Promise<HTMLImageElement | null> => {
    const cached = bgImageCacheRef.current.get(url)
    if (cached && cached.complete && cached.naturalWidth > 0) {
      return Promise.resolve(cached)
    }
    return new Promise((resolve) => {
      const img = new Image()
      let settled = false
      const finish = (result: HTMLImageElement | null) => {
        if (settled) return
        settled = true
        if (result && result.naturalWidth > 0) {
          bgImageCacheRef.current.set(url, result)
          resolve(result)
        } else {
          resolve(null)
        }
      }
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => finish(img)).catch(() => finish(img))
        } else {
          finish(img)
        }
      }
      img.onerror = () => finish(null)
      img.src = url
      if (img.complete && img.naturalWidth > 0) {
        finish(img)
      }
    })
  }, [])

  // Load custom / preset wallpaper image and trigger immediate redraw
  useEffect(() => {
    let active = true
    const isImageBg = settings.bgType === 'image' || settings.backgroundId === 'custom'
    if (isImageBg && settings.customImageUrl) {
      const url = settings.customImageUrl
      const cached = bgImageCacheRef.current.get(url)
      if (cached && cached.complete && cached.naturalWidth > 0) {
        customBgImageRef.current = cached
        if (!isPlayingRef.current) drawStaticFrame()
        return
      }
      loadCachedBgImage(url).then((loaded) => {
        if (!active) return
        customBgImageRef.current = loaded
        if (!isPlayingRef.current) drawStaticFrame()
      })
    } else {
      customBgImageRef.current = null
      if (!isPlayingRef.current) drawStaticFrame()
    }
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.bgType, settings.backgroundId, settings.customImageUrl, loadCachedBgImage])

  useEffect(() => {
    cancelWebcamGlide()
    webcamPosRef.current = null
  }, [settings.aspectRatio, cancelWebcamGlide])

  useEffect(() => {
    webcamCornerRef.current = settings.webcamCorner
  }, [settings.webcamCorner])

  // Load video, optional webcam, telemetry & analyze silence via local-media:// protocol
  useEffect(() => {
    let cancelled = false
    let cleanupMediaListeners: (() => void) | null = null

    async function load() {
      resetLastValidFrameCache()
      isHydratingRef.current = true
      setLoading(true)
      setLoadError(null)
      setIsPlaying(false)
      currentTimeMsRef.current = 0
      seekEpochRef.current += 1
      playheadSubscribersRef.current.forEach((cb) => cb(0))
      setCurrentTimeMs(0)
      setDetectedSilences([])
      setClipsMenuOpen(false)
      setAspectPopoverOpen(false)
      cameraRef.current = { scale: 1, focusX: 0.5, focusY: 0.5 }
      webcamPosRef.current = null

      try {
        // Resolve Library project metadata title & available clips list
        try {
          const recs = (await window.electronAPI?.listRecordings?.()) ?? []
          if (!cancelled && Array.isArray(recs)) {
            setAvailableClips(recs)
            const match = recs.find((r) => r.videoPath === videoPath)
            const metaMap = loadProjectMetaMap()
            if (match) {
              setProjectMetaId(match.id)
              setProjectTitle(
                metaMap[match.id]?.title ??
                  match.displayTitle ??
                  match.name.replace(/\.(webm|mp4)$/i, '')
              )
            } else {
              const fallbackName =
                (videoPath.split(/[\\/]/).pop() ?? 'Recording').replace(/\.(webm|mp4)$/i, '')
              setProjectMetaId(null)
              setProjectTitle(metaMap[fallbackName]?.title ?? fallbackName)
            }
          }
        } catch {
          // ignore non-fatal library list failures
        }

        const session = await window.electronAPI.loadSession(videoPath, eventsPath)
        if (cancelled) return

        const safeTelemetry: SessionTelemetry = session?.telemetry ?? { events: [] }
        setTelemetry(safeTelemetry)

        const video = document.createElement('video')
        videoUrlRef.current = session.videoUrl
        video.src = session.videoUrl
        video.preload = 'auto'
        video.playsInline = true
        videoRef.current = video

        const onVideoFrameEvent = () => {
          if (!cancelled && !isPlayingRef.current) {
            drawStaticFrame()
          }
        }
        video.addEventListener('loadeddata', onVideoFrameEvent)
        video.addEventListener('canplay', onVideoFrameEvent)
        video.addEventListener('seeked', onVideoFrameEvent)
        cleanupMediaListeners = () => {
          video.removeEventListener('loadeddata', onVideoFrameEvent)
          video.removeEventListener('canplay', onVideoFrameEvent)
          video.removeEventListener('seeked', onVideoFrameEvent)
        }

        await new Promise<void>((resolve, reject) => {
          const onMeta = () => {
            video.removeEventListener('loadedmetadata', onMeta)
            video.removeEventListener('error', onErr)
            resolve()
          }
          const onErr = () => {
            video.removeEventListener('loadedmetadata', onMeta)
            video.removeEventListener('error', onErr)
            reject(new Error(`Failed to decode recorded video (${videoPath})`))
          }
          video.addEventListener('loadedmetadata', onMeta)
          video.addEventListener('error', onErr)
        })
        if (cancelled) return

        // Setup real-time Web Audio Voice Enhancer + Analyser graph once per video element
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
          const actx = new AudioCtx()
          const src = actx.createMediaElementSource(video)
          const dryGain = actx.createGain()
          const wetGain = actx.createGain()

          const hp = actx.createBiquadFilter()
          hp.type = 'highpass'
          hp.frequency.value = 80

          const presence = actx.createBiquadFilter()
          presence.type = 'highshelf'
          presence.frequency.value = 3200
          presence.gain.value = 3.5

          const comp = actx.createDynamicsCompressor()
          comp.threshold.value = -18
          comp.knee.value = 10
          comp.ratio.value = 3
          comp.attack.value = 0.005
          comp.release.value = 0.05

          const makeup = actx.createGain()
          makeup.gain.value = 1.25

          const analyser = actx.createAnalyser()
          analyser.fftSize = 256

          src.connect(dryGain)
          dryGain.connect(analyser)

          src.connect(hp)
          hp.connect(presence)
          presence.connect(comp)
          comp.connect(makeup)
          makeup.connect(wetGain)
          wetGain.connect(analyser)

          analyser.connect(actx.destination)

          const initEnhanced = settingsRef.current.voiceEnhancerEnabled
          dryGain.gain.value = initEnhanced ? 0 : 1
          wetGain.gain.value = initEnhanced ? 1 : 0

          audioChainRef.current = {
            ctx: actx,
            dryGain,
            wetGain,
            analyser,
            timeData: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
          }
        } catch (dspErr) {
          console.warn('[Editor] Web Audio DSP setup skipped:', dspErr)
          audioChainRef.current = null
        }

        const vw = video.videoWidth || 1920
        const vh = video.videoHeight || 1080
        setVideoDims({ w: vw, h: vh })

        const resolvedMs = await resolveVideoDurationMs(
          video,
          safeTelemetry.durationMs ?? 0
        )
        if (cancelled) return

        // Load optional webcam track via local-media://
        if (session.camUrl) {
          const camVid = document.createElement('video')
          camVid.src = session.camUrl
          camVid.preload = 'auto'
          camVid.muted = true
          camVid.playsInline = true

          const camLoaded = await new Promise<boolean>((resolve) => {
            let settled = false
            const done = (ok: boolean) => {
              if (settled) return
              settled = true
              camVid.removeEventListener('loadedmetadata', onMeta)
              camVid.removeEventListener('error', onErr)
              resolve(ok)
            }
            const onMeta = () => done(true)
            const onErr = () => done(false)
            camVid.addEventListener('loadedmetadata', onMeta)
            camVid.addEventListener('error', onErr)
            setTimeout(() => done(camVid.readyState >= 1), 1500)
          })

          if (camLoaded && camVid.videoWidth > 0 && camVid.videoHeight > 0) {
            camVideoRef.current = camVid
            const prevCleanup = cleanupMediaListeners
            camVid.addEventListener('loadeddata', onVideoFrameEvent)
            camVid.addEventListener('canplay', onVideoFrameEvent)
            camVid.addEventListener('seeked', onVideoFrameEvent)
            cleanupMediaListeners = () => {
              prevCleanup?.()
              camVid.removeEventListener('loadeddata', onVideoFrameEvent)
              camVid.removeEventListener('canplay', onVideoFrameEvent)
              camVid.removeEventListener('seeked', onVideoFrameEvent)
            }
            await resolveVideoDurationMs(camVid, resolvedMs)
            if (!cancelled) setHasWebcam(true)
          } else {
            console.warn('[Editor] Webcam track missing dimensions or failed to decode; disabling webcam overlay.')
            camVid.src = ''
            camVideoRef.current = null
            if (!cancelled) setHasWebcam(false)
          }
        } else {
          camVideoRef.current = null
          setHasWebcam(false)
        }

        if (cancelled) return
        setDurationMs(resolvedMs)

        // Hydrate saved companion rec_*_project.json (falling back to localStorage)
        const parsedClicksForInit = extractClickPoints(safeTelemetry, vw, vh)
        const parsedScrollsForInit = extractScrollNavEvents(safeTelemetry, vw, vh)
        const parsedKeysForInit = extractKeystrokeEvents(safeTelemetry)
        const parsedSamplesForInit = extractCursorSamples(safeTelemetry, vw, vh)
        const fileSaved = await window.electronAPI?.loadProjectFile?.(videoPath).catch(() => null)
        if (cancelled) return
        const savedState = (fileSaved as ReturnType<typeof loadProjectEditorState>) ?? loadProjectEditorState(videoPath)

        const hasExplicitCursorSetting =
          typeof (savedState?.settings as { customCursorEnabled?: unknown } | undefined)
            ?.customCursorEnabled === 'boolean'
        const isNativeCursorHidden = safeTelemetry.nativeCursorHidden === true

        const globalPrefs = loadStudioPreferences()
        const newDesktopBase: EditorSettings = {
          ...applyMotionPresetToSettings(DEFAULT_EDITOR_SETTINGS, globalPrefs.motionPreset),
          autoZoom: true,
          autoZoomOnClicks: globalPrefs.autoAddZooms,
          connectZooms: globalPrefs.connectZooms,
          watermarkText: globalPrefs.defaultHandle,
          mobileHandleTag: globalPrefs.defaultHandle,
          customCursorEnabled: isNativeCursorHidden,
        }
        const newMobileBase: EditorSettings = {
          ...applyMotionPresetToSettings(DEFAULT_MOBILE_EDITOR_SETTINGS, globalPrefs.motionPreset),
          autoZoom: true,
          autoZoomOnClicks: globalPrefs.autoAddZooms,
          connectZooms: globalPrefs.connectZooms,
          watermarkText: globalPrefs.defaultHandle,
          mobileHandleTag: globalPrefs.defaultHandle,
          customCursorEnabled: isNativeCursorHidden,
        }

        const hydratedBaseSettings: EditorSettings = savedState?.settings
          ? {
              ...DEFAULT_EDITOR_SETTINGS,
              ...(savedState.settings as Partial<EditorSettings>),
              ...(hasExplicitCursorSetting
                ? {}
                : { customCursorEnabled: isNativeCursorHidden }),
            }
          : newDesktopBase

        const savedDesktopRaw = (savedState as { desktopSettings?: Partial<EditorSettings> } | null)
          ?.desktopSettings
        const savedMobileRaw = (savedState as { mobileSettings?: Partial<EditorSettings> } | null)
          ?.mobileSettings
        const savedAspectRaw = (savedState as { activeAspectRatio?: AspectRatioMode } | null)
          ?.activeAspectRatio

        const initAspect: AspectRatioMode =
          savedAspectRaw ?? hydratedBaseSettings.aspectRatio ?? '16:9'

        const hydratedDesktop: EditorSettings = savedDesktopRaw
          ? {
              ...DEFAULT_EDITOR_SETTINGS,
              ...savedDesktopRaw,
              ...(hasExplicitCursorSetting
                ? {}
                : { customCursorEnabled: isNativeCursorHidden }),
            }
          : savedState
          ? !isMobileAspectRatio(hydratedBaseSettings.aspectRatio)
            ? hydratedBaseSettings
            : {
                ...DEFAULT_EDITOR_SETTINGS,
                customCursorEnabled: isNativeCursorHidden,
              }
          : newDesktopBase

        const hydratedMobile: EditorSettings = savedMobileRaw
          ? {
              ...DEFAULT_MOBILE_EDITOR_SETTINGS,
              ...savedMobileRaw,
              ...(hasExplicitCursorSetting
                ? {}
                : { customCursorEnabled: isNativeCursorHidden }),
            }
          : savedState
          ? isMobileAspectRatio(hydratedBaseSettings.aspectRatio)
            ? {
                ...DEFAULT_MOBILE_EDITOR_SETTINGS,
                ...hydratedBaseSettings,
              }
            : {
                ...DEFAULT_MOBILE_EDITOR_SETTINGS,
                customCursorEnabled: isNativeCursorHidden,
              }
          : newMobileBase

        const normalizeWebcamHydration = (
          raw: Partial<EditorSettings> | undefined,
          target: EditorSettings
        ): EditorSettings => {
          const next = { ...target }
          if (raw) {
            const validAnchors: WebcamAnchor[] = [
              'top-left',
              'top-right',
              'bottom-left',
              'bottom-right',
              'left',
              'right',
              'bottom',
              'custom',
            ]
            if (raw.webcamAnchor && validAnchors.includes(raw.webcamAnchor)) {
              next.webcamAnchor = raw.webcamAnchor
            } else if (typeof raw.camX === 'number' && typeof raw.camY === 'number') {
              next.webcamAnchor = 'custom'
            } else {
              next.webcamAnchor = raw.webcamCorner ?? next.webcamCorner
            }
          } else {
            next.webcamAnchor = next.webcamCorner
          }
          if (typeof next.camX === 'number' && Number.isFinite(next.camX)) {
            next.camX = Math.max(0, Math.min(1, next.camX))
          }
          if (typeof next.camY === 'number' && Number.isFinite(next.camY)) {
            next.camY = Math.max(0, Math.min(1, next.camY))
          }
          next.camZoom =
            typeof next.camZoom === 'number' && Number.isFinite(next.camZoom)
              ? Math.max(1, Math.min(2.5, next.camZoom))
              : 1.0
          next.camPanX =
            typeof next.camPanX === 'number' && Number.isFinite(next.camPanX)
              ? Math.max(-100, Math.min(100, next.camPanX))
              : 0
          next.camPanY =
            typeof next.camPanY === 'number' && Number.isFinite(next.camPanY)
              ? Math.max(-100, Math.min(100, next.camPanY))
              : 0
          return next
        }

        const normalizedDesktop = normalizeWebcamHydration(
          savedDesktopRaw ?? (savedState && !isMobileAspectRatio(hydratedBaseSettings.aspectRatio) ? savedState.settings as Partial<EditorSettings> : undefined),
          hydratedDesktop
        )
        const normalizedMobile = normalizeWebcamHydration(
          savedMobileRaw ?? (savedState && isMobileAspectRatio(hydratedBaseSettings.aspectRatio) ? savedState.settings as Partial<EditorSettings> : undefined),
          hydratedMobile
        )
        Object.assign(hydratedDesktop, normalizedDesktop)
        Object.assign(hydratedMobile, normalizedMobile)

        const initResolvedDims = resolveCanvasDimensions(
          initAspect,
          { w: video.videoWidth || 1920, h: video.videoHeight || 1080 },
          hydratedBaseSettings.customWidth ?? savedMobileRaw?.customWidth ?? savedDesktopRaw?.customWidth,
          hydratedBaseSettings.customHeight ?? savedMobileRaw?.customHeight ?? savedDesktopRaw?.customHeight
        )
        const hydratedSettingsBase = isMobileAspectRatio(initAspect, initResolvedDims)
          ? { ...hydratedMobile, aspectRatio: initAspect }
          : { ...hydratedDesktop, aspectRatio: initAspect }

        const savedAdvRaw =
          (savedState as { advancedEnabled?: Partial<typeof DEFAULT_ADVANCED_ENABLED> } | null)
            ?.advancedEnabled ??
          (savedState?.settings as { advancedEnabled?: Partial<typeof DEFAULT_ADVANCED_ENABLED> } | undefined)
            ?.advancedEnabled ??
          savedDesktopRaw?.advancedEnabled ??
          savedMobileRaw?.advancedEnabled
        const hydratedAdv = normalizeAdvancedEnabled(savedAdvRaw)
        const normalizeDeviceFrame = (df: unknown) =>
          df === 'iphone-pro' || df === 'iphone' ? 'monitor' : df
        hydratedDesktop.advancedEnabled = hydratedAdv
        hydratedMobile.advancedEnabled = hydratedAdv
        hydratedDesktop.deviceFrame = normalizeDeviceFrame(hydratedDesktop.deviceFrame) as EditorSettings['deviceFrame']
        hydratedMobile.deviceFrame = normalizeDeviceFrame(hydratedMobile.deviceFrame) as EditorSettings['deviceFrame']
        const hydratedSettings = {
          ...hydratedSettingsBase,
          advancedEnabled: hydratedAdv,
          deviceFrame: normalizeDeviceFrame(hydratedSettingsBase.deviceFrame) as EditorSettings['deviceFrame'],
        }

        const savedZoomSchema =
          (savedState as { zoomSchemaVersion?: number } | null)?.zoomSchemaVersion ?? 0
        let upgradedSettings =
          savedZoomSchema < 3 && hydratedSettings.clickZoomDurationMs === 1050
            ? { ...hydratedSettings, clickZoomDurationMs: 1850 }
            : hydratedSettings
        if (savedZoomSchema < 4) {
          upgradedSettings = { ...upgradedSettings, connectZooms: false }
          hydratedDesktop.connectZooms = false
          hydratedMobile.connectZooms = false
        }

        const defaultSegs = generateAutoZoomBlocks(parsedClicksForInit, [], resolvedMs, {
          zoomOnClicks: upgradedSettings.autoZoom && upgradedSettings.autoZoomOnClicks,
          clickStrength: upgradedSettings.zoomStrength,
          clickZoomDurationMs: upgradedSettings.clickZoomDurationMs,
        })
        const savedZooms = Array.isArray(savedState?.zoomSegments)
          ? (savedState.zoomSegments as ZoomSegment[])
          : null
        const hasManualZooms = Boolean(
          savedZooms?.some((z) => z.isManual || (typeof z.id === 'string' && z.id.startsWith('zoom-manual-')))
        )
        const isStrictClickSchema = savedZoomSchema >= 3
        const hydratedSegments: ZoomSegment[] = sanitizeZoomBlocks(
          savedZooms && (hasManualZooms || isStrictClickSchema) ? savedZooms : defaultSegs,
          resolvedMs
        )

        if (savedZoomSchema < 3 && hydratedDesktop.clickZoomDurationMs === 1050) {
          hydratedDesktop.clickZoomDurationMs = 1850
        }
        if (savedZoomSchema < 3 && hydratedMobile.clickZoomDurationMs === 1050) {
          hydratedMobile.clickZoomDurationMs = 1850
        }
        const hydratedBlurs: BlurRegion[] = Array.isArray(savedState?.blurRegions)
          ? (savedState.blurRegions as BlurRegion[])
          : []
        const savedSpotlightsRaw = (savedState as { spotlightRegions?: unknown } | null)
          ?.spotlightRegions
        const hydratedSpotlights: SpotlightRegion[] = Array.isArray(savedSpotlightsRaw)
          ? (savedSpotlightsRaw as SpotlightRegion[])
          : []
        const hydratedCallouts: CanvasCallout[] = Array.isArray(savedState?.callouts)
          ? (savedState.callouts as CanvasCallout[])
          : []
        const savedLiveRaw = (savedState as { liveAnnotations?: unknown } | null)?.liveAnnotations
        const hydratedLiveAnnotations: LiveAnnotation[] = Array.isArray(savedLiveRaw)
          ? (savedLiveRaw as LiveAnnotation[])
          : Array.isArray(safeTelemetry.liveAnnotations)
          ? safeTelemetry.liveAnnotations
          : []
        const savedFullCamRaw = (savedState as { fullCamSegments?: unknown } | null)?.fullCamSegments
        const rawFullCamList = Array.isArray(savedFullCamRaw)
          ? savedFullCamRaw
          : Array.isArray(safeTelemetry.fullCamSegments)
          ? safeTelemetry.fullCamSegments
          : []
        const hydratedFullCamSegments: FullCamSegment[] = rawFullCamList
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item, idx) => {
            const startRaw =
              typeof item.startTime === 'number'
                ? item.startTime
                : typeof item.startMs === 'number'
                ? item.startMs
                : 0
            const endRaw =
              typeof item.endTime === 'number'
                ? item.endTime
                : typeof item.endMs === 'number'
                ? item.endMs
                : startRaw + 2000
            const startTime = Math.max(0, Math.min(resolvedMs, startRaw))
            const endTime = Math.max(startTime, Math.min(resolvedMs, endRaw))
            return {
              id: typeof item.id === 'string' && item.id ? item.id : `fullcam-${idx}`,
              startTime,
              endTime,
            }
          })
          .filter((seg) => seg.endTime > seg.startTime + 50)
        const savedCaptionsRaw = (savedState as { captions?: unknown } | null)?.captions
        const hydratedCaptions: CaptionSegment[] = Array.isArray(savedCaptionsRaw)
          ? (savedCaptionsRaw as CaptionSegment[])
          : []
        const hydratedSplits: number[] = Array.isArray(savedState?.splitPointsMs)
          ? savedState.splitPointsMs
          : []
        const hydratedCuts: CutRange[] = Array.isArray(savedState?.manualCuts)
          ? (savedState.manualCuts as CutRange[])
          : []
        const hydratedSpeeds: SpeedRange[] = Array.isArray(savedState?.speedRanges)
          ? (savedState.speedRanges as SpeedRange[])
          : []
        const savedFreezesRaw = (savedState as { freezeFrames?: unknown } | null)?.freezeFrames
        const hydratedFreezes: FreezeFrameItem[] = Array.isArray(savedFreezesRaw)
          ? (savedFreezesRaw as FreezeFrameItem[])
          : []
        const savedMusicRaw = (savedState as { musicConfig?: unknown } | null)?.musicConfig
        const hydratedMusic: BackgroundMusicConfig | null =
          savedMusicRaw && typeof savedMusicRaw === 'object'
            ? (savedMusicRaw as BackgroundMusicConfig)
            : null
        const hydratedSilence = Boolean(savedState?.silenceRemoved)
        const savedTitle =
          typeof (fileSaved as { projectTitle?: unknown } | null)?.projectTitle === 'string' &&
          ((fileSaved as { projectTitle?: string }).projectTitle?.trim()?.length ?? 0) > 0
            ? (fileSaved as { projectTitle: string }).projectTitle.trim()
            : undefined

        const effectiveTitle = savedTitle ?? defaultTitle
        if (savedTitle) setProjectTitle(savedTitle)

        setActiveAspectRatio(initAspect)
        setDesktopSettings(hydratedDesktop)
        setMobileSettings(hydratedMobile)
        setSegments(hydratedSegments)
        setBlurRegions(hydratedBlurs)
        setSpotlightRegions(hydratedSpotlights)
        setCallouts(hydratedCallouts)
        setLiveAnnotations(hydratedLiveAnnotations)
        console.log('[FullCam] EditorView hydrated segments:', hydratedFullCamSegments)
        setFullCamSegments(hydratedFullCamSegments)
        setCaptions(hydratedCaptions)
        setSelectedCaptionId(null)
        setSelectedOverlay(null)
        setSplitPointsMs(hydratedSplits)
        setManualCuts(hydratedCuts)
        setSpeedRanges(hydratedSpeeds)
        setFreezeFrames(hydratedFreezes)
        setMusicConfig(hydratedMusic)
        setSilenceRemoved(hydratedSilence)
        if (hydratedMusic) {
          const ctx = new AudioContext({ sampleRate: 48000 })
          loadMusicBufferFromConfig(ctx, hydratedMusic)
            .then((buf) => {
              if (!cancelled && buf) musicBufferRef.current = buf
            })
            .catch(() => {})
            .finally(() => {
              ctx.close().catch(() => {})
            })
        } else {
          musicBufferRef.current = null
        }

        const initialSnap: EditorSnapshot = {
          projectTitle: savedTitle ?? effectiveTitle,
          activeAspectRatio: initAspect,
          desktopSettings: hydratedDesktop,
          mobileSettings: hydratedMobile,
          segments: hydratedSegments,
          blurRegions: hydratedBlurs,
          spotlightRegions: hydratedSpotlights,
          callouts: hydratedCallouts,
          liveAnnotations: hydratedLiveAnnotations,
          fullCamSegments: hydratedFullCamSegments,
          captions: hydratedCaptions,
          splitPointsMs: hydratedSplits,
          manualCuts: hydratedCuts,
          speedRanges: hydratedSpeeds,
          freezeFrames: hydratedFreezes,
          musicConfig: hydratedMusic,
          silenceRemoved: hydratedSilence,
        }
        historyPastRef.current = []
        historyFutureRef.current = []
        lastSnapshotObjRef.current = initialSnap
        lastSnapshotJsonRef.current = JSON.stringify(initialSnap)
        skipNextSnapshotRef.current = true
        isHydratingRef.current = false
        setHistoryTick((t) => t + 1)

        setLoading(false)

        // Analyze waveform RMS safely in main-process FFmpeg (avoids Chromium decodeAudioData crash)
        try {
          const analysis = await window.electronAPI.analyzeWaveform(videoPath)
          if (!cancelled && Array.isArray(analysis?.rmsWindows) && analysis.rmsWindows.length > 0) {
            setRmsWindows(analysis.rmsWindows)
            const parsedClicks = extractClickPoints(safeTelemetry, vw, vh)
            setDetectedSilences(
              detectSilenceCutsFromRms(
                analysis.rmsWindows,
                analysis.windowMs || 50,
                resolvedMs,
                parsedClicks
              )
            )
          } else if (!cancelled) {
            setRmsWindows([])
          }
        } catch (audioErr) {
          console.warn('[Editor] Background waveform analysis skipped:', audioErr)
          if (!cancelled) setRmsWindows([])
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err))
          setLoading(false)
        }
      }
    }

    load()

    return () => {
      cancelled = true
      cancelWebcamGlide()
      blurAutoDetectAbortRef.current?.controller.abort()
      blurAutoDetectAbortRef.current = null
      setAutoDetectingBlurId(null)
      if (autoDetectNoticeTimerRef.current !== null) {
        window.clearTimeout(autoDetectNoticeTimerRef.current)
        autoDetectNoticeTimerRef.current = null
      }
      if (exportCancelToastTimerRef.current !== null) {
        window.clearTimeout(exportCancelToastTimerRef.current)
        exportCancelToastTimerRef.current = null
      }
      exportAbortRef.current?.abort()
      videoUrlRef.current = ''
      cleanupMediaListeners?.()
      resetLastValidFrameCache()
      if (musicPlayNodeRef.current) {
        try {
          musicPlayNodeRef.current.source.stop()
          musicPlayNodeRef.current.ctx.close().catch(() => {})
        } catch {
          // ignore
        }
        musicPlayNodeRef.current = null
      }
      if (audioChainRef.current) {
        audioChainRef.current.ctx.close().catch(() => {})
        audioChainRef.current = null
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause()
          videoRef.current.removeAttribute('src')
          videoRef.current.load()
        } catch {
          // ignore
        }
        videoRef.current = null
      }
      if (camVideoRef.current) {
        try {
          camVideoRef.current.pause()
          camVideoRef.current.removeAttribute('src')
          camVideoRef.current.load()
        } catch {
          // ignore
        }
        camVideoRef.current = null
      }
    }
  }, [videoPath, eventsPath])

  useEffect(() => {
    if (!loading && !isPlaying) {
      drawStaticFrame()
    }
  }, [
    loading,
    isPlaying,
    effectiveSettings,
    segments,
    blurRegions,
    draftBlurRect,
    blurToolActive,
    spotlightRegions,
    draftSpotlightRect,
    spotlightToolActive,
    freezeFrames,
    effectiveMusicConfig,
    callouts,
    draftCallout,
    calloutToolKind,
    liveAnnotations,
    fullCamSegments,
    selectedOverlay,
    captions,
    effectiveShowMobileSafeZone,
    speedRanges,
    drawStaticFrame,
  ])

  // Live Background Music AudioBufferSourceNode synced with Play/Pause/Ducking
  useEffect(() => {
    const stopMusic = () => {
      if (musicPlayNodeRef.current) {
        try {
          musicPlayNodeRef.current.source.stop()
          musicPlayNodeRef.current.ctx.close().catch(() => {})
        } catch {
          // ignore
        }
        musicPlayNodeRef.current = null
      }
    }

    if (loading || !isPlaying || !effectiveMusicConfig || !musicBufferRef.current) {
      stopMusic()
      return
    }

    const buf = musicBufferRef.current
    const startOffset = effectiveMusicConfig.startOffsetMs || 0
    const endOffset = effectiveMusicConfig.endOffsetMs ?? totalTimelineDurationMsRef.current
    const vNow = currentTimeMsRef.current
    if (vNow > endOffset) {
      stopMusic()
      return
    }

    try {
      const ctx = new AudioContext({ sampleRate: buf.sampleRate || 48000 })
      const source = ctx.createBufferSource()
      source.buffer = buf
      source.loop = effectiveMusicConfig.loop !== false
      const gain = ctx.createGain()

      const initOutMs = Math.max(0, vNow)
      const initGain = evaluateMusicGainAtOutputTime(
        initOutMs,
        effectiveMusicConfig,
        editedTimelineRef.current.editedDurationMs,
        duckCurveRef.current
      )
      gain.gain.setValueAtTime(initGain, ctx.currentTime)
      source.connect(gain)
      gain.connect(ctx.destination)

      const trackPosSec = Math.max(0, (vNow - startOffset) / 1000) % Math.max(0.1, buf.duration)
      const delaySec = Math.max(0, (startOffset - vNow) / 1000)
      source.start(ctx.currentTime + delaySec, delaySec > 0 ? 0 : trackPosSec)
      musicPlayNodeRef.current = { ctx, source, gain }
    } catch {
      stopMusic()
    }

    return stopMusic
  }, [
    loading,
    isPlaying,
    effectiveMusicConfig?.id,
    effectiveMusicConfig?.loop,
    effectiveMusicConfig?.startOffsetMs,
    effectiveMusicConfig?.endOffsetMs,
    effectiveSettings.advancedEnabled?.audio,
  ])

  // Smooth 60fps Canvas playback loop with Freeze Frame virtual clock, Silence Cut skipping & Click SFX
  useEffect(() => {
    if (loading || !isPlaying) return

    let rafId = 0
    let lastPerf = performance.now()
    let playTimelineMs = Math.max(0, currentTimeMsRef.current)
    let localSeekEpoch = seekEpochRef.current
    let wasFrozen = false
    const startSrc = mapTimelineToSourceTime(playTimelineMs, freezeFramesRef.current).srcMs
    // Use -1 at timeline start so clicks & zooms right at t=0.0s trigger their SFX on the first tick
    prevPlayTimeMsRef.current = playTimelineMs === 0 ? -1 : startSrc

    const tick = (now: number) => {
      const dt = Math.max(0.001, Math.min(0.1, (now - lastPerf) / 1000 || 0.016))
      lastPerf = now

      // If user clicked/dragged playhead or pressed arrow keys during playback, adopt new seek target immediately
      if (seekEpochRef.current !== localSeekEpoch) {
        localSeekEpoch = seekEpochRef.current
        playTimelineMs = Math.max(0, currentTimeMsRef.current)
        const jumpedMap = mapTimelineToSourceTime(playTimelineMs, freezeFramesRef.current)
        prevPlayTimeMsRef.current = jumpedMap.srcMs
        wasFrozen = jumpedMap.isFreeze
      }

      const video = videoRef.current
      const camVid = camVideoRef.current
      const canvas = canvasRef.current
      if (!video || !canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const preMap = mapTimelineToSourceTime(playTimelineMs, freezeFramesRef.current)
      const activeSpeed = preMap.isFreeze ? 1 : getSpeedAtSourceTime(preMap.srcMs, speedRangesRef.current)
      playTimelineMs += dt * 1000 * activeSpeed

      let mapped = mapTimelineToSourceTime(playTimelineMs, freezeFramesRef.current)
      let tMs = mapped.srcMs

      // Skip dead-air / cut segments seamlessly when not inside a freeze hold
      if (!mapped.isFreeze) {
        const activeCut = findCutAtSourceTime(tMs, cutsRef.current)
        if (activeCut) {
          const nextSrcMs = Math.min(durationMsRef.current, activeCut.endMs)
          playTimelineMs = mapSourceToTimelineTime(nextSrcMs, freezeFramesRef.current)
          mapped = mapTimelineToSourceTime(playTimelineMs, freezeFramesRef.current)
          tMs = mapped.srcMs
          const jumpSec = tMs / 1000
          video.currentTime = jumpSec
          if (camVid) {
            const camDur = Number.isFinite(camVid.duration) ? camVid.duration : jumpSec
            camVid.currentTime = Math.min(jumpSec, camDur)
          }
          prevPlayTimeMsRef.current = tMs
        }
      }

      // Freeze Frame hold vs live `<video>` playback & audio sync
      if (mapped.isFreeze) {
        if (!video.paused) {
          video.pause()
          camVid?.pause()
        }
        const targetSec = mapped.srcMs / 1000
        if (Math.abs((video.currentTime || 0) - targetSec) > 0.04) {
          video.currentTime = targetSec
          if (camVid) {
            const camDur = Number.isFinite(camVid.duration) ? camVid.duration : targetSec
            camVid.currentTime = Math.min(targetSec, camDur)
          }
        }
        wasFrozen = true
      } else {
        const speed = getSpeedAtSourceTime(tMs, speedRangesRef.current)
        if (video.playbackRate !== speed) video.playbackRate = speed
        if (camVid && camVid.playbackRate !== speed) camVid.playbackRate = speed

        if (wasFrozen || video.paused) {
          const sec = tMs / 1000
          if (Math.abs((video.currentTime || 0) - sec) > 0.12) {
            video.currentTime = sec
            if (camVid) {
              const camDur = Number.isFinite(camVid.duration) ? camVid.duration : sec
              camVid.currentTime = Math.min(sec, camDur)
            }
          }
          video.play().catch(() => {})
          if (camVid && settingsRef.current.webcamEnabled) camVid.play().catch(() => {})
          wasFrozen = false
        } else {
          // Gentle sync correction against browser media clock drift
          const rawMs = (Number.isFinite(video.currentTime) ? video.currentTime : 0) * 1000
          const drift = rawMs - tMs
          if (Math.abs(drift) > 220) {
            video.currentTime = tMs / 1000
          }
        }
      }

      const speed = mapped.isFreeze ? 1 : getSpeedAtSourceTime(tMs, speedRangesRef.current)

      // Update live Background Music GainNode with real-time smooth auto-ducking & fade envelope
      const mCfg = effectiveMusicConfigRef.current
      const mPlayer = musicPlayNodeRef.current
      if (mCfg && mPlayer) {
        const g = evaluateMusicGainAtOutputTime(
          playTimelineMs,
          mCfg,
          totalTimelineDurationMsRef.current,
          duckCurveRef.current
        )
        mPlayer.gain.gain.setTargetAtTime(g, mPlayer.ctx.currentTime, 0.03)
      }

      // Trigger guarded 48kHz Studio Click SFX & optional Zoom/Scroll Swooshes when not frozen
      const s = effectiveSettingsRef.current
      const deltaPlayMs = tMs - prevPlayTimeMsRef.current
      if (!mapped.isFreeze && deltaPlayMs >= 0 && deltaPlayMs < 180) {
        if (s.clickSoundEnabled && s.clickSoundVolume > 0) {
          for (const c of clicksRef.current) {
            if (c.ts > prevPlayTimeMsRef.current && c.ts <= tMs) {
              if (performance.now() - lastFiredClickPlayRef.current >= 45) {
                lastFiredClickPlayRef.current = performance.now()
                playClickSoundPreview(s.clickSoundId, s.clickSoundVolume)
              }
              break
            }
          }
        }
        if (s.swooshSoundEnabled && s.clickSoundVolume > 0) {
          let triggerSwoosh = false
          for (const seg of segmentsRef.current) {
            if (seg.inStartMs > prevPlayTimeMsRef.current && seg.inStartMs <= tMs) {
              triggerSwoosh = true
              break
            }
          }
          if (!triggerSwoosh) {
            for (const ev of scrollNavRef.current) {
              if (ev.ts > prevPlayTimeMsRef.current && ev.ts <= tMs) {
                triggerSwoosh = true
                break
              }
            }
          }
          if (triggerSwoosh && performance.now() - lastFiredSwooshPlayRef.current >= 650) {
            lastFiredSwooshPlayRef.current = performance.now()
            playSwooshSound(s.clickSoundVolume)
          }
        }
      }
      prevPlayTimeMsRef.current = tMs

      // Update ref & notify timeline playhead directly at 60fps without re-rendering React tree
      currentTimeMsRef.current = playTimelineMs
      playheadSubscribersRef.current.forEach((cb) => cb(playTimelineMs))

      const targetCam = evaluateCameraAtTime(
        tMs,
        segmentsRef.current,
        s.zoomStrength,
        s.autoZoom,
        s.aspectRatio,
        cursorSamplesRef.current,
        s.connectZooms,
        s.motionEaseStyle
      )
      const prevCam = cameraRef.current
      const steppedCam = stepSpringCamera(prevCam, targetCam, dt, s.zoomSmoothness)
      const driftMul =
        mapped.isFreeze && mapped.activeFreeze?.slowZoomDrift
          ? 1 + 0.06 * (mapped.freezeProgress * mapped.freezeProgress * (3 - 2 * mapped.freezeProgress))
          : 1
      const nextCam =
        driftMul > 1 ? { ...steppedCam, scale: steppedCam.scale * driftMul } : steppedCam
      cameraRef.current = nextCam

      if (zoomBadgeRef.current) {
        const nextText = `${nextCam.scale.toFixed(2)}x`
        if (zoomBadgeRef.current.textContent !== nextText) {
          zoomBadgeRef.current.textContent = nextText
        }
        const zoomed = nextCam.scale > 1.03
        zoomBadgeRef.current.dataset.zoomed = zoomed ? 'true' : 'false'
      }

      // Smooth Dynamic 3D Tilt from camera pan & zoom velocity
      if (s.dynamicTiltEnabled) {
        const vx = (nextCam.focusX - prevCam.focusX) / dt
        const vy = (nextCam.focusY - prevCam.focusY) / dt
        const vs = (nextCam.scale - prevCam.scale) / dt
        const targetYaw = Math.max(-0.22, Math.min(0.22, -vx * 0.25))
        const targetPitch = Math.max(-0.22, Math.min(0.22, vy * 0.22 + vs * 0.05))
        const damp = 1 - Math.exp(-9 * dt)
        tiltRef.current = {
          yaw: tiltRef.current.yaw + (targetYaw - tiltRef.current.yaw) * damp,
          pitch: tiltRef.current.pitch + (targetPitch - tiltRef.current.pitch) * damp,
        }
      } else {
        tiltRef.current = { pitch: 0, yaw: 0 }
      }

      const { corner, targetPx } = computeWebcamTarget(tMs, nextCam, s, webcamCornerRef.current)
      webcamCornerRef.current = corner
      if (!webcamPosRef.current) {
        webcamPosRef.current = targetPx
      } else {
        webcamPosRef.current = stepWebcamPosition(webcamPosRef.current, targetPx, dt)
      }
      const playCamNorm = {
        x: webcamPosRef.current.x / Math.max(1, canvasDimsRef.current.width),
        y: webcamPosRef.current.y / Math.max(1, canvasDimsRef.current.height),
      }

      let liveEnergy = mapped.isFreeze ? 0 : getAudioEnergyAtTime(rmsWindowsRef.current, tMs)
      if (!mapped.isFreeze && audioChainRef.current) {
        try {
          const { analyser, timeData } = audioChainRef.current
          analyser.getByteTimeDomainData(timeData)
          let sumSq = 0
          for (let k = 0; k < timeData.length; k++) {
            const norm = (timeData[k] - 128) / 128
            sumSq += norm * norm
          }
          const rms = Math.sqrt(sumSq / Math.max(1, timeData.length))
          const scaledLive = Math.min(1, rms * 5.0)
          if (scaledLive > 0.01) {
            liveEnergy = Math.max(liveEnergy * 0.5, scaledLive)
          }
        } catch {
          // keep RMS windows fallback
        }
      }

      renderEditorFrame({
        ctx,
        video,
        camVideo: camVid,
        camera: nextCam,
        settings: s,
        customBgImage: customBgImageRef.current,
        timeMs: tMs,
        overlayTimeMs: playTimelineMs,
        clicks: clicksRef.current,
        cursorSamples: cursorSamplesRef.current,
        keystrokes: keystrokesRef.current,
        blurRegions: blurRegionsRef.current,
        draftBlurRect: draftBlurRef.current,
        showBlurGuides: blurToolRef.current,
        spotlightRegions: spotlightRegionsRef.current,
        draftSpotlightRect: draftSpotlightRef.current,
        callouts: calloutsRef.current,
        draftCallout: draftCalloutRef.current,
        liveAnnotations: liveAnnotationsRef.current,
        selectedOverlay: selectedOverlayRef.current,
        captions: captionsRef.current,
        showMobileSafeZone: effectiveShowMobileSafeZoneRef.current,
        playbackSpeed: speed,
        tilt: tiltRef.current,
        webcamCenterPx: webcamPosRef.current,
        webcamCenterNorm: playCamNorm,
        fullCamSegments: fullCamSegmentsRef.current,
        outputDims: canvasDimsRef.current,
        audioEnergy: liveEnergy,
        durationMs: totalTimelineDurationMsRef.current,
      })

      if (playTimelineMs >= totalTimelineDurationMsRef.current - 10) {
        video.pause()
        video.playbackRate = 1
        if (camVid) {
          camVid.playbackRate = 1
          camVid.pause()
        }
        currentTimeMsRef.current = playTimelineMs
        playheadSubscribersRef.current.forEach((cb) => cb(playTimelineMs))
        setCurrentTimeMs(playTimelineMs)
        setActiveZoomDisplay(cameraRef.current.scale)
        setIsPlaying(false)
        return
      }
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [loading, isPlaying, computeWebcamTarget])

  const handleTogglePlay = useCallback(async () => {
    const video = videoRef.current
    const camVid = camVideoRef.current
    if (!video || loading || exportState.status === 'rendering' || exportState.status === 'finalizing') {
      return
    }

    if (isPlaying) {
      video.pause()
      video.playbackRate = 1
      if (camVid) {
        camVid.pause()
        camVid.playbackRate = 1
      }
      setCurrentTimeMs(currentTimeMsRef.current)
      playheadSubscribersRef.current.forEach((cb) => cb(currentTimeMsRef.current))
      setActiveZoomDisplay(cameraRef.current.scale)
      setIsPlaying(false)
      requestAnimationFrame(() => drawStaticFrame())
    } else {
      cancelWebcamGlide()
      const curMs = currentTimeMsRef.current
      if (curMs >= totalTimelineDurationMsRef.current - 50) {
        video.currentTime = 0
        if (camVid) camVid.currentTime = 0
        setCurrentTimeMs(0)
        currentTimeMsRef.current = 0
        playheadSubscribersRef.current.forEach((cb) => cb(0))
        cameraRef.current = evaluateCameraAtTime(
          0,
          segmentsRef.current,
          effectiveSettingsRef.current.zoomStrength,
          effectiveSettingsRef.current.autoZoom,
          effectiveSettingsRef.current.aspectRatio,
          cursorSamplesRef.current,
          effectiveSettingsRef.current.connectZooms,
          effectiveSettingsRef.current.motionEaseStyle
        )
      } else {
        const mapped = mapTimelineToSourceTime(curMs, freezeFramesRef.current)
        video.currentTime = mapped.srcMs / 1000
        if (camVid) {
          const camDur = Number.isFinite(camVid.duration) ? camVid.duration : mapped.srcMs / 1000
          camVid.currentTime = Math.min(mapped.srcMs / 1000, camDur)
        }
      }

      try {
        if (audioChainRef.current?.ctx.state === 'suspended') {
          await audioChainRef.current.ctx.resume().catch(() => {})
        }
        const initMap = mapTimelineToSourceTime(currentTimeMsRef.current, freezeFramesRef.current)
        if (!initMap.isFreeze) {
          await video.play()
          if (camVid && effectiveSettingsRef.current.webcamEnabled) {
            camVid.play().catch(() => {})
          }
        }
        setIsPlaying(true)
      } catch (err) {
        console.error('Playback failed:', err)
      }
    }
  }, [isPlaying, loading, exportState.status])

  const handleSeek = useCallback(
    (timeMs: number) => {
      const video = videoRef.current
      const camVid = camVideoRef.current
      if (!video) return
      const clampedMs = Math.max(0, Math.min(totalTimelineDurationMsRef.current, timeMs))
      const mapped = mapTimelineToSourceTime(clampedMs, freezeFramesRef.current)
      const sec = mapped.srcMs / 1000
      video.currentTime = sec
      if (camVid) {
        const camDur = Number.isFinite(camVid.duration) ? camVid.duration : sec
        camVid.currentTime = Math.min(sec, camDur)
      }
      currentTimeMsRef.current = clampedMs
      seekEpochRef.current += 1
      playheadSubscribersRef.current.forEach((cb) => cb(clampedMs))
      if (!isPlayingRef.current) {
        setCurrentTimeMs(clampedMs)
      }

      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked)
        drawStaticFrame()
      }
      video.addEventListener('seeked', onSeeked)
      drawStaticFrame()
    },
    [drawStaticFrame]
  )

  // Convert canvas pointer event into normalized [0..1] source video coordinates (Zoom-Aware!)
  const pointerToSourceNorm = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null

    const camVid = camVideoRef.current
    const hasActiveWebcam = Boolean(
      effectiveSettingsRef.current.webcamEnabled &&
        camVid &&
        camVid.readyState >= 2 &&
        camVid.videoWidth > 0 &&
        camVid.videoHeight > 0
    )
    const layout = computeFrameLayout(
      effectiveSettingsRef.current,
      video.videoWidth || 1920,
      video.videoHeight || 1080,
      cameraRef.current,
      canvasDimsRef.current,
      {
        hasActiveWebcam,
        hasCaptions: captionsRef.current.length > 0,
      }
    )

    const canvasX = ((clientX - rect.left) / rect.width) * layout.canvasW
    const canvasY = ((clientY - rect.top) / rect.height) * layout.canvasH

    const relFrameX = Math.max(0, Math.min(1, (canvasX - layout.frameX) / Math.max(1, layout.frameW)))
    const relFrameY = Math.max(0, Math.min(1, (canvasY - layout.frameY) / Math.max(1, layout.frameH)))

    const srcX = layout.sx + relFrameX * layout.sw
    const srcY = layout.sy + relFrameY * layout.sh

    return {
      normX: Math.max(0, Math.min(1, srcX / layout.vw)),
      normY: Math.max(0, Math.min(1, srcY / layout.vh)),
      canvasX,
      canvasY,
      layout,
    }
  }, [])

  const getHitWebcamBubble = useCallback(
    (pt: NonNullable<ReturnType<typeof pointerToSourceNorm>>) => {
      const camVid = camVideoRef.current
      const s = effectiveSettingsRef.current
      if (
        !s.webcamEnabled ||
        !camVid ||
        camVid.readyState < 2 ||
        camVid.videoWidth <= 0 ||
        camVid.videoHeight <= 0
      ) {
        return null
      }
      const centerPx = webcamPosRef.current ?? {
        x: canvasDimsRef.current.width * 0.5,
        y: canvasDimsRef.current.height * 0.5,
      }
      const centerNorm = webcamPosRef.current
        ? {
            x: webcamPosRef.current.x / Math.max(1, canvasDimsRef.current.width),
            y: webcamPosRef.current.y / Math.max(1, canvasDimsRef.current.height),
          }
        : undefined
      const box = getFloatingWebcamBubbleBox(pt.layout, s, centerPx, centerNorm)
      if (!box) return null
      if (computeFullCamBlend(currentTimeMsRef.current, fullCamSegmentsRef.current) > 0.05) {
        return null
      }
      const baseDims = ASPECT_RATIO_DIMENSIONS[s.aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['16:9']
      const refWidth =
        s.aspectRatio === 'auto' || s.aspectRatio === 'custom'
          ? pt.layout.canvasH > pt.layout.canvasW
            ? 1080
            : 1920
          : baseDims.width
      const uiScale = Math.max(0.55, pt.layout.canvasW / Math.max(1, refWidth))
      const pad = 4 * uiScale
      const isCircle = box.isMobileBubble || s.webcamShape === 'circle'
      const hit = isCircle
        ? Math.hypot(pt.canvasX - box.cx, pt.canvasY - box.cy) <= box.size / 2 + pad
        : pt.canvasX >= box.wx - pad &&
          pt.canvasX <= box.wx + box.size + pad &&
          pt.canvasY >= box.wy - pad &&
          pt.canvasY <= box.wy + box.size + pad
      return hit ? { box, uiScale } : null
    },
    []
  )

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = pointerToSourceNorm(e.clientX, e.clientY)
    if (!pt) return

    if (blurToolActive || spotlightToolActive || calloutToolKind) {
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      if (blurToolActive) {
        blurDragStartRef.current = { normX: pt.normX, normY: pt.normY }
        setDraftBlurRect({ normX: pt.normX, normY: pt.normY, normW: 0, normH: 0 })
      } else if (spotlightToolActive) {
        spotlightDragStartRef.current = { normX: pt.normX, normY: pt.normY }
        setDraftSpotlightRect({ normX: pt.normX, normY: pt.normY, normW: 0, normH: 0 })
      } else if (calloutToolKind) {
        calloutDragStartRef.current = { normX: pt.normX, normY: pt.normY }
        setDraftCallout({
          kind: calloutToolKind,
          normX: pt.normX,
          normY: pt.normY,
          tailNormX: calloutToolKind === 'arrow' ? pt.normX : undefined,
          tailNormY: calloutToolKind === 'arrow' ? pt.normY : undefined,
          text: calloutText,
          color: calloutColor,
        })
      }
      return
    }

    // Direct On-Canvas Camera Bubble Hit-Testing (drag-to-position anywhere)
    const camHit = getHitWebcamBubble(pt)
    if (camHit) {
      cancelWebcamGlide()
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      canvasClickBlockedRef.current = true
      webcamDragRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCanvasX: pt.canvasX,
        startCanvasY: pt.canvasY,
        origCenterCanvasX: camHit.box.cx,
        origCenterCanvasY: camHit.box.cy,
        bubbleSize: camHit.box.size,
        canvasW: pt.layout.canvasW,
        canvasH: pt.layout.canvasH,
        uiScale: camHit.uiScale,
        moved: false,
      }
      setIsDraggingWebcam(true)
      return
    }

    // Direct On-Canvas Overlay Hit-Testing (click-to-select, drag-to-move, swipe-to-resize)
    const uiScale = pt.layout.canvasW / Math.max(1, canvasDimsRef.current.width)
    const hit = hitTestOverlaysInCanvas(
      pt.canvasX,
      pt.canvasY,
      currentTimeMsRef.current,
      totalTimelineDurationMsRef.current,
      pt.layout,
      blurRegionsRef.current,
      calloutsRef.current,
      liveAnnotationsRef.current,
      selectedOverlayRef.current,
      uiScale,
      spotlightRegionsRef.current
    )

    if (hit) {
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      canvasClickBlockedRef.current = true
      setSelectedOverlay(hit.ref)
      setInlineBadgeEdit(null)

      const origBlur =
        hit.ref.kind === 'blur'
          ? blurRegionsRef.current.find((b) => b.id === hit.ref.id)
          : undefined
      const origSpotlight =
        hit.ref.kind === 'spotlight'
          ? spotlightRegionsRef.current.find((s) => s.id === hit.ref.id)
          : undefined
      const origCallout =
        hit.ref.kind === 'callout'
          ? calloutsRef.current.find((c) => c.id === hit.ref.id)
          : undefined
      const origLive =
        hit.ref.kind === 'live'
          ? liveAnnotationsRef.current.find((a) => a.id === hit.ref.id)
          : undefined

      const targetItem = origBlur ?? origSpotlight ?? origCallout ?? origLive
      if (!targetItem || hit.ref.kind === 'fullcam') return
      const box = getOverlayCanvasBox(hit.ref.kind, targetItem, pt.layout, uiScale)
      overlayDragRef.current = {
        ref: hit.ref,
        mode: hit.mode,
        startNormX: pt.normX,
        startNormY: pt.normY,
        startCanvasX: pt.canvasX,
        startCanvasY: pt.canvasY,
        centerCanvasX: box.cx,
        centerCanvasY: box.cy,
        origStartCanvasDist: Math.max(
          16,
          Math.hypot(pt.canvasX - box.cx, pt.canvasY - box.cy)
        ),
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
        origBlur: origBlur ? { ...origBlur } : undefined,
        origSpotlight: origSpotlight ? { ...origSpotlight } : undefined,
        origCallout: origCallout ? { ...origCallout } : undefined,
        origLive: origLive
          ? { ...origLive, points: origLive.points ? origLive.points.map((p) => ({ ...p })) : undefined }
          : undefined,
      }
    } else if (selectedOverlayRef.current) {
      // Clicking empty canvas clears selection without abruptly starting playback
      canvasClickBlockedRef.current = true
      setSelectedOverlay(null)
      setInlineBadgeEdit(null)
    }
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (blurToolActive && blurDragStartRef.current) {
      const pt = pointerToSourceNorm(e.clientX, e.clientY)
      if (!pt) return
      const start = blurDragStartRef.current
      setDraftBlurRect({
        normX: Math.min(start.normX, pt.normX),
        normY: Math.min(start.normY, pt.normY),
        normW: Math.abs(pt.normX - start.normX),
        normH: Math.abs(pt.normY - start.normY),
      })
      return
    }
    if (spotlightToolActive && spotlightDragStartRef.current) {
      const pt = pointerToSourceNorm(e.clientX, e.clientY)
      if (!pt) return
      const start = spotlightDragStartRef.current
      setDraftSpotlightRect({
        normX: Math.min(start.normX, pt.normX),
        normY: Math.min(start.normY, pt.normY),
        normW: Math.abs(pt.normX - start.normX),
        normH: Math.abs(pt.normY - start.normY),
      })
      return
    }
    if (calloutToolKind && calloutDragStartRef.current) {
      const pt = pointerToSourceNorm(e.clientX, e.clientY)
      if (!pt) return
      const start = calloutDragStartRef.current
      if (calloutToolKind === 'arrow') {
        setDraftCallout({
          kind: 'arrow',
          tailNormX: start.normX,
          tailNormY: start.normY,
          normX: pt.normX,
          normY: pt.normY,
          text: calloutText,
          color: calloutColor,
        })
      } else {
        setDraftCallout({
          kind: calloutToolKind,
          normX: pt.normX,
          normY: pt.normY,
          text: calloutText,
          color: calloutColor,
        })
      }
      return
    }

    const camDrag = webcamDragRef.current
    if (camDrag) {
      if (
        !camDrag.moved &&
        Math.hypot(e.clientX - camDrag.startClientX, e.clientY - camDrag.startClientY) > 2
      ) {
        camDrag.moved = true
        suppressUndoSnapshotRef.current = true
        lastHistoryCoalesceRef.current = null
      }
      if (!camDrag.moved) return
      const pt = pointerToSourceNorm(e.clientX, e.clientY)
      if (!pt) return
      const clamped = clampWebcamCenterPixels(
        camDrag.origCenterCanvasX + (pt.canvasX - camDrag.startCanvasX),
        camDrag.origCenterCanvasY + (pt.canvasY - camDrag.startCanvasY),
        camDrag.canvasW,
        camDrag.canvasH,
        camDrag.bubbleSize,
        8 * camDrag.uiScale
      )
      const camX = clamped.x / Math.max(1, camDrag.canvasW)
      const camY = clamped.y / Math.max(1, camDrag.canvasH)
      webcamPosRef.current = {
        x: camX * canvasDimsRef.current.width,
        y: camY * canvasDimsRef.current.height,
      }
      setSettings((prev) => ({
        ...prev,
        camX,
        camY,
        webcamAnchor: 'custom',
      }))
      return
    }

    const drag = overlayDragRef.current
    if (!drag) {
      if (!blurToolActive && !spotlightToolActive && !calloutToolKind) {
        const pt = pointerToSourceNorm(e.clientX, e.clientY)
        const isOver = Boolean(pt && getHitWebcamBubble(pt))
        if (isOver !== hoveringWebcamBubble) {
          setHoveringWebcamBubble(isOver)
        }
      } else if (hoveringWebcamBubble) {
        setHoveringWebcamBubble(false)
      }
      return
    }
    if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) > 3) {
      drag.moved = true
      suppressUndoSnapshotRef.current = true
    }
    if (!drag.moved) return

    const pt = pointerToSourceNorm(e.clientX, e.clientY)
    if (!pt) return
    const dx = pt.normX - drag.startNormX
    const dy = pt.normY - drag.startNormY
    const clamp01 = (v: number) => Math.max(0.01, Math.min(0.99, v))

    if (drag.ref.kind === 'blur' && drag.origBlur) {
      const o = drag.origBlur
      let next = { ...o }
      if (drag.mode === 'move') {
        next.normX = Math.max(0, Math.min(1 - o.normW, o.normX + dx))
        next.normY = Math.max(0, Math.min(1 - o.normH, o.normY + dy))
      } else {
        let l = o.normX
        let t = o.normY
        let r = o.normX + o.normW
        let b = o.normY + o.normH
        if (drag.mode === 'nw' || drag.mode === 'sw') l = Math.min(r - 0.025, clamp01(o.normX + dx))
        if (drag.mode === 'ne' || drag.mode === 'se') r = Math.max(l + 0.025, clamp01(o.normX + o.normW + dx))
        if (drag.mode === 'nw' || drag.mode === 'ne') t = Math.min(b - 0.025, clamp01(o.normY + dy))
        if (drag.mode === 'sw' || drag.mode === 'se') b = Math.max(t + 0.025, clamp01(o.normY + o.normH + dy))
        next.normX = l
        next.normY = t
        next.normW = r - l
        next.normH = b - t
      }
      setBlurRegions((prev) => prev.map((x) => (x.id === next.id ? next : x)))
    } else if (drag.ref.kind === 'spotlight' && drag.origSpotlight) {
      const o = drag.origSpotlight
      let next = { ...o }
      if (drag.mode === 'move') {
        next.normX = Math.max(0, Math.min(1 - o.normW, o.normX + dx))
        next.normY = Math.max(0, Math.min(1 - o.normH, o.normY + dy))
      } else {
        let l = o.normX
        let t = o.normY
        let r = o.normX + o.normW
        let b = o.normY + o.normH
        if (drag.mode === 'nw' || drag.mode === 'sw') l = Math.min(r - 0.03, clamp01(o.normX + dx))
        if (drag.mode === 'ne' || drag.mode === 'se') r = Math.max(l + 0.03, clamp01(o.normX + o.normW + dx))
        if (drag.mode === 'nw' || drag.mode === 'ne') t = Math.min(b - 0.03, clamp01(o.normY + dy))
        if (drag.mode === 'sw' || drag.mode === 'se') b = Math.max(t + 0.03, clamp01(o.normY + o.normH + dy))
        next.normX = l
        next.normY = t
        next.normW = r - l
        next.normH = b - t
      }
      setSpotlightRegions((prev) => prev.map((x) => (x.id === next.id ? next : x)))
    } else if (drag.ref.kind === 'callout' && drag.origCallout) {
      const o = drag.origCallout
      let next = { ...o }
      if (drag.mode === 'move') {
        next.normX = clamp01(o.normX + dx)
        next.normY = clamp01(o.normY + dy)
        if (o.tailNormX !== undefined && o.tailNormY !== undefined) {
          next.tailNormX = clamp01(o.tailNormX + dx)
          next.tailNormY = clamp01(o.tailNormY + dy)
        }
      } else if (drag.mode === 'tail') {
        next.tailNormX = clamp01((o.tailNormX ?? Math.max(0.04, o.normX - 0.1)) + dx)
        next.tailNormY = clamp01((o.tailNormY ?? Math.max(0.04, o.normY - 0.1)) + dy)
      } else if (drag.mode === 'tip') {
        next.normX = clamp01(o.normX + dx)
        next.normY = clamp01(o.normY + dy)
      } else {
        const curDist = Math.max(
          10,
          Math.hypot(pt.canvasX - drag.centerCanvasX, pt.canvasY - drag.centerCanvasY)
        )
        const ratio = curDist / drag.origStartCanvasDist
        next.scale = Math.max(0.5, Math.min(2.5, (o.scale ?? 1) * ratio))
      }
      setCallouts((prev) => prev.map((x) => (x.id === next.id ? next : x)))
    } else if (drag.ref.kind === 'live' && drag.origLive) {
      const o = drag.origLive
      let next: LiveAnnotation = {
        ...o,
        points: o.points ? o.points.map((p) => ({ ...p })) : undefined,
      }
      if (drag.mode === 'move') {
        next.normX = clamp01(o.normX + dx)
        next.normY = clamp01(o.normY + dy)
        if (o.tailNormX !== undefined && o.tailNormY !== undefined) {
          next.tailNormX = clamp01(o.tailNormX + dx)
          next.tailNormY = clamp01(o.tailNormY + dy)
        }
        if (o.points) {
          next.points = o.points.map((p) => ({
            normX: clamp01(p.normX + dx),
            normY: clamp01(p.normY + dy),
          }))
        }
      } else if (drag.mode === 'tail') {
        next.tailNormX = clamp01((o.tailNormX ?? Math.max(0.04, o.normX - 0.1)) + dx)
        next.tailNormY = clamp01((o.tailNormY ?? Math.max(0.04, o.normY - 0.1)) + dy)
      } else if (drag.mode === 'tip') {
        next.normX = clamp01(o.normX + dx)
        next.normY = clamp01(o.normY + dy)
      } else {
        const curDist = Math.max(
          10,
          Math.hypot(pt.canvasX - drag.centerCanvasX, pt.canvasY - drag.centerCanvasY)
        )
        const ratio = Math.max(0.35, Math.min(3.5, curDist / drag.origStartCanvasDist))
        next.normW = Math.max(0.02, Math.min(0.95, o.normW * ratio))
        next.normH = Math.max(0.02, Math.min(0.95, o.normH * ratio))
        if (o.tool === 'step') {
          next.strokeWidth = Math.max(3, Math.min(18, Math.round(o.strokeWidth * ratio)))
        }
        if (o.points) {
          next.points = o.points.map((p) => ({
            normX: clamp01(o.normX + (p.normX - o.normX) * ratio),
            normY: clamp01(o.normY + (p.normY - o.normY) * ratio),
          }))
        }
      }
      setLiveAnnotations((prev) => prev.map((x) => (x.id === next.id ? next : x)))
    }
  }

  const handleCanvasPointerUp = () => {
    if (webcamDragRef.current) {
      const wasMoved = webcamDragRef.current.moved
      webcamDragRef.current = null
      setIsDraggingWebcam(false)
      suppressUndoSnapshotRef.current = false
      window.setTimeout(() => {
        canvasClickBlockedRef.current = false
      }, 0)
      if (wasMoved) {
        lastHistoryCoalesceRef.current = null
        setCommitDragTick((t) => t + 1)
      }
      return
    }

    if (overlayDragRef.current) {
      const wasMoved = overlayDragRef.current.moved
      overlayDragRef.current = null
      suppressUndoSnapshotRef.current = false
      if (wasMoved) {
        setCommitDragTick((t) => t + 1)
      }
      return
    }

    if (blurToolActive && blurDragStartRef.current) {
      const draft = draftBlurRef.current
      blurDragStartRef.current = null
      setDraftBlurRect(null)

      if (draft && draft.normW >= 0.015 && draft.normH >= 0.015) {
        const maxDur = Math.max(250, totalTimelineDurationMsRef.current)
        const curMs = Math.max(0, Math.min(maxDur, currentTimeMsRef.current))
        const endMs = Math.min(maxDur, curMs + 4000)
        const startMs = Math.max(0, Math.min(curMs, endMs - 250))
        const createdId = `blur-${Date.now()}-${blurRegionsRef.current.length}`
        setBlurRegions((prev) => [
          ...prev,
          {
            id: createdId,
            normX: draft.normX,
            normY: draft.normY,
            normW: draft.normW,
            normH: draft.normH,
            startMs,
            endMs,
            intensity: 22,
          },
        ])
        setSelectedOverlay({ kind: 'blur', id: createdId })
      }
      return
    }

    if (spotlightToolActive && spotlightDragStartRef.current) {
      const draft = draftSpotlightRef.current
      spotlightDragStartRef.current = null
      setDraftSpotlightRect(null)

      if (draft && draft.normW >= 0.025 && draft.normH >= 0.025) {
        const curMs = Math.max(0, currentTimeMsRef.current)
        const maxDur = Math.max(1000, totalTimelineDurationMsRef.current)
        const endMs = Math.min(maxDur, curMs + 3500)
        const startMs = Math.max(0, Math.min(curMs, endMs - 500))
        const createdId = `spotlight-${Date.now()}-${spotlightRegionsRef.current.length}`
        setSpotlightRegions((prev) => [
          ...prev,
          {
            id: createdId,
            normX: draft.normX,
            normY: draft.normY,
            normW: draft.normW,
            normH: draft.normH,
            startMs,
            endMs,
            shape: 'rounded-box',
            dimOpacity: 0.65,
            borderRadius: 14,
            borderGlow: true,
          },
        ])
        setSelectedOverlay({ kind: 'spotlight', id: createdId })
        setSpotlightToolActive(false)
      }
      return
    }

    if (calloutToolKind && calloutDragStartRef.current) {
      const draft = draftCalloutRef.current
      const start = calloutDragStartRef.current
      calloutDragStartRef.current = null
      setDraftCallout(null)

      if (draft) {
        const curMs = Math.max(0, currentTimeMsRef.current)
        const maxDur = Math.max(1000, durationMsRef.current)
        const endMs = Math.min(maxDur, curMs + 3000)
        const startMs = Math.max(0, Math.min(curMs, endMs - 400))

        let normX = draft.normX
        let normY = draft.normY
        let tailNormX = draft.tailNormX
        let tailNormY = draft.tailNormY

        // If user clicked once for an Arrow without dragging far, synthesize a nice diagonal tail
        if (
          draft.kind === 'arrow' &&
          Math.hypot(draft.normX - start.normX, draft.normY - start.normY) < 0.025
        ) {
          tailNormX = Math.max(0.05, normX - 0.09)
          tailNormY = Math.max(0.05, normY - 0.09)
        }

        const createdId = `callout-${Date.now()}-${calloutsRef.current.length}`
        setCallouts((prev) => [
          ...prev,
          {
            id: createdId,
            kind: draft.kind,
            normX,
            normY,
            tailNormX,
            tailNormY,
            scale: 1,
            text: draft.text,
            color: draft.color,
            startMs,
            endMs,
          },
        ])
        setSelectedOverlay({ kind: 'callout', id: createdId })
      }
    }
  }

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (blurToolActive || calloutToolKind) return
    const pt = pointerToSourceNorm(e.clientX, e.clientY)
    if (!pt) return
    const uiScale = pt.layout.canvasW / Math.max(1, canvasDimsRef.current.width)
    const hit = hitTestOverlaysInCanvas(
      pt.canvasX,
      pt.canvasY,
      currentTimeMsRef.current,
      totalTimelineDurationMsRef.current,
      pt.layout,
      blurRegionsRef.current,
      calloutsRef.current,
      liveAnnotationsRef.current,
      selectedOverlayRef.current,
      uiScale,
      spotlightRegionsRef.current
    )
    if (hit?.ref.kind === 'callout') {
      const c = calloutsRef.current.find((x) => x.id === hit.ref.id)
      if (c && c.kind === 'badge') {
        e.stopPropagation()
        setSelectedOverlay({ kind: 'callout', id: c.id })
        setInlineBadgeEdit({
          id: c.id,
          text: c.text ?? 'Key Step',
          leftPct: Math.max(15, Math.min(85, (pt.canvasX / Math.max(1, pt.layout.canvasW)) * 100)),
          topPct: Math.max(12, Math.min(86, (pt.canvasY / Math.max(1, pt.layout.canvasH)) * 100)),
        })
      }
    }
  }

  // Timeline Speed / Split / Cut / Zoom Block handlers
  const handleApplySpeed = (speed: SpeedMultiplier) => {
    if (!selection || selection.endMs - selection.startMs < 150) return
    setSpeedRanges((prev) => {
      const filtered = prev.filter(
        (sr) => sr.endMs <= selection.startMs || sr.startMs >= selection.endMs
      )
      if (speed === 1) return filtered
      return [
        ...filtered,
        {
          id: `spd-${Date.now()}`,
          startMs: selection.startMs,
          endMs: selection.endMs,
          speed,
        },
      ]
    })
    setSelection(null)
  }

  const handleCutSelection = () => {
    if (!selection || selection.endMs - selection.startMs < 150) return
    setManualCuts((prev) => [
      ...prev,
      {
        id: `cut-${Date.now()}`,
        startMs: selection.startMs,
        endMs: selection.endMs,
        reason: 'manual',
      },
    ])
    setSelection(null)
  }

  const handleSplitAtPlayhead = useCallback((timeMs: number) => {
    const dur = durationMsRef.current
    if (!Number.isFinite(dur) || dur < 300) return
    const clamped = Math.max(80, Math.min(dur - 80, timeMs))
    setSplitPointsMs((prev) => {
      if (prev.some((p) => Math.abs(p - clamped) < 80)) return prev
      return [...prev, clamped].sort((a, b) => a - b)
    })
  }, [])

  const handleCutClip = (startMs: number, endMs: number) => {
    if (endMs - startMs < 40) return
    setManualCuts((prev) => [
      ...prev,
      {
        id: `cut-${Date.now()}`,
        startMs,
        endMs,
        reason: 'manual',
      },
    ])
  }

  const handleRestoreClip = (cutId?: string, reason?: 'silence' | 'manual') => {
    if (reason === 'silence') {
      setSilenceRemoved(false)
    } else if (cutId) {
      setManualCuts((prev) => prev.filter((c) => c.id !== cutId))
    }
  }

  const handleUpdateZoomSegment = useCallback((updated: ZoomSegment, commit = true) => {
    suppressUndoSnapshotRef.current = !commit
    setSegments((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
    if (commit) {
      setCommitDragTick((t) => t + 1)
    }
  }, [])

  const handleDeleteZoomSegment = useCallback((id: string) => {
    setSegments((prev) => prev.filter((s) => s.id !== id))
  }, [])

  const handleAddZoomAtPlayhead = useCallback((timeMs: number) => {
    const dur = durationMsRef.current
    const cur = evaluateCursorAtTime(timeMs, cursorSamplesRef.current)
    const created = createManualZoomSegment(
      timeMs,
      dur,
      cur.normX,
      cur.normY,
      settingsRef.current.zoomStrength,
      settingsRef.current.clickZoomDurationMs
    )
    setSegments((prev) => sanitizeZoomBlocks([...prev, created], dur))
  }, [])

  const handleClearEdits = () => {
    setSilenceRemoved(false)
    setManualCuts([])
    setSplitPointsMs([])
    setSpeedRanges([])
    setFreezeFrames([])
    setSelection(null)
  }

  const handleAddFreezeFrame = useCallback((timelineMs: number) => {
    const mapped = mapTimelineToSourceTime(timelineMs, freezeFramesRef.current)
    const srcMs = Math.max(0, Math.min(durationMsRef.current, Math.round(mapped.srcMs)))
    const created: FreezeFrameItem = {
      id: `freeze-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      sourceMs: srcMs,
      durationMs: 2500,
      slowZoomDrift: true,
    }
    setFreezeFrames((prev) => [...prev, created].sort((a, b) => a.sourceMs - b.sourceMs))
  }, [])

  const handleUpdateFreezeFrame = useCallback((next: FreezeFrameItem, commit = true) => {
    suppressUndoSnapshotRef.current = !commit
    setFreezeFrames((prev) =>
      prev
        .map((f) => (f.id === next.id ? next : f))
        .sort((a, b) => a.sourceMs - b.sourceMs)
    )
    if (commit) {
      setCommitDragTick((t) => t + 1)
    }
  }, [])

  const handleDeleteFreezeFrame = useCallback((id: string) => {
    setFreezeFrames((prev) => prev.filter((f) => f.id !== id))
  }, [])

  const handleSelectBuiltInMusic = useCallback(async (presetId: BuiltInMusicLoopId) => {
    setMusicLoading(true)
    const ownsCtx = !audioChainRef.current?.ctx
    const tempCtx =
      audioChainRef.current?.ctx ??
      new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    try {
      const buf = await loadBuiltInMusicLoop(tempCtx, presetId)
      musicBufferRef.current = buf
      const miniBars = extractMiniWaveformBars(buf, 48)
      const dur = Math.max(2000, totalTimelineDurationMsRef.current)
      setMusicConfig({
        id: `music-${Date.now()}`,
        sourceKind: 'preset',
        presetId,
        name: presetId === 'lofi-focus' ? 'Lo-Fi Focus' : presetId === 'ambient-tech' ? 'Ambient Tech' : 'Soft Minimal',
        volume: 22,
        loop: true,
        fadeInSec: 0,
        fadeOutSec: 0,
        autoDuck: false,
        duckLevel: 28,
        startOffsetMs: 0,
        endOffsetMs: dur,
        sourceDurationMs: Math.round(buf.duration * 1000),
        miniBars,
      })
    } catch (err) {
      console.error('Failed to load built-in studio loop:', err)
    } finally {
      if (ownsCtx) tempCtx.close().catch(() => {})
      setMusicLoading(false)
    }
  }, [])

  const handleImportMusicFile = useCallback(async () => {
    const picked = await window.electronAPI?.pickMusicFile?.().catch(() => null)
    if (!picked) return
    setMusicLoading(true)
    const ownsCtx = !audioChainRef.current?.ctx
    const tempCtx =
      audioChainRef.current?.ctx ??
      new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    try {
      const pcmRes = await window.electronAPI?.loadMusicPcm?.(picked.filePath)
      if (!pcmRes || !pcmRes.pcm || pcmRes.pcm.byteLength < 4) return
      const buf = pcmBytesToAudioBuffer(tempCtx, pcmRes.pcm, pcmRes.sampleRate, pcmRes.channels)
      if (!buf) return
      musicBufferRef.current = buf
      const miniBars = extractMiniWaveformBars(buf, 48)
      const dur = Math.max(2000, totalTimelineDurationMsRef.current)
      setMusicConfig({
        id: `music-${Date.now()}`,
        sourceKind: 'file',
        filePath: picked.filePath,
        name: picked.name,
        volume: 22,
        loop: true,
        fadeInSec: 0,
        fadeOutSec: 0,
        autoDuck: false,
        duckLevel: 28,
        startOffsetMs: 0,
        endOffsetMs: dur,
        sourceDurationMs: Math.round(buf.duration * 1000),
        miniBars,
      })
    } catch (err) {
      console.error('Failed to import background music:', err)
    } finally {
      if (ownsCtx) tempCtx.close().catch(() => {})
      setMusicLoading(false)
    }
  }, [])

  const handleUpdateMusicConfig = useCallback((next: BackgroundMusicConfig, commit = true) => {
    suppressUndoSnapshotRef.current = !commit
    setMusicConfig(next)
    if (commit) {
      setCommitDragTick((t) => t + 1)
    }
  }, [])

  const handleRemoveMusic = useCallback(() => {
    musicBufferRef.current = null
    setMusicConfig(null)
  }, [])

  const openExportConfig = useCallback(() => {
    if (loading || !!loadError) return
    if (!exportOutputDirRef.current) {
      window.electronAPI
        ?.getDefaultExportFolder?.(videoPath)
        .then((dir) => {
          if (typeof dir === 'string' && dir.trim()) setExportOutputDir(dir)
        })
        .catch(() => {})
    }
    setExportState({ status: 'configure' })
  }, [loading, loadError, videoPath])

  const handleSelectExportFolder = useCallback(async () => {
    try {
      const picked = await window.electronAPI?.selectExportFolder?.(
        exportOutputDirRef.current || undefined
      )
      if (picked && typeof picked === 'string') {
        setExportOutputDir(picked)
      }
    } catch (err) {
      console.warn('[Export] Failed to select export folder:', err)
    }
  }, [])

  // Real 1-Click / GPU-Accelerated MP4 Export (1080p / 4K / 60fps + 9:16 Shorts)
  const handleStartExport = useCallback(async () => {
    const video = videoRef.current
    const camVid = camVideoRef.current
    if (!video || loading) return

    if (isPlaying) {
      video.pause()
      video.playbackRate = 1
      if (camVid) {
        camVid.pause()
        camVid.playbackRate = 1
      }
      setIsPlaying(false)
    }

    const baseSettings = settingsRef.current
    const effectiveAspect: AspectRatioMode =
      exportPreset === 'shorts-hd' ? '9:16' : baseSettings.aspectRatio
    const effectiveBaseDims = resolveCanvasDimensions(
      effectiveAspect,
      videoDimsRef.current,
      baseSettings.customWidth,
      baseSettings.customHeight
    )
    const rawExportSettings: EditorSettings =
      effectiveAspect === baseSettings.aspectRatio
        ? baseSettings
        : isMobileAspectRatio(effectiveAspect, effectiveBaseDims)
        ? { ...mobileSettingsRef.current, aspectRatio: effectiveAspect }
        : { ...desktopSettingsRef.current, aspectRatio: effectiveAspect }
    const {
      settings: effectiveSettings,
      musicConfig: effectiveExportMusic,
    } = getEffectiveProjectSettings(rawExportSettings, musicConfigRef.current, false, silenceRemoved)

    const fps = exportPreset === '1080p-30' ? 30 : 60
    const outputDims =
      exportPreset === '4k-60' && effectiveBaseDims.width < 2560
        ? { width: effectiveBaseDims.width * 2, height: effectiveBaseDims.height * 2 }
        : { width: effectiveBaseDims.width, height: effectiveBaseDims.height }

    const presetLabel =
      exportPreset === '4k-60'
        ? `4K (${outputDims.width}×${outputDims.height}) · 60fps`
        : exportPreset === 'shorts-hd'
        ? `Shorts HD (${outputDims.width}×${outputDims.height}) · 60fps`
        : exportPreset === '1080p-30'
        ? `${outputDims.width}×${outputDims.height} · 30fps`
        : `${outputDims.width}×${outputDims.height} · 60fps`

    const dt = 1 / fps
    const { segments: timelineSegs, editedDurationMs } = editedTimeline
    const totalFrames = Math.max(1, Math.round((editedDurationMs / 1000) * fps))

    const offscreen = document.createElement('canvas')
    offscreen.width = outputDims.width
    offscreen.height = outputDims.height
    const ctx = offscreen.getContext('2d')
    if (!ctx) return

    const abortController = new AbortController()
    exportAbortRef.current = abortController
    exportCancelledRef.current = false
    const isExportAborted = () => exportCancelledRef.current || abortController.signal.aborted

    setExportCancelledToast(false)
    setConfirmingCancelExport(false)
    setExportStartTimeMs(Date.now())
    setExportElapsedSec(0)
    setExportState({
      status: 'rendering',
      frame: 0,
      totalFrames,
      pct: 0,
      label: presetLabel,
    })

    const showCancelledToast = () => {
      setExportState({ status: 'idle' })
      setExportCancelledToast(true)
      if (exportCancelToastTimerRef.current !== null) {
        window.clearTimeout(exportCancelToastTimerRef.current)
      }
      exportCancelToastTimerRef.current = window.setTimeout(() => {
        setExportCancelledToast(false)
        exportCancelToastTimerRef.current = null
      }, 2500)
    }

    try {
      let exportBgImage: HTMLImageElement | null = null
      const wantsImageBg =
        effectiveSettings.showBackground !== false &&
        (effectiveSettings.bgType === 'image' || effectiveSettings.backgroundId === 'custom') &&
        Boolean(effectiveSettings.customImageUrl)
      if (wantsImageBg && effectiveSettings.customImageUrl) {
        if (
          customBgImageRef.current &&
          customBgImageRef.current.src === effectiveSettings.customImageUrl &&
          customBgImageRef.current.complete &&
          customBgImageRef.current.naturalWidth > 0
        ) {
          exportBgImage = customBgImageRef.current
        } else {
          exportBgImage = await loadCachedBgImage(effectiveSettings.customImageUrl)
        }
      }
      if (isExportAborted()) {
        showCancelledToast()
        return
      }

      const pcmAudio = await window.electronAPI.extractAudioPcm(videoPath).catch(() => null)
      if (isExportAborted()) {
        showCancelledToast()
        return
      }
      const [audioWav, sfxWav] = await Promise.all([
        buildEditedAudioWav({
          pcmAudio,
          segments: timelineSegs,
          editedDurationMs,
        }),
        buildSfxTrackWav({
          segments: timelineSegs,
          editedDurationMs,
          clicks: clicksRef.current,
          zoomSegments: segmentsRef.current,
          scrollNavEvents: scrollNavRef.current,
          clickSoundEnabled: effectiveSettings.clickSoundEnabled,
          clickSoundId: effectiveSettings.clickSoundId,
          clickSoundVolume: effectiveSettings.clickSoundVolume,
          swooshSoundEnabled: effectiveSettings.swooshSoundEnabled,
          musicConfig: effectiveExportMusic,
          musicBuffer: musicBufferRef.current,
          duckCurve: duckCurveRef.current,
        }),
      ])
      if (isExportAborted()) {
        showCancelledToast()
        return
      }

      const runExportPass = async (
        allowGpu: boolean
      ): Promise<{ outputPath: string; folder: string } | null> => {
        if (isExportAborted()) return null
        const startInfo = await window.electronAPI.exportStart(
          videoPath,
          fps,
          audioWav,
          allowGpu,
          effectiveSettings.voiceEnhancerEnabled,
          sfxWav,
          exportOutputDirRef.current || undefined
        )
        if (startInfo.exportsDir) {
          setExportOutputDir(startInfo.exportsDir)
        }
        if (isExportAborted()) {
          await window.electronAPI.exportCancel().catch(() => {})
          return null
        }
        const encoderTag = startInfo.encoderLabel ? `${presetLabel} · ${startInfo.encoderLabel}` : presetLabel

        const firstSrc = outputTimeToSourceTime(0, timelineSegs)
        let exportCam = evaluateCameraAtTime(
          firstSrc.srcMs,
          segmentsRef.current,
          effectiveSettings.zoomStrength,
          effectiveSettings.autoZoom,
          effectiveSettings.aspectRatio,
          cursorSamplesRef.current,
          effectiveSettings.connectZooms,
          effectiveSettings.motionEaseStyle
        )
        let exportCorner: WebcamCorner = effectiveSettings.webcamCorner
        let exportWebPos: { x: number; y: number } | null = null
        let exportTilt = { pitch: 0, yaw: 0 }
        let lastExportFreezeId: string | undefined

        for (let i = 0; i < totalFrames; i++) {
          if (isExportAborted()) {
            await window.electronAPI.exportCancel().catch(() => {})
            return null
          }

          const outMs = Math.min(editedDurationMs, i * dt * 1000)
          const { srcMs, speed, isFreeze, freezeId, freezeProgress, slowZoomDrift } =
            outputTimeToSourceTime(outMs, timelineSegs)
          const srcSec = srcMs / 1000

          if (!isFreeze || freezeId !== lastExportFreezeId || i === 0) {
            await seekVideoSafely(video, srcSec)
            if (isExportAborted()) {
              await window.electronAPI.exportCancel().catch(() => {})
              return null
            }
            if (camVid && effectiveSettings.webcamEnabled) {
              const camDur = Number.isFinite(camVid.duration) ? camVid.duration : srcSec
              await seekVideoSafely(camVid, Math.min(srcSec, camDur))
              if (isExportAborted()) {
                await window.electronAPI.exportCancel().catch(() => {})
                return null
              }
            }
          }
          lastExportFreezeId = isFreeze ? freezeId : undefined

          const targetCam = evaluateCameraAtTime(
            srcMs,
            segmentsRef.current,
            effectiveSettings.zoomStrength,
            effectiveSettings.autoZoom,
            effectiveSettings.aspectRatio,
            cursorSamplesRef.current,
            effectiveSettings.connectZooms,
            effectiveSettings.motionEaseStyle
          )
          const prevExpCam = exportCam
          exportCam =
            i === 0
              ? targetCam
              : stepSpringCamera(exportCam, targetCam, dt, effectiveSettings.zoomSmoothness)

          if (effectiveSettings.dynamicTiltEnabled && i > 0) {
            const vx = (exportCam.focusX - prevExpCam.focusX) / dt
            const vy = (exportCam.focusY - prevExpCam.focusY) / dt
            const vs = (exportCam.scale - prevExpCam.scale) / dt
            const tYaw = Math.max(-0.22, Math.min(0.22, -vx * 0.25))
            const tPitch = Math.max(-0.22, Math.min(0.22, vy * 0.22 + vs * 0.05))
            const damp = 1 - Math.exp(-9 * dt)
            exportTilt = {
              yaw: exportTilt.yaw + (tYaw - exportTilt.yaw) * damp,
              pitch: exportTilt.pitch + (tPitch - exportTilt.pitch) * damp,
            }
          }

          const driftMul =
            isFreeze && slowZoomDrift
              ? 1 + 0.06 * (freezeProgress * freezeProgress * (3 - 2 * freezeProgress))
              : 1
          const renderCam = driftMul > 1 ? { ...exportCam, scale: exportCam.scale * driftMul } : exportCam

          let overlayTimeMs = mapSourceToTimelineTime(srcMs, freezeFramesRef.current)
          if (isFreeze && freezeId) {
            const fItem = freezeFramesRef.current.find((f) => f.id === freezeId)
            if (fItem) {
              const baseTl = mapSourceToTimelineTime(
                fItem.sourceMs,
                freezeFramesRef.current.filter((f) => f.sourceMs < fItem.sourceMs)
              )
              overlayTimeMs = baseTl + freezeProgress * fItem.durationMs
            }
          }

          const { corner, targetPx } = computeWebcamTarget(
            srcMs,
            renderCam,
            effectiveSettings,
            exportCorner
          )
          exportCorner = corner
          exportWebPos =
            exportWebPos === null ? targetPx : stepWebcamPosition(exportWebPos, targetPx, dt)

          renderEditorFrame({
            ctx,
            video,
            camVideo: camVid,
            camera: renderCam,
            settings: effectiveSettings,
            customBgImage: exportBgImage,
            timeMs: srcMs,
            overlayTimeMs,
            clicks: clicksRef.current,
            cursorSamples: cursorSamplesRef.current,
            keystrokes: keystrokesRef.current,
            blurRegions: blurRegionsRef.current,
            draftBlurRect: null,
            showBlurGuides: false,
            spotlightRegions: spotlightRegionsRef.current,
            draftSpotlightRect: null,
            callouts: calloutsRef.current,
            draftCallout: null,
            liveAnnotations: liveAnnotationsRef.current,
            captions: captionsRef.current,
            playbackSpeed: isFreeze ? 1 : speed,
            tilt: exportTilt,
            webcamCenterPx: exportWebPos,
            webcamCenterNorm: {
              x: exportWebPos.x / Math.max(1, effectiveBaseDims.width),
              y: exportWebPos.y / Math.max(1, effectiveBaseDims.height),
            },
            fullCamSegments: fullCamSegmentsRef.current,
            outputDims,
            audioEnergy: isFreeze ? 0 : getAudioEnergyAtTime(rmsWindowsRef.current, srcMs),
            durationMs: totalTimelineDurationMsRef.current,
          })

          if (isExportAborted()) {
            await window.electronAPI.exportCancel().catch(() => {})
            return null
          }

          const jpegBytes = await canvasToJpegBytes(offscreen, 0.92)
          if (isExportAborted()) {
            await window.electronAPI.exportCancel().catch(() => {})
            return null
          }

          const writeRes = await window.electronAPI.exportWriteFrame(jpegBytes)
          if (isExportAborted() || !writeRes?.ok || writeRes?.cancelled) {
            await window.electronAPI.exportCancel().catch(() => {})
            return null
          }

          const pct = Math.round(((i + 1) / totalFrames) * 95)
          setExportState({
            status: 'rendering',
            frame: i + 1,
            totalFrames,
            pct,
            label: encoderTag,
          })
        }

        if (isExportAborted()) {
          await window.electronAPI.exportCancel().catch(() => {})
          return null
        }

        setExportState({ status: 'finalizing', pct: 98, label: encoderTag })
        const finRes = await window.electronAPI.exportFinish()
        if (
          isExportAborted() ||
          !finRes?.ok ||
          finRes?.cancelled ||
          !finRes.outputPath ||
          !finRes.folder
        ) {
          return null
        }
        return { outputPath: finRes.outputPath, folder: finRes.folder }
      }

      let res: { outputPath: string; folder: string } | null = null
      if (useGpuExport) {
        try {
          res = await runExportPass(true)
        } catch (gpuErr) {
          if (isExportAborted()) {
            showCancelledToast()
            return
          }
          console.warn('[Export] Hardware GPU encoder failed; falling back to CPU libx264:', gpuErr)
          await window.electronAPI.exportCancel().catch(() => {})
          if (isExportAborted()) {
            showCancelledToast()
            return
          }
          setExportState({
            status: 'rendering',
            frame: 0,
            totalFrames,
            pct: 0,
            label: `${presetLabel} · Fallback to CPU (libx264)`,
          })
          res = await runExportPass(false)
        }
      } else {
        res = await runExportPass(false)
      }

      if (isExportAborted() || !res) {
        if (isExportAborted()) {
          showCancelledToast()
        }
        await seekVideoSafely(video, mapTimelineToSourceTime(currentTimeMsRef.current, freezeFramesRef.current).srcMs / 1000)
        drawStaticFrame()
        return
      }
      setExportState({
        status: 'done',
        outputPath: res.outputPath,
        folder: res.folder,
      })

      await seekVideoSafely(video, mapTimelineToSourceTime(currentTimeMsRef.current, freezeFramesRef.current).srcMs / 1000)
      drawStaticFrame()
    } catch (err) {
      await window.electronAPI.exportCancel().catch(() => {})
      if (isExportAborted()) {
        showCancelledToast()
        await seekVideoSafely(video, mapTimelineToSourceTime(currentTimeMsRef.current, freezeFramesRef.current).srcMs / 1000)
        drawStaticFrame()
        return
      }
      setExportState({
        status: 'error',
        message: formatExportErrorMessage(err),
      })
    } finally {
      if (exportAbortRef.current === abortController) {
        exportAbortRef.current = null
      }
    }
  }, [
    loading,
    isPlaying,
    exportPreset,
    useGpuExport,
    editedTimeline,
    videoPath,
    computeWebcamTarget,
    drawStaticFrame,
    loadCachedBgImage,
  ])

  const handleCancelExport = async () => {
    exportCancelledRef.current = true
    exportAbortRef.current?.abort()
    setExportState({ status: 'idle' })
    setExportCancelledToast(true)
    if (exportCancelToastTimerRef.current !== null) {
      window.clearTimeout(exportCancelToastTimerRef.current)
    }
    exportCancelToastTimerRef.current = window.setTimeout(() => {
      setExportCancelledToast(false)
      exportCancelToastTimerRef.current = null
    }, 2500)
    await window.electronAPI.exportCancel().catch(() => {})
  }

  // Bridge live project Motion settings into SettingsModal when opened from Editor
  const handleApplyMotionPatch = useCallback(
    (patch: {
      autoAddZooms?: boolean
      connectZooms?: boolean
      motionPreset?: MotionPresetId
    }) => {
      const current = settingsRef.current
      let next = { ...current }
      if (typeof patch.autoAddZooms === 'boolean') {
        next.autoZoomOnClicks = patch.autoAddZooms
        if (patch.autoAddZooms) {
          next.autoZoom = true
        }
      }
      if (typeof patch.connectZooms === 'boolean') {
        next.connectZooms = patch.connectZooms
      }
      if (patch.motionPreset) {
        next = applyMotionPresetToSettings(next, patch.motionPreset)
      }
      setSettings(next)

      // Apply preset timing cleanly to non-manual zoom blocks (without deleting existing zooms if toggled off)
      if (patch.motionPreset) {
        regenerateZoomSegmentsRef.current(next, true)
      } else if (patch.autoAddZooms === true && segmentsRef.current.length === 0) {
        regenerateZoomSegmentsRef.current(next, true)
      }
    },
    [setSettings]
  )

  useEffect(() => {
    if (!onActiveMotionChange) return
    onActiveMotionChange({
      autoAddZooms: settings.autoZoom && settings.autoZoomOnClicks,
      connectZooms: settings.connectZooms,
      motionPreset: settings.motionPreset,
      onChangeMotion: handleApplyMotionPatch,
    })
  }, [
    onActiveMotionChange,
    settings.autoZoom,
    settings.autoZoomOnClicks,
    settings.connectZooms,
    settings.motionPreset,
    handleApplyMotionPatch,
  ])

  useEffect(() => {
    return () => {
      onActiveMotionChange?.(null)
    }
  }, [onActiveMotionChange])

  // Register Editor actions for Ctrl+K Command Palette
  useEffect(() => {
    if (!onRegisterCommands) return
    onRegisterCommands({
      toggleShortsMode: () =>
        switchAspectRatio(isMobileAspectRatio(settingsRef.current.aspectRatio) ? '16:9' : '9:16'),
      setAspectRatio: (mode) => switchAspectRatio(mode),
      applyBrandPreset: () => {
        const preset = loadBrandPresetFromStorage()
        if (preset) setSettings((prev) => ({ ...prev, ...preset }))
      },
      exportMp4: () => openExportConfig(),
      toggleWebcam: () =>
        setSettings((prev) => ({ ...prev, webcamEnabled: !prev.webcamEnabled })),
      toggleWindowFrame: () =>
        setSettings((prev) => ({ ...prev, windowFrameEnabled: !prev.windowFrameEnabled })),
      toggleDynamicTilt: () =>
        setSettings((prev) => ({ ...prev, dynamicTiltEnabled: !prev.dynamicTiltEnabled })),
    })
    return () => onRegisterCommands(null)
  }, [onRegisterCommands, openExportConfig, switchAspectRatio, setSettings])

  // Pause playback & flush _project.json save when closing Main Window back to Floating Dock
  useEffect(() => {
    if (!window.electronAPI?.onBeforeHideToDock) return
    return window.electronAPI.onBeforeHideToDock(() => {
      if (videoRef.current) {
        videoRef.current.pause()
        videoRef.current.playbackRate = 1
      }
      if (camVideoRef.current) {
        camVideoRef.current.pause()
        camVideoRef.current.playbackRate = 1
      }
      setIsPlaying(false)
      if (!loading && !isHydratingRef.current) {
        const persisted = {
          projectTitle,
          activeAspectRatio,
          desktopSettings,
          mobileSettings,
          settings: settingsRef.current as unknown as Record<string, unknown>,
          zoomSegments: segmentsRef.current,
          blurRegions: blurRegionsRef.current,
          spotlightRegions: spotlightRegionsRef.current,
          callouts: calloutsRef.current,
          liveAnnotations: liveAnnotationsRef.current,
          fullCamSegments: fullCamSegmentsRef.current,
          captions: captionsRef.current,
          splitPointsMs,
          manualCuts,
          speedRanges,
          freezeFrames: freezeFramesRef.current,
          musicConfig: musicConfigRef.current,
          silenceRemoved,
        }
        saveProjectEditorState(videoPath, persisted)
        window.electronAPI?.saveProjectFile?.(videoPath, {
          ...persisted,
          savedAtMs: Date.now(),
        })
      }
    })
  }, [
    loading,
    videoPath,
    projectTitle,
    activeAspectRatio,
    desktopSettings,
    mobileSettings,
    splitPointsMs,
    manualCuts,
    speedRanges,
    silenceRemoved,
  ])

  // Sync Studio Voice Enhancer gain routing live during playback
  useEffect(() => {
    const chain = audioChainRef.current
    if (!chain) return
    const now = chain.ctx.currentTime
    chain.dryGain.gain.setTargetAtTime(settings.voiceEnhancerEnabled ? 0 : 1, now, 0.02)
    chain.wetGain.gain.setTargetAtTime(settings.voiceEnhancerEnabled ? 1 : 0, now, 0.02)
  }, [settings.voiceEnhancerEnabled])

  // Undo / Redo Snapshot Tracking & Companion _project.json Auto-Save (~500ms)
  useEffect(() => {
    if (loading || isHydratingRef.current || suppressUndoSnapshotRef.current) return

    const snapshot: EditorSnapshot = {
      projectTitle,
      activeAspectRatio,
      desktopSettings,
      mobileSettings,
      segments,
      blurRegions,
      spotlightRegions,
      callouts,
      liveAnnotations,
      fullCamSegments,
      captions,
      splitPointsMs,
      manualCuts,
      speedRanges,
      freezeFrames,
      musicConfig,
      silenceRemoved,
    }
    const json = JSON.stringify(snapshot)

    if (json !== lastSnapshotJsonRef.current) {
      const now = Date.now()
      let coalesceKey: string | null = null
      const prevSnap = lastSnapshotObjRef.current
      if (prevSnap && !skipNextSnapshotRef.current) {
        const sameTimelineArrays =
          prevSnap.activeAspectRatio === snapshot.activeAspectRatio &&
          prevSnap.projectTitle === snapshot.projectTitle &&
          prevSnap.silenceRemoved === snapshot.silenceRemoved &&
          prevSnap.splitPointsMs.length === snapshot.splitPointsMs.length &&
          prevSnap.manualCuts.length === snapshot.manualCuts.length &&
          prevSnap.speedRanges.length === snapshot.speedRanges.length &&
          prevSnap.freezeFrames.length === snapshot.freezeFrames.length &&
          prevSnap.captions.length === snapshot.captions.length &&
          prevSnap.liveAnnotations.length === snapshot.liveAnnotations.length &&
          prevSnap.musicConfig?.id === snapshot.musicConfig?.id

        if (sameTimelineArrays) {
          const getDiscreteSettingsSignature = (s: EditorSettings) =>
            JSON.stringify([
              s.aspectRatio,
              s.deviceFrame,
              s.deviceFinish,
              s.perspectiveTiltMode,
              s.showBackground,
              s.bgType,
              s.backgroundId,
              s.customImageUrl,
              s.autoZoom,
              s.autoZoomOnClicks,
              s.autoZoomOnScroll,
              s.connectZooms,
              s.motionPreset,
              s.motionEaseStyle,
              s.zoomPacing,
              s.shadowEnabled,
              s.ripplesEnabled,
              s.rippleColor,
              s.spotlightEnabled,
              s.webcamEnabled,
              s.webcamShape,
              s.webcamCorner,
              s.webcamAnchor,
              s.smartDodge,
              s.keystrokeHudEnabled,
              s.clickSoundEnabled,
              s.clickSoundId,
              s.swooshSoundEnabled,
              s.watermarkEnabled,
              s.watermarkText,
              s.watermarkCorner,
              s.customCursorEnabled,
              s.cursorStyle,
              s.cursorMotionBlur,
              s.cursorAutoHide,
              s.cursorLoop,
              s.cursorAlwaysDefault,
              s.clickEffectStyle,
              s.cursorScaleOnClick,
              s.cursorClickAnimStyle,
              s.windowFrameEnabled,
              s.windowFrameTitle,
              s.dynamicTiltEnabled,
              s.voiceEnhancerEnabled,
              s.webcamAudioGlow,
              s.webcamGlowColor,
              s.frameAudioGlow,
              s.mobileLayoutPreset,
              s.captionsEnabled,
              s.captionStyle,
              s.captionPosition,
              s.captionDirection,
              s.advancedEnabled,
            ])

          const desktopChanged =
            JSON.stringify(prevSnap.desktopSettings) !== JSON.stringify(snapshot.desktopSettings)
          const mobileChanged =
            JSON.stringify(prevSnap.mobileSettings) !== JSON.stringify(snapshot.mobileSettings)
          const blursSameIds =
            prevSnap.blurRegions.length === snapshot.blurRegions.length &&
            prevSnap.blurRegions.every((b, idx) => b.id === snapshot.blurRegions[idx]?.id)
          const spotsSameIds =
            prevSnap.spotlightRegions.length === snapshot.spotlightRegions.length &&
            prevSnap.spotlightRegions.every(
              (s, idx) => s.id === snapshot.spotlightRegions[idx]?.id
            )
          const calloutsSameIds =
            prevSnap.callouts.length === snapshot.callouts.length &&
            prevSnap.callouts.every((c, idx) => c.id === snapshot.callouts[idx]?.id)
          const segsSameIds =
            prevSnap.segments.length === snapshot.segments.length &&
            prevSnap.segments.every((z, idx) => z.id === snapshot.segments[idx]?.id)
          const fullCamSameIds =
            prevSnap.fullCamSegments.length === snapshot.fullCamSegments.length &&
            prevSnap.fullCamSegments.every(
              (f, idx) => f.id === snapshot.fullCamSegments[idx]?.id
            )

          if (
            (desktopChanged || mobileChanged) &&
            !desktopChanged !== !mobileChanged &&
            getDiscreteSettingsSignature(prevSnap.desktopSettings) ===
              getDiscreteSettingsSignature(snapshot.desktopSettings) &&
            getDiscreteSettingsSignature(prevSnap.mobileSettings) ===
              getDiscreteSettingsSignature(snapshot.mobileSettings) &&
            JSON.stringify(prevSnap.blurRegions) === JSON.stringify(snapshot.blurRegions) &&
            JSON.stringify(prevSnap.spotlightRegions) ===
              JSON.stringify(snapshot.spotlightRegions) &&
            JSON.stringify(prevSnap.callouts) === JSON.stringify(snapshot.callouts) &&
            JSON.stringify(prevSnap.segments) === JSON.stringify(snapshot.segments) &&
            JSON.stringify(prevSnap.fullCamSegments) === JSON.stringify(snapshot.fullCamSegments)
          ) {
            coalesceKey = desktopChanged ? 'desktop-slider' : 'mobile-slider'
          } else if (
            !desktopChanged &&
            !mobileChanged &&
            blursSameIds &&
            spotsSameIds &&
            calloutsSameIds &&
            segsSameIds &&
            fullCamSameIds
          ) {
            if (JSON.stringify(prevSnap.blurRegions) !== JSON.stringify(snapshot.blurRegions)) {
              coalesceKey = 'blur-slider'
            } else if (
              JSON.stringify(prevSnap.spotlightRegions) !==
              JSON.stringify(snapshot.spotlightRegions)
            ) {
              coalesceKey = 'spotlight-slider'
            } else if (JSON.stringify(prevSnap.callouts) !== JSON.stringify(snapshot.callouts)) {
              coalesceKey = 'callout-slider'
            } else if (JSON.stringify(prevSnap.segments) !== JSON.stringify(snapshot.segments)) {
              coalesceKey = 'zoom-slider'
            } else if (
              JSON.stringify(prevSnap.fullCamSegments) !== JSON.stringify(snapshot.fullCamSegments)
            ) {
              coalesceKey = 'fullcam-slider'
            }
          }
        }
      }

      const canCoalesce =
        Boolean(coalesceKey) &&
        lastHistoryCoalesceRef.current !== null &&
        lastHistoryCoalesceRef.current.key === coalesceKey &&
        now - lastHistoryCoalesceRef.current.ts < 420

      if (skipNextSnapshotRef.current) {
        skipNextSnapshotRef.current = false
        lastHistoryCoalesceRef.current = null
      } else if (canCoalesce) {
        lastHistoryCoalesceRef.current = { key: coalesceKey!, ts: now }
      } else if (lastSnapshotObjRef.current) {
        historyPastRef.current = [
          ...historyPastRef.current.slice(-(MAX_HISTORY - 1)),
          lastSnapshotObjRef.current,
        ]
        historyFutureRef.current = []
        lastHistoryCoalesceRef.current = coalesceKey ? { key: coalesceKey, ts: now } : null
      }
      lastSnapshotObjRef.current = snapshot
      lastSnapshotJsonRef.current = json
      setHistoryTick((t) => t + 1)
    }

    const timer = setTimeout(() => {
      const persisted = {
        projectTitle,
        activeAspectRatio,
        desktopSettings,
        mobileSettings,
        settings: settings as unknown as Record<string, unknown>,
        zoomSegments: segments,
        blurRegions,
        spotlightRegions,
        callouts,
        liveAnnotations,
        fullCamSegments,
        captions,
        splitPointsMs,
        manualCuts,
        speedRanges,
        freezeFrames,
        musicConfig,
        silenceRemoved,
        advancedEnabled: normalizeAdvancedEnabled(settings.advancedEnabled),
        zoomSchemaVersion: 4,
      }
      saveProjectEditorState(videoPath, persisted)
      window.electronAPI?.saveProjectFile?.(videoPath, {
        ...persisted,
        savedAtMs: Date.now(),
      })
    }, 480)

    return () => clearTimeout(timer)
  }, [
    loading,
    videoPath,
    projectTitle,
    activeAspectRatio,
    desktopSettings,
    mobileSettings,
    settings,
    segments,
    blurRegions,
    spotlightRegions,
    callouts,
    liveAnnotations,
    fullCamSegments,
    captions,
    splitPointsMs,
    manualCuts,
    speedRanges,
    freezeFrames,
    musicConfig,
    silenceRemoved,
    commitDragTick,
  ])

  const applySnapshot = useCallback(
    (snap: EditorSnapshot) => {
      skipNextSnapshotRef.current = false
      lastHistoryCoalesceRef.current = null
      lastSnapshotObjRef.current = snap
      lastSnapshotJsonRef.current = JSON.stringify(snap)
      setProjectTitle(snap.projectTitle)
      const fallbackId =
        (videoPath.split(/[\\/]/).pop() ?? 'Recording').replace(/\.(webm|mp4)$/i, '')
      updateProjectMeta(projectMetaId ?? fallbackId, { title: snap.projectTitle })
      setActiveAspectRatio(snap.activeAspectRatio)
      setDesktopSettings(snap.desktopSettings)
      setMobileSettings(snap.mobileSettings)
      setSegments(snap.segments)
      setBlurRegions(snap.blurRegions)
      setSpotlightRegions(snap.spotlightRegions ?? [])
      setCallouts(snap.callouts)
      setLiveAnnotations(snap.liveAnnotations ?? [])
      setFullCamSegments(snap.fullCamSegments ?? [])
      setCaptions(snap.captions ?? [])
      setSelectedCaptionId(null)
      setSelectedOverlay(null)
      setSplitPointsMs(snap.splitPointsMs)
      setManualCuts(snap.manualCuts)
      setSpeedRanges(snap.speedRanges)
      setFreezeFrames(snap.freezeFrames ?? [])
      setMusicConfig(snap.musicConfig ?? null)
      if (!snap.musicConfig) {
        musicBufferRef.current = null
      } else if (!musicBufferRef.current) {
        const ownsCtx = !audioChainRef.current?.ctx
        const tempCtx =
          audioChainRef.current?.ctx ??
          new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
        void loadMusicBufferFromConfig(tempCtx, snap.musicConfig)
          .then((buf) => {
            if (buf) musicBufferRef.current = buf
          })
          .catch(() => {})
          .finally(() => {
            if (ownsCtx) tempCtx.close().catch(() => {})
          })
      }
      setSilenceRemoved(snap.silenceRemoved)
      setHistoryTick((t) => t + 1)
    },
    [projectMetaId, videoPath]
  )

  const handleUndo = useCallback(() => {
    const past = historyPastRef.current
    if (past.length === 0 || !lastSnapshotObjRef.current) return
    const prev = past[past.length - 1]
    historyPastRef.current = past.slice(0, -1)
    historyFutureRef.current = [
      lastSnapshotObjRef.current,
      ...historyFutureRef.current.slice(0, MAX_HISTORY - 1),
    ]
    applySnapshot(prev)
    requestAnimationFrame(() => drawStaticFrame())
  }, [applySnapshot, drawStaticFrame])

  const handleRedo = useCallback(() => {
    const future = historyFutureRef.current
    if (future.length === 0 || !lastSnapshotObjRef.current) return
    const next = future[0]
    historyFutureRef.current = future.slice(1)
    historyPastRef.current = [
      ...historyPastRef.current.slice(-(MAX_HISTORY - 1)),
      lastSnapshotObjRef.current,
    ]
    applySnapshot(next)
    requestAnimationFrame(() => drawStaticFrame())
  }, [applySnapshot, drawStaticFrame])

  const canUndo = historyPastRef.current.length > 0
  const canRedo = historyFutureRef.current.length > 0

  const handleCommitTitle = useCallback(() => {
    const trimmed = titleDraft.trim()
    if (trimmed) {
      setProjectTitle(trimmed)
      const fallbackId =
        (videoPath.split(/[\\/]/).pop() ?? 'Recording').replace(/\.(webm|mp4)$/i, '')
      updateProjectMeta(projectMetaId ?? fallbackId, { title: trimmed })
    }
    setEditingTitle(false)
  }, [titleDraft, projectMetaId, videoPath])

  // Close Clips & Aspect popovers when clicking outside
  useEffect(() => {
    if (!clipsMenuOpen && !aspectPopoverOpen) return
    const onDown = (e: MouseEvent) => {
      if (clipsMenuOpen && clipsMenuRef.current && !clipsMenuRef.current.contains(e.target as Node)) {
        setClipsMenuOpen(false)
      }
      if (
        aspectPopoverOpen &&
        stageBarRef.current &&
        !stageBarRef.current.contains(e.target as Node)
      ) {
        setAspectPopoverOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [clipsMenuOpen, aspectPopoverOpen])

  const handleCancelAutoDetectBlur = useCallback(() => {
    if (blurAutoDetectAbortRef.current) {
      blurAutoDetectAbortRef.current.controller.abort()
      blurAutoDetectAbortRef.current = null
    }
    setAutoDetectingBlurId(null)
    setAutoDetectProgressPct(0)
  }, [])

  const handleDeleteOverlay = useCallback((ref: TimelineOverlayRef) => {
    if (ref.kind === 'blur') {
      if (blurAutoDetectAbortRef.current?.blurId === ref.id) {
        blurAutoDetectAbortRef.current.controller.abort()
        blurAutoDetectAbortRef.current = null
        setAutoDetectingBlurId(null)
      }
      setBlurRegions((prev) => prev.filter((b) => b.id !== ref.id))
    } else if (ref.kind === 'spotlight') {
      setSpotlightRegions((prev) => prev.filter((s) => s.id !== ref.id))
    } else if (ref.kind === 'callout') {
      setCallouts((prev) => prev.filter((c) => c.id !== ref.id))
    } else if (ref.kind === 'fullcam') {
      setFullCamSegments((prev) => prev.filter((f) => f.id !== ref.id))
    } else {
      setLiveAnnotations((prev) => prev.filter((a) => a.id !== ref.id))
    }
    setSelectedOverlay((cur) => (cur?.kind === ref.kind && cur?.id === ref.id ? null : cur))
  }, [])

  const handleUpdateOverlayTiming = useCallback(
    (ref: TimelineOverlayRef, startMs: number, endMs: number, commit = true) => {
      suppressUndoSnapshotRef.current = !commit
      if (ref.kind === 'blur') {
        setBlurRegions((prev) =>
          prev.map((b) => (b.id === ref.id ? { ...b, startMs, endMs } : b))
        )
      } else if (ref.kind === 'spotlight') {
        setSpotlightRegions((prev) =>
          prev.map((s) => (s.id === ref.id ? { ...s, startMs, endMs } : s))
        )
      } else if (ref.kind === 'callout') {
        setCallouts((prev) =>
          prev.map((c) => (c.id === ref.id ? { ...c, startMs, endMs } : c))
        )
      } else if (ref.kind === 'fullcam') {
        setFullCamSegments((prev) =>
          prev.map((f) => (f.id === ref.id ? { ...f, startTime: startMs, endTime: endMs } : f))
        )
      } else {
        setLiveAnnotations((prev) =>
          prev.map((a) => (a.id === ref.id ? { ...a, startTime: startMs, endTime: endMs } : a))
        )
      }
      if (commit) {
        setCommitDragTick((t) => t + 1)
      }
    },
    []
  )

  const handleAddFullCamAtPlayhead = useCallback(
    (timelineMs?: number) => {
      const targetMs = typeof timelineMs === 'number' ? timelineMs : currentTimeMsRef.current
      const maxDur = Math.max(500, totalTimelineDurationMsRef.current)
      const startTime = Math.max(0, Math.min(maxDur - 500, Math.round(targetMs)))
      const endTime = Math.min(maxDur, startTime + 4000)
      const id = `fullcam-${Date.now()}-${fullCamSegmentsRef.current.length}`
      suppressUndoSnapshotRef.current = false
      const nextSegs = [...fullCamSegmentsRef.current, { id, startTime, endTime }]
      fullCamSegmentsRef.current = nextSegs
      setFullCamSegments(nextSegs)
      setSelectedOverlay({ kind: 'fullcam', id })
      // Nudge preview playhead past the 350ms blend-in if needed so Full Cam renders immediately
      if (typeof timelineMs !== 'number') {
        const previewMs = Math.min(endTime, startTime + 360)
        handleSeek(previewMs)
      }
      requestAnimationFrame(() => drawStaticFrame())
    },
    [drawStaticFrame, handleSeek]
  )

  const handleSidebarAddFullCam = useCallback(() => {
    handleAddFullCamAtPlayhead()
  }, [handleAddFullCamAtPlayhead])

  const handleDuplicateOverlay = useCallback((ref: TimelineOverlayRef) => {
    const shiftNorm = (v: number) => Math.max(0.02, Math.min(0.95, v + 0.03))
    const newId = `${ref.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    if (ref.kind === 'blur') {
      const orig = blurRegionsRef.current.find((b) => b.id === ref.id)
      if (!orig) return
      setBlurRegions((prev) => [
        ...prev,
        {
          ...orig,
          id: newId,
          normX: Math.min(1 - orig.normW, orig.normX + 0.03),
          normY: Math.min(1 - orig.normH, orig.normY + 0.03),
        },
      ])
    } else if (ref.kind === 'spotlight') {
      const orig = spotlightRegionsRef.current.find((s) => s.id === ref.id)
      if (!orig) return
      setSpotlightRegions((prev) => [
        ...prev,
        {
          ...orig,
          id: newId,
          normX: Math.min(1 - orig.normW, orig.normX + 0.03),
          normY: Math.min(1 - orig.normH, orig.normY + 0.03),
        },
      ])
    } else if (ref.kind === 'callout') {
      const orig = calloutsRef.current.find((c) => c.id === ref.id)
      if (!orig) return
      setCallouts((prev) => [
        ...prev,
        {
          ...orig,
          id: newId,
          normX: shiftNorm(orig.normX),
          normY: shiftNorm(orig.normY),
          tailNormX: orig.tailNormX !== undefined ? shiftNorm(orig.tailNormX) : undefined,
          tailNormY: orig.tailNormY !== undefined ? shiftNorm(orig.tailNormY) : undefined,
        },
      ])
    } else if (ref.kind === 'fullcam') {
      const orig = fullCamSegmentsRef.current.find((f) => f.id === ref.id)
      if (!orig) return
      const dur = Math.max(500, orig.endTime - orig.startTime)
      const maxDur = Math.max(500, totalTimelineDurationMsRef.current)
      const startTime = Math.min(maxDur - dur, orig.endTime + 250)
      setFullCamSegments((prev) => [
        ...prev,
        { id: newId, startTime: Math.max(0, startTime), endTime: Math.min(maxDur, Math.max(0, startTime) + dur) },
      ])
    } else {
      const orig = liveAnnotationsRef.current.find((a) => a.id === ref.id)
      if (!orig) return
      setLiveAnnotations((prev) => [
        ...prev,
        {
          ...orig,
          id: newId,
          normX: shiftNorm(orig.normX),
          normY: shiftNorm(orig.normY),
          tailNormX: orig.tailNormX !== undefined ? shiftNorm(orig.tailNormX) : undefined,
          tailNormY: orig.tailNormY !== undefined ? shiftNorm(orig.tailNormY) : undefined,
          points: orig.points?.map((p) => ({
            normX: shiftNorm(p.normX),
            normY: shiftNorm(p.normY),
          })),
        },
      ])
    }
    setSelectedOverlay({ kind: ref.kind, id: newId })
  }, [])

  // Stable memoized callbacks for EditorSidebar & TimelineScrubber (prevents unnecessary re-renders)
  const handleUpdateBlurRegion = useCallback(
    (next: BlurRegion) =>
      setBlurRegions((prev) => prev.map((b) => (b.id === next.id ? next : b))),
    []
  )
  const handleRemoveBlurRegion = useCallback((id: string) => {
    if (blurAutoDetectAbortRef.current?.blurId === id) {
      blurAutoDetectAbortRef.current.controller.abort()
      blurAutoDetectAbortRef.current = null
      setAutoDetectingBlurId(null)
    }
    setBlurRegions((prev) => prev.filter((b) => b.id !== id))
    setSelectedOverlay((cur) => (cur?.kind === 'blur' && cur?.id === id ? null : cur))
  }, [])
  const handleClearBlurRegions = useCallback(() => {
    if (blurAutoDetectAbortRef.current) {
      blurAutoDetectAbortRef.current.controller.abort()
      blurAutoDetectAbortRef.current = null
      setAutoDetectingBlurId(null)
    }
    setBlurRegions([])
    setSelectedOverlay((cur) => (cur?.kind === 'blur' ? null : cur))
  }, [])

  const handleAutoDetectBlurRange = useCallback(
    async (blurId: string) => {
      const targetBlur = blurRegionsRef.current.find((b) => b.id === blurId)
      const srcUrl = videoUrlRef.current
      if (!targetBlur || !srcUrl) return

      if (blurAutoDetectAbortRef.current) {
        blurAutoDetectAbortRef.current.controller.abort()
      }
      const controller = new AbortController()
      blurAutoDetectAbortRef.current = { blurId, controller }
      setAutoDetectingBlurId(blurId)
      setAutoDetectProgressPct(0)
      setAutoDetectConfirmedBlurId((cur) => (cur === blurId ? null : cur))

      const curPlayhead = currentTimeMsRef.current
      const anchorTimelineMs =
        curPlayhead >= targetBlur.startMs && curPlayhead <= targetBlur.endMs
          ? curPlayhead
          : (targetBlur.startMs + targetBlur.endMs) * 0.5

      try {
        const result = await autoDetectBlurRange({
          videoUrl: srcUrl,
          region: {
            normX: targetBlur.normX,
            normY: targetBlur.normY,
            normW: targetBlur.normW,
            normH: targetBlur.normH,
          },
          anchorTimelineMs,
          timelineDurationMs: totalTimelineDurationMsRef.current,
          sourceDurationMs: durationMsRef.current,
          freezeFrames: freezeFramesRef.current,
          signal: controller.signal,
          onProgress: ({ pct }) => {
            if (!controller.signal.aborted) {
              setAutoDetectProgressPct(pct)
            }
          },
        })

        if (controller.signal.aborted) return
        if (!blurRegionsRef.current.some((b) => b.id === blurId)) return

        handleUpdateOverlayTiming({ kind: 'blur', id: blurId }, result.startMs, result.endMs, true)
        setAutoDetectConfirmedBlurId(blurId)
        if (autoDetectNoticeTimerRef.current !== null) {
          window.clearTimeout(autoDetectNoticeTimerRef.current)
        }
        autoDetectNoticeTimerRef.current = window.setTimeout(() => {
          setAutoDetectConfirmedBlurId((cur) => (cur === blurId ? null : cur))
          autoDetectNoticeTimerRef.current = null
        }, 2200)
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          console.warn('[Editor] Blur range auto-detection failed:', err)
        }
      } finally {
        if (blurAutoDetectAbortRef.current?.controller === controller) {
          blurAutoDetectAbortRef.current = null
          setAutoDetectingBlurId(null)
          setAutoDetectProgressPct(0)
        }
      }
    },
    [handleUpdateOverlayTiming]
  )
  const handleUpdateSpotlightRegion = useCallback(
    (next: SpotlightRegion) =>
      setSpotlightRegions((prev) => prev.map((s) => (s.id === next.id ? next : s))),
    []
  )
  const handleRemoveSpotlightRegion = useCallback((id: string) => {
    setSpotlightRegions((prev) => prev.filter((s) => s.id !== id))
    setSelectedOverlay((cur) => (cur?.kind === 'spotlight' && cur?.id === id ? null : cur))
  }, [])
  const handleClearSpotlightRegions = useCallback(() => {
    setSpotlightRegions([])
    setSelectedOverlay((cur) => (cur?.kind === 'spotlight' ? null : cur))
  }, [])
  const handleToggleSpotlightToolCb = useCallback(() => {
    setSpotlightToolActive((v) => !v)
    setBlurToolActive(false)
    setDraftBlurRect(null)
    setCalloutToolKind(null)
    setDraftCallout(null)
  }, [])
  const handleToggleBlurToolCb = useCallback(() => {
    setBlurToolActive((v) => !v)
    setSpotlightToolActive(false)
    setDraftSpotlightRect(null)
    setCalloutToolKind(null)
    setDraftCallout(null)
  }, [])
  const handleSelectCalloutToolCb = useCallback((kind: CalloutKind | null) => {
    setCalloutToolKind(kind)
    setBlurToolActive(false)
    setDraftBlurRect(null)
    setSpotlightToolActive(false)
    setDraftSpotlightRect(null)
  }, [])
  const handleStartCalloutFromTimeline = useCallback((kind: CalloutKind) => {
    setCalloutToolKind((prev) => (prev === kind ? null : kind))
    setBlurToolActive(false)
    setDraftBlurRect(null)
    setSpotlightToolActive(false)
    setDraftSpotlightRect(null)
  }, [])
  const handleUpdateCalloutItem = useCallback(
    (next: CanvasCallout) =>
      setCallouts((prev) => prev.map((c) => (c.id === next.id ? next : c))),
    []
  )
  const handleRemoveCalloutItem = useCallback((id: string) => {
    setCallouts((prev) => prev.filter((c) => c.id !== id))
    setSelectedOverlay((cur) => (cur?.kind === 'callout' && cur?.id === id ? null : cur))
  }, [])
  const handleClearCalloutsAll = useCallback(() => {
    setCallouts([])
    setSelectedOverlay((cur) => (cur?.kind === 'callout' ? null : cur))
  }, [])
  const handleUpdateLiveAnnItem = useCallback(
    (next: LiveAnnotation) =>
      setLiveAnnotations((prev) => prev.map((a) => (a.id === next.id ? next : a))),
    []
  )
  const handleRemoveLiveAnnItem = useCallback((id: string) => {
    setLiveAnnotations((prev) => prev.filter((a) => a.id !== id))
    setSelectedOverlay((cur) => (cur?.kind === 'live' && cur?.id === id ? null : cur))
  }, [])
  const handleClearCaptionsAll = useCallback(() => {
    setCaptions([])
    setSelectedCaptionId(null)
  }, [])
  const handleToggleMobileSafeZoneCb = useCallback(
    () => setShowMobileSafeZone((v) => !v),
    []
  )
  const handleToggleSilenceRemovalCb = useCallback(() => {
    const next = !effectiveSilenceRemoved
    setSilenceRemoved(next)
    if (next) {
      setSettings((prev) => {
        const adv = normalizeAdvancedEnabled(prev.advancedEnabled)
        if (adv.audio) return prev
        return { ...prev, advancedEnabled: { ...adv, audio: true } }
      })
    }
  }, [effectiveSilenceRemoved, setSettings])
  const handleChangeClickZoomDurationMsCb = useCallback(
    (durMs: number) => {
      setSettings((prev) => ({ ...prev, clickZoomDurationMs: durMs }))
    },
    [setSettings]
  )
  const handleUpdateMusicFromSidebar = useCallback(
    (next: BackgroundMusicConfig) => handleUpdateMusicConfig(next),
    [handleUpdateMusicConfig]
  )

  const timelineOverlays = useMemo<OverlayTimelineItem[]>(() => {
    const dur = Math.max(1000, totalTimelineDurationMs)
    const items: OverlayTimelineItem[] = []
    blurRegions.forEach((b, idx) => {
      items.push({
        kind: 'blur',
        id: b.id,
        label: `Blur #${idx + 1}`,
        subType: 'blur',
        color: '#818CF8',
        startMs: b.startMs,
        endMs: b.endMs,
      })
    })
    spotlightRegions.forEach((s, idx) => {
      items.push({
        kind: 'spotlight',
        id: s.id,
        label: `Spotlight #${idx + 1}`,
        subType: s.shape,
        color: '#F59E0B',
        startMs: s.startMs,
        endMs: s.endMs,
      })
    })
    callouts.forEach((c) => {
      const base =
        c.kind === 'arrow'
          ? 'Arrow'
          : c.kind === 'ring'
          ? 'Ring'
          : c.text?.trim()
          ? `Badge · ${c.text.trim()}`
          : 'Badge'
      items.push({
        kind: 'callout',
        id: c.id,
        label: base,
        subType: c.kind,
        color: c.color || '#38BDF8',
        startMs: c.startMs,
        endMs: c.endMs,
      })
    })
    liveAnnotations.forEach((a) => {
      const lbl =
        a.tool === 'pen'
          ? 'Pen'
          : a.tool === 'highlighter'
          ? 'Highlight'
          : a.tool === 'circle'
          ? 'Circle'
          : a.tool === 'arrow'
          ? 'Live Arrow'
          : a.tool === 'box'
          ? 'Box'
          : `Step #${a.stepNumber ?? 1}`
      items.push({
        kind: 'live',
        id: a.id,
        label: lbl,
        subType: a.tool,
        color: a.color || '#22D3EE',
        startMs: a.startTime,
        endMs: a.endTime ?? Math.min(dur, a.startTime + 3000),
      })
    })
    fullCamSegments.forEach((f) => {
      items.push({
        kind: 'fullcam',
        id: f.id,
        label: 'Full Cam',
        subType: 'fullcam',
        color: '#3B82F6',
        startMs: f.startTime,
        endMs: f.endTime,
      })
    })
    return items.sort((a, b) => a.startMs - b.startMs)
  }, [blurRegions, spotlightRegions, callouts, liveAnnotations, fullCamSegments, totalTimelineDurationMs])

  const handleDeleteCaption = useCallback((id: string) => {
    setCaptions((prev) => prev.filter((c) => c.id !== id))
    setSelectedCaptionId((cur) => (cur === id ? null : cur))
  }, [])

  // Spacebar play/pause, S split at playhead, Delete/Backspace selected item, Ctrl+Z / Ctrl+Shift+Z Undo/Redo, Esc exit tools
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setClipsMenuOpen(false)
        setAspectPopoverOpen(false)
        setInlineBadgeEdit(null)
        if (blurToolRef.current) {
          setBlurToolActive(false)
          setDraftBlurRect(null)
          blurDragStartRef.current = null
          return
        }
        if (spotlightToolRef.current) {
          setSpotlightToolActive(false)
          setDraftSpotlightRect(null)
          spotlightDragStartRef.current = null
          return
        }
        if (calloutToolRef.current) {
          setCalloutToolKind(null)
          setDraftCallout(null)
          calloutDragStartRef.current = null
          return
        }
        if (selectedOverlayRef.current) {
          setSelectedOverlay(null)
          return
        }
        if (stageModeRef.current === 'crop') {
          setStageMode('auto')
          return
        }
      }

      const targetEl = e.target as HTMLElement | null
      const inField =
        targetEl instanceof HTMLInputElement ||
        targetEl instanceof HTMLTextAreaElement ||
        targetEl instanceof HTMLSelectElement ||
        Boolean(targetEl?.isContentEditable)
      if (inField) return

      const hasModalOpen =
        exportStateStatusRef.current !== 'idle' ||
        inlineBadgeEditRef.current !== null ||
        Boolean(document.querySelector('[role="dialog"], .fixed.inset-0.z-50'))

      if (e.code === 'Enter' && stageModeRef.current === 'crop') {
        e.preventDefault()
        const committed = normalizeSourceCrop(draftCropRef.current)
        setDesktopSettings((d) => ({ ...d, crop: committed }))
        setMobileSettings((m) => ({ ...m, crop: committed }))
        setStageMode('auto')
        return
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !hasModalOpen &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        if (selectedOverlayRef.current) {
          e.preventDefault()
          handleDeleteOverlay(selectedOverlayRef.current)
          requestAnimationFrame(() => drawStaticFrame())
          return
        }
        if (selectedCaptionIdRef.current) {
          e.preventDefault()
          handleDeleteCaption(selectedCaptionIdRef.current)
          setSelectedCaptionId(null)
          requestAnimationFrame(() => drawStaticFrame())
          return
        }
        if (timelineDeleteActionRef.current?.()) {
          e.preventDefault()
          requestAnimationFrame(() => drawStaticFrame())
          return
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !hasModalOpen && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) handleRedo()
        else handleUndo()
        return
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        !hasModalOpen &&
        e.key.toLowerCase() === 'y'
      ) {
        e.preventDefault()
        handleRedo()
        return
      }

      if (e.code === 'KeyS' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        handleSplitAtPlayhead(currentTimeMsRef.current)
        return
      }

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault()
        const stepMs = e.shiftKey ? 5000 : 1000
        const delta = e.code === 'ArrowLeft' ? -stepMs : stepMs
        handleSeek(currentTimeMsRef.current + delta)
        return
      }

      if (e.code === 'Space') {
        e.preventDefault()
        handleTogglePlay()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    handleTogglePlay,
    handleSeek,
    handleSplitAtPlayhead,
    handleUndo,
    handleRedo,
    handleDeleteOverlay,
    handleDeleteCaption,
    drawStaticFrame,
  ])

  const handleRegisterTimelineDeleteAction = useCallback(
    (fn: (() => boolean) | null) => {
      timelineDeleteActionRef.current = fn
    },
    []
  )

  const handleAutoTranscribe = useCallback(
    async (opts?: { model?: 'whisper-large-v3-turbo' | 'whisper-large-v3'; language?: string }) => {
      if (transcribing || !videoPath) return
      setTranscribing(true)
      setTranscribeProgress({ pct: 6, stage: 'Extracting audio...' })
      setTranscribeStatus(null)
      const offProg = window.electronAPI?.onTranscribeProgress?.((p) => {
        setTranscribeProgress(p)
      })
      try {
        const res = await window.electronAPI.runGroqTranscribe({
          filePath: videoPath,
          model: opts?.model,
          language: opts?.language,
        })
        if (res?.ok && Array.isArray(res.segments) && res.segments.length > 0) {
          const mapped: CaptionSegment[] = res.segments.map((seg, idx) => {
            const startTime = Math.max(0, Math.round((seg.start || 0) * 1000))
            const endTime = Math.max(startTime + 220, Math.round((seg.end || seg.start + 1) * 1000))
            const text = (seg.text || '').trim()
            return {
              id: seg.id || `cap-groq-${Date.now()}-${idx}`,
              startTime,
              endTime,
              text,
              words: rebuildWordsFromText(text, startTime, endTime),
            }
          })
          setCaptions(mapped)
          setSelectedCaptionId(mapped[0].id)
          setSettings((prev) => ({ ...prev, captionsEnabled: true }))
          const langTag = res.language ? ` (${res.language.toUpperCase()})` : ''
          setTranscribeStatus(`Transcribed ${mapped.length} synced captions${langTag}.`)
        } else if (res?.ok) {
          setTranscribeStatus('No speech segments detected in this recording.')
        } else {
          setTranscribeStatus(`Error: ${res?.error || 'Transcription failed.'}`)
        }
      } catch (err) {
        setTranscribeStatus(
          `Error: ${err instanceof Error ? err.message : 'Could not reach Groq Whisper API.'}`
        )
      } finally {
        offProg?.()
        setTranscribing(false)
      }
    },
    [transcribing, videoPath, setSettings]
  )

  const handleImportSrt = useCallback(
    (srtText: string) => {
      const parsed = parseSrtToCaptions(srtText)
      if (parsed.length > 0) {
        setCaptions(parsed)
        setSelectedCaptionId(parsed[0].id)
        setSettings((prev) => ({ ...prev, captionsEnabled: true }))
        setTranscribeStatus(`Imported ${parsed.length} captions from subtitle file.`)
      } else {
        setTranscribeStatus('No valid .srt / .vtt entries found in file.')
      }
    },
    [setSettings]
  )

  const handleSyncPastedScript = useCallback(
    (scriptText: string) => {
      const synced = distributeScriptAcrossSpeech(
        scriptText,
        rmsWindowsRef.current,
        50,
        durationMsRef.current
      )
      if (synced.length > 0) {
        setCaptions(synced)
        setSelectedCaptionId(synced[0].id)
        setSettings((prev) => ({ ...prev, captionsEnabled: true }))
        setTranscribeStatus(`Synced ${synced.length} script phrases to speech energy.`)
      }
    },
    [setSettings]
  )

  const handleUpdateCaption = useCallback((next: CaptionSegment, commit = true) => {
    suppressUndoSnapshotRef.current = !commit
    setCaptions((prev) => prev.map((c) => (c.id === next.id ? next : c)))
    if (commit) setCommitDragTick((t) => t + 1)
  }, [])

  const draftCropRef = useRef<SourceCropInsets>(draftCrop)
  draftCropRef.current = draftCrop

  const enterCropMode = useCallback(() => {
    const video = videoRef.current
    const camVid = camVideoRef.current
    if (video && !video.paused) {
      video.pause()
      video.playbackRate = 1
    }
    if (camVid && !camVid.paused) {
      camVid.pause()
      camVid.playbackRate = 1
    }
    setIsPlaying(false)
    setAspectPopoverOpen(false)
    setDraftCrop(normalizeSourceCrop(settingsRef.current.crop))
    setStageMode('crop')
  }, [])

  const cancelCropMode = useCallback(() => {
    setStageMode('auto')
  }, [])

  const commitCropMode = useCallback(() => {
    const committed = normalizeSourceCrop(draftCropRef.current)
    setDesktopSettings((d) => ({ ...d, crop: committed }))
    setMobileSettings((m) => ({ ...m, crop: committed }))
    setStageMode('auto')
  }, [])

  const isCroppedActive = hasActiveSourceCrop(settings.crop)
  const isDrawingMode = blurToolActive || calloutToolKind !== null
  const api = window.electronAPI

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#000000] text-[#F5F5F7] animate-fade-in relative">
      {/* Top Header Bar (48px) */}
      <header className="theme-editor-chrome h-12 px-3 border-b border-white/[0.06] bg-[#000000] flex items-center justify-between gap-3 shrink-0 drag-region">
        {/* Left Navigation & Project Identity */}
        <div className="flex items-center gap-2 min-w-0 no-drag">
          <button
            type="button"
            onClick={onBack}
            title="Return to Library"
            className="h-8 px-2.5 rounded-lg hover:bg-white/[0.07] active:scale-[0.98] text-[12px] font-medium text-[#EBEBF5]/80 hover:text-white flex items-center gap-1.5 transition-all shrink-0"
          >
            <Home className="w-3.5 h-3.5 text-[#EBEBF5]/75" strokeWidth={1.75} />
            <span>Home</span>
          </button>

          <span className="text-white/20 text-xs select-none">/</span>

          {/* Inline-Editable Project Title */}
          {editingTitle ? (
            <input
              autoFocus
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={handleCommitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCommitTitle()
                if (e.key === 'Escape') setEditingTitle(false)
              }}
              className="h-7 px-2 rounded-lg bg-[#141416] border border-[#2580FF] text-[12.5px] font-medium text-white w-48 focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(projectTitle)
                setEditingTitle(true)
              }}
              title="Click to rename project"
              className="h-7 px-2 rounded-lg hover:bg-white/[0.06] text-[12.5px] font-medium text-white/90 truncate max-w-[200px] transition-colors text-left"
            >
              {projectTitle}
            </button>
          )}

          <div className="h-3.5 w-px bg-white/[0.08] mx-0.5 shrink-0" />

          {/* Clips Toggle Pill + Popover */}
          <div className="relative" ref={clipsMenuRef}>
            <button
              type="button"
              onClick={() => setClipsMenuOpen((v) => !v)}
              className={`h-7 px-2.5 rounded-lg border text-[11.5px] font-medium flex items-center gap-1.5 transition-all ${
                clipsMenuOpen
                  ? 'bg-[#163159] border-[#3B82F6]/60 text-[#60A5FA]'
                  : 'bg-[#141416] hover:bg-[#1C1C20] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5 text-[#3B82F6]" strokeWidth={1.75} />
              <span>Clips</span>
              <span className="font-mono text-[10px] text-[#EBEBF5]/50">
                {splitPointsMs.length + 1}
              </span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {clipsMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-72 rounded-2xl bg-[#141416] border border-white/[0.1] shadow-2xl p-2 z-50">
                <div className="flex items-center justify-between px-2 py-1.5 border-b border-white/[0.06] mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                    Project Recordings
                  </span>
                  {onNewRecording && (
                    <button
                      type="button"
                      onClick={() => {
                        setClipsMenuOpen(false)
                        onNewRecording()
                      }}
                      className="text-[11px] font-medium text-[#3B82F6] hover:text-[#60A5FA] flex items-center gap-1"
                    >
                      <Video className="w-3 h-3" />
                      Record New
                    </button>
                  )}
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1">
                  {availableClips.length === 0 ? (
                    <div className="px-2.5 py-3 text-[11.5px] text-[#EBEBF5]/50 text-center">
                      No other clips found
                    </div>
                  ) : (
                    availableClips.map((clip) => {
                      const active = clip.videoPath === videoPath
                      const title =
                        clip.displayTitle ?? clip.name.replace(/\.(webm|mp4)$/i, '')
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => {
                            setClipsMenuOpen(false)
                            if (!active && onSwitchSession) {
                              onSwitchSession(clip.videoPath, clip.eventsPath)
                            }
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-[#163159] text-white'
                              : 'hover:bg-white/[0.06] text-[#EBEBF5]/85'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium truncate">{title}</div>
                            <div className="text-[10px] font-mono text-[#EBEBF5]/45">
                              {Math.max(1, Math.round((clip.durationMs || 0) / 1000))}s
                              {clip.hasWebcam ? ' · Cam' : ''}
                            </div>
                          </div>
                          {active && <Check className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Action Group: Undo/Redo, Command Palette, Zoom Badge, Export CTA, Window Controls */}
        <div className="flex items-center gap-1.5 shrink-0 no-drag">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="w-7 h-7 rounded-full bg-[#141416] hover:bg-[#1E1E22] disabled:opacity-30 border border-white/[0.07] text-[#EBEBF5]/85 hover:text-white flex items-center justify-center transition-all"
          >
            <Undo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            className="w-7 h-7 rounded-full bg-[#141416] hover:bg-[#1E1E22] disabled:opacity-30 border border-white/[0.07] text-[#EBEBF5]/85 hover:text-white flex items-center justify-center transition-all"
          >
            <Redo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>

          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Command Palette (Ctrl+K)"
              className="w-7 h-7 rounded-full bg-[#141416] hover:bg-[#1E1E22] border border-white/[0.07] text-[#EBEBF5]/75 hover:text-white flex items-center justify-center transition-all"
            >
              <Search className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}

          <span
            ref={zoomBadgeRef}
            data-zoomed={activeZoomDisplay > 1.03 ? 'true' : 'false'}
            className={`text-[11px] font-mono tabular-nums px-2 py-1 rounded-lg border transition-colors ${
              activeZoomDisplay > 1.03
                ? 'bg-[#163159] text-[#60A5FA] border-[#3B82F6]/45'
                : 'bg-[#141416] text-[#EBEBF5]/55 border-white/[0.07]'
            }`}
            title="Live camera zoom factor"
          >
            {activeZoomDisplay.toFixed(2)}x
          </span>

          <button
            type="button"
            onClick={openExportConfig}
            disabled={
              loading ||
              !!loadError ||
              exportState.status === 'rendering' ||
              exportState.status === 'finalizing'
            }
            className="h-8 px-4 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] active:scale-[0.98] disabled:opacity-40 text-white text-[12px] font-medium flex items-center gap-1.5 shadow-[0_2px_12px_rgba(37,128,255,0.35)] transition-all ml-1"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.85} />
            <span>Export</span>
          </button>

          <div className="h-3.5 w-px bg-white/[0.08] mx-1" />

          <button
            type="button"
            onClick={() => api?.minimize?.()}
            title="Minimize"
            className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white flex items-center justify-center transition-colors"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => api?.maximize?.()}
            title="Maximize"
            className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white flex items-center justify-center transition-colors"
          >
            <Square className="w-3 h-3" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => api?.close?.()}
            title="Close"
            className="w-7 h-7 rounded-lg hover:bg-[#FF453A]/85 text-[#EBEBF5]/55 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </header>

      {/* Main Editor Workspace: Left Icon Rail + Floating Inspector Card | Canvas Stage + Bottom Filmstrip Timeline */}
      <div className="flex-1 flex min-h-0 overflow-hidden bg-[#000000]">
        <EditorSidebar
          settings={settings}
          onChange={setSettings}
          clickCount={clicks.length}
          segmentCount={segments.length}
          keystrokeCount={keystrokes.length}
          hasWebcam={hasWebcam}
          nativeCursorHidden={telemetry?.nativeCursorHidden ?? false}
          onRegenerateSmartZooms={handleRegenerateSmartZooms}
          onSelectWebcamPreset={handleSelectWebcamPreset}
          fullCamCount={fullCamSegments.length}
          onAddFullCamAtPlayhead={handleSidebarAddFullCam}
          blurRegions={blurRegions}
          onUpdateBlur={handleUpdateBlurRegion}
          onRemoveBlur={handleRemoveBlurRegion}
          onClearBlurs={handleClearBlurRegions}
          spotlightRegions={spotlightRegions}
          onUpdateSpotlight={handleUpdateSpotlightRegion}
          onRemoveSpotlight={handleRemoveSpotlightRegion}
          onClearSpotlights={handleClearSpotlightRegions}
          spotlightToolActive={spotlightToolActive}
          onToggleSpotlightTool={handleToggleSpotlightToolCb}
          musicConfig={musicConfig}
          musicLoading={musicLoading}
          onSelectBuiltInMusic={handleSelectBuiltInMusic}
          onImportMusicFile={handleImportMusicFile}
          onUpdateMusicConfig={handleUpdateMusicFromSidebar}
          onRemoveMusic={handleRemoveMusic}
          callouts={callouts}
          onUpdateCallout={handleUpdateCalloutItem}
          onRemoveCallout={handleRemoveCalloutItem}
          onClearCallouts={handleClearCalloutsAll}
          liveAnnotations={liveAnnotations}
          onUpdateLiveAnnotation={handleUpdateLiveAnnItem}
          onRemoveLiveAnnotation={handleRemoveLiveAnnItem}
          selectedOverlay={selectedOverlay}
          onSelectOverlay={setSelectedOverlay}
          onDuplicateOverlay={handleDuplicateOverlay}
          captions={captions}
          selectedCaptionId={selectedCaptionId}
          onSelectCaption={setSelectedCaptionId}
          onUpdateCaption={handleUpdateCaption}
          onDeleteCaption={handleDeleteCaption}
          onClearCaptions={handleClearCaptionsAll}
          onSeekToMs={handleSeek}
          onAutoTranscribe={handleAutoTranscribe}
          transcribing={transcribing}
          transcribeProgress={transcribeProgress}
          transcribeStatus={transcribeStatus}
          onImportSrt={handleImportSrt}
          onSyncPastedScript={handleSyncPastedScript}
          showMobileSafeZone={showMobileSafeZone}
          onToggleMobileSafeZone={handleToggleMobileSafeZoneCb}
          focusTabRequest={focusTabRequest}
          silenceCount={detectedSilences.length}
          silenceRemoved={silenceRemoved}
          onToggleSilenceRemoval={handleToggleSilenceRemovalCb}
          blurToolActive={blurToolActive}
          onToggleBlurTool={handleToggleBlurToolCb}
          calloutToolKind={calloutToolKind}
          onSelectCalloutTool={handleSelectCalloutToolCb}
          onOpenSettings={onOpenSettings}
        />

        {/* Right Stack: Canvas Stage + Bottom Filmstrip Timeline */}
        <div className="theme-editor-stage flex-1 flex flex-col min-w-0 min-h-0 bg-[#000000]">
          {/* Canvas Stage */}
          <div className="theme-editor-stage flex-1 flex flex-col min-h-0 px-4 pt-2.5 pb-3 gap-2.5 bg-[#000000] relative">
            {/* Centered Floating Auto ⌄ | Crop Bar + Mobile Mode Pill + Aspect Ratio & Social Popover */}
            <div className="flex items-center justify-center gap-2 shrink-0 relative z-20" ref={stageBarRef}>
              <div className="inline-flex items-center p-1 rounded-xl bg-[#141416] border border-white/[0.08] shadow-lg relative">
                <button
                  type="button"
                  onClick={() => setAspectPopoverOpen((v) => !v)}
                  title="Aspect Ratio & Social Presets"
                  className={`px-3 py-1 rounded-lg text-[11.5px] font-medium flex items-center gap-1.5 transition-all ${
                    aspectPopoverOpen || stageMode === 'auto'
                      ? 'bg-[#163159] text-[#60A5FA] shadow-sm'
                      : 'text-[#EBEBF5]/70 hover:text-white'
                  }`}
                >
                  <span>{canvasDims.label}</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${aspectPopoverOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                <div className="w-px h-4 bg-white/[0.08] mx-0.5" />

                <button
                  type="button"
                  onClick={() => {
                    if (stageMode === 'crop') cancelCropMode()
                    else enterCropMode()
                  }}
                  title={isCroppedActive ? 'Edit Source Crop (Active)' : 'Crop Source Video'}
                  className={`px-3 py-1 rounded-lg text-[11.5px] font-medium flex items-center gap-1.5 transition-all ${
                    stageMode === 'crop' && !aspectPopoverOpen
                      ? 'bg-[#163159] text-[#60A5FA] shadow-sm'
                      : isCroppedActive
                      ? 'bg-[#163159]/55 text-[#60A5FA] hover:bg-[#163159]/80'
                      : 'text-[#EBEBF5]/55 hover:text-white'
                  }`}
                >
                  <Crop className="w-3 h-3 text-[#3B82F6]" />
                  <span>Crop</span>
                  {isCroppedActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2580FF]" />
                  )}
                </button>

                {/* Scrollable Visual Aspect Ratio & Social Presets Popover */}
                {aspectPopoverOpen && (
                  <AspectRatioPopover
                    activeMode={settings.aspectRatio}
                    width={canvasDims.width}
                    height={canvasDims.height}
                    sourceDims={videoDims}
                    onSelectPreset={(mode) => {
                      switchAspectRatio(mode)
                      setStageMode('auto')
                      setAspectPopoverOpen(false)
                    }}
                    onCommitCustomDimensions={(w, h) => {
                      switchAspectRatio('custom', { w, h })
                    }}
                  />
                )}
              </div>

              {isMobileMode && (
                <button
                  type="button"
                  onClick={() =>
                    setFocusTabRequest((prev) => ({ tab: 'mobile', nonce: (prev?.nonce ?? 0) + 1 }))
                  }
                  title="Open Mobile Studio & Captions Inspector"
                  className="h-8 px-2.5 rounded-full bg-[#163159]/90 hover:bg-[#1D4073] border border-[#3B82F6]/45 text-[#60A5FA] text-[11px] font-semibold flex items-center gap-1.5 shadow-lg transition-all"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile Mode</span>
                </button>
              )}
            </div>

            {blurToolActive && (
              <div className="flex items-center justify-between px-3.5 py-1.5 rounded-xl bg-[#163159]/75 border border-[#3B82F6]/45 text-xs text-[#F5F5F7] shrink-0">
                <span>
                  <strong>Privacy Blur:</strong> Drag over sensitive areas on the video (stays locked during zoom).
                </span>
                <button
                  onClick={() => setBlurToolActive(false)}
                  className="px-2.5 py-0.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-white font-medium text-[11px]"
                >
                  Done (Esc)
                </button>
              </div>
            )}

            {spotlightToolActive && (
              <div className="flex items-center justify-between px-3.5 py-1.5 rounded-xl bg-[#78350F]/65 border border-[#F59E0B]/45 text-xs text-[#FEF3C7] shrink-0">
                <span>
                  <strong>Spotlight Focus:</strong> Drag a bright cutout over any area (smooth dim outside).
                </span>
                <button
                  onClick={() => setSpotlightToolActive(false)}
                  className="px-2.5 py-0.5 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] text-black font-semibold text-[11px]"
                >
                  Done (Esc)
                </button>
              </div>
            )}

            {calloutToolKind && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-1.5 rounded-xl bg-[#163159]/75 border border-[#3B82F6]/45 text-xs text-[#F5F5F7] shrink-0 flex-wrap">
                <span>
                  <strong>
                    {calloutToolKind === 'arrow'
                      ? 'Arrow Callout: Drag from tail to target'
                      : calloutToolKind === 'ring'
                      ? 'Highlight Ring: Click target area'
                      : 'Text Badge: Click anchor point'}
                  </strong>{' '}
                  <span className="text-[#EBEBF5]/60">(3s, zoom-locked)</span>
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={calloutText}
                    maxLength={28}
                    onChange={(e) => setCalloutText(e.target.value)}
                    placeholder="Optional label…"
                    className="bg-[#0D0D0F] border border-white/15 rounded-lg px-2 py-0.5 text-[11px] text-white w-32 focus:outline-none focus:border-[#2580FF]"
                  />
                  <div className="flex items-center gap-1">
                    {CALLOUT_COLOR_PRESETS.map((col) => (
                      <button
                        key={col}
                        onClick={() => setCalloutColor(col)}
                        className={`w-4 h-4 rounded-full border transition-transform ${
                          calloutColor === col ? 'border-white scale-110' : 'border-white/20'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                  <button
                    onClick={() => setCalloutToolKind(null)}
                    className="px-2.5 py-0.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-white font-medium text-[11px]"
                  >
                    Done (Esc)
                  </button>
                </div>
              </div>
            )}

            {/* Dynamic Aspect-Ratio Canvas Viewport */}
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
              {loading ? (
                <div className="flex flex-col items-center gap-3 text-[#EBEBF5]/55">
                  <svg className="w-7 h-7 animate-spin text-[#2580FF]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span className="text-xs">Loading studio session…</span>
                </div>
              ) : loadError ? (
                <div className="apple-inset-group p-5 border-[#FF453A]/35 text-center max-w-md">
                  <p className="text-sm font-semibold text-[#FF453A]">Could not load recording</p>
                  <p className="text-xs text-[#EBEBF5]/55 mt-1">{loadError}</p>
                </div>
              ) : stageMode === 'crop' ? (
                <VideoCropOverlay
                  sourceVideo={videoRef.current}
                  videoDims={videoDims}
                  crop={draftCrop}
                  currentTimeMs={currentTimeMs}
                  onChangeCrop={setDraftCrop}
                  onReset={() => setDraftCrop({ ...DEFAULT_SOURCE_CROP })}
                  onCancel={cancelCropMode}
                  onDone={commitCropMode}
                />
              ) : (
                <div className="relative w-full h-full flex items-center justify-center">
                  <canvas
                    ref={canvasRef}
                    width={canvasDims.width}
                    height={canvasDims.height}
                    onClick={() => {
                      if (canvasClickBlockedRef.current) {
                        canvasClickBlockedRef.current = false
                        return
                      }
                      if (!isDrawingMode) handleTogglePlay()
                    }}
                    onDoubleClick={handleCanvasDoubleClick}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    onPointerLeave={() => {
                      if (hoveringWebcamBubble) setHoveringWebcamBubble(false)
                    }}
                    style={{
                      aspectRatio: `${canvasDims.width} / ${canvasDims.height}`,
                    }}
                    className={`max-w-full max-h-full w-auto h-auto object-contain rounded-xl shadow-2xl shadow-black/90 border border-white/[0.08] bg-black ${
                      isDrawingMode
                        ? 'cursor-crosshair ring-2 ring-[#2580FF]/70'
                        : isDraggingWebcam
                        ? 'cursor-grabbing'
                        : hoveringWebcamBubble
                        ? 'cursor-grab'
                        : 'cursor-pointer'
                    }`}
                  />
                  {inlineBadgeEdit && (
                    <input
                      autoFocus
                      type="text"
                      maxLength={32}
                      value={inlineBadgeEdit.text}
                      onChange={(e) =>
                        setInlineBadgeEdit((prev) =>
                          prev ? { ...prev, text: e.target.value } : null
                        )
                      }
                      onBlur={() => {
                        setCallouts((prev) =>
                          prev.map((c) =>
                            c.id === inlineBadgeEdit.id ? { ...c, text: inlineBadgeEdit.text } : c
                          )
                        )
                        setInlineBadgeEdit(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setCallouts((prev) =>
                            prev.map((c) =>
                              c.id === inlineBadgeEdit.id
                                ? { ...c, text: inlineBadgeEdit.text }
                                : c
                            )
                          )
                          setInlineBadgeEdit(null)
                        } else if (e.key === 'Escape') {
                          setInlineBadgeEdit(null)
                        }
                      }}
                      style={{
                        left: `${inlineBadgeEdit.leftPct}%`,
                        top: `${inlineBadgeEdit.topPct}%`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-30 px-3 py-1 rounded-xl bg-[#0D0D0F]/95 border-2 border-[#2580FF] text-xs font-semibold text-white shadow-2xl w-44 text-center focus:outline-none"
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          <TimelineScrubber
            isPlaying={isPlaying}
            currentTimeMs={currentTimeMs}
            durationMs={totalTimelineDurationMs}
            sourceDurationMs={durationMs}
            editedDurationMs={editedTimeline.editedDurationMs}
            clicks={clicks}
            keystrokes={keystrokes}
            markers={markers}
            segments={segments}
            autoZoomEnabled={effectiveSettings.autoZoom && effectiveSettings.autoZoomOnClicks}
            connectZooms={effectiveSettings.connectZooms}
            globalZoomStrength={effectiveSettings.zoomStrength}
            clickZoomDurationMs={effectiveSettings.clickZoomDurationMs}
            onChangeClickZoomDurationMs={handleChangeClickZoomDurationMsCb}
            onRegenerateSmartZooms={handleRegenerateSmartZooms}
            rmsWindows={rmsWindows}
            splitPointsMs={splitPointsMs}
            cuts={allCuts}
            silenceCount={detectedSilences.length}
            silenceRemoved={effectiveSilenceRemoved}
            speedRanges={speedRanges}
            freezeFrames={freezeFrames}
            onAddFreezeFrame={handleAddFreezeFrame}
            onUpdateFreezeFrame={handleUpdateFreezeFrame}
            onDeleteFreezeFrame={handleDeleteFreezeFrame}
            musicConfig={musicConfig}
            onUpdateMusicConfig={handleUpdateMusicConfig}
            onRemoveMusic={handleRemoveMusic}
            onRegisterDeleteAction={handleRegisterTimelineDeleteAction}
            subscribePlayhead={subscribePlayhead}
            selection={selection}
            overlays={timelineOverlays}
            selectedOverlay={selectedOverlay}
            onSelectOverlay={setSelectedOverlay}
            onUpdateOverlayTiming={handleUpdateOverlayTiming}
            onDeleteOverlay={handleDeleteOverlay}
            autoDetectingBlurId={autoDetectingBlurId}
            autoDetectProgressPct={autoDetectProgressPct}
            autoDetectConfirmedBlurId={autoDetectConfirmedBlurId}
            onAutoDetectBlurRange={handleAutoDetectBlurRange}
            onCancelAutoDetectBlur={handleCancelAutoDetectBlur}
            captions={captions}
            selectedCaptionId={selectedCaptionId}
            onSelectCaption={setSelectedCaptionId}
            onUpdateCaption={handleUpdateCaption}
            onDeleteCaption={handleDeleteCaption}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onSelectionChange={setSelection}
            onToggleSilenceRemoval={handleToggleSilenceRemovalCb}
            onApplySpeed={handleApplySpeed}
            onCutSelection={handleCutSelection}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onCutClip={handleCutClip}
            onRestoreClip={handleRestoreClip}
            onUpdateZoomSegment={handleUpdateZoomSegment}
            onDeleteZoomSegment={handleDeleteZoomSegment}
            onAddZoomAtPlayhead={handleAddZoomAtPlayhead}
            onClearEdits={handleClearEdits}
            onToggleBlurTool={handleToggleBlurToolCb}
            onToggleSpotlightTool={handleToggleSpotlightToolCb}
            onStartCallout={handleStartCalloutFromTimeline}
            onAddFullCamAtPlayhead={handleAddFullCamAtPlayhead}
            hasWebcam={hasWebcam}
            blurCount={blurRegions.length}
            spotlightCount={spotlightRegions.length}
            calloutCount={callouts.length}
          />
        </div>
      </div>

      {/* Subtle neutral Export Cancelled toast */}
      {exportCancelledToast && exportState.status === 'idle' && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-[#1C1C1E]/95 border border-white/12 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-xl flex items-center gap-2 text-xs font-medium text-[#EBEBF5]/90 animate-fade-in pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-[#FF9F0A] shrink-0" />
          <span>Export cancelled — No file was saved</span>
        </div>
      )}

      {/* macOS Export Configuration & Progress Sheet */}
      {exportState.status !== 'idle' && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="w-full max-w-md glass-elevated rounded-[16px] p-6 space-y-4">
            {exportState.status === 'configure' ? (
              <>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F5F5F7] tracking-[-0.01em]">
                      Export MP4
                    </h3>
                    <p className="text-[11px] text-[#EBEBF5]/50 mt-0.5">
                      Choose resolution, frame rate &amp; encoder
                    </p>
                  </div>
                  <button
                    onClick={() => setExportState({ status: 'idle' })}
                    className="w-7 h-7 rounded-[7px] hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white flex items-center justify-center transition-colors"
                  >
                    ✕
                  </button>
                </div>

                {/* Preset Picker */}
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: '1080p-60', title: '1080p 60fps', sub: 'Fluid Studio HD' },
                      { id: '4k-60', title: '4K 60fps', sub: 'Ultra HD Master' },
                      { id: 'shorts-hd', title: '9:16 Shorts HD', sub: '1080×1920 · 60fps' },
                      { id: '1080p-30', title: '1080p 30fps', sub: 'Fastest Balanced' },
                    ] as Array<{ id: ExportPresetId; title: string; sub: string }>
                  ).map((p) => {
                    const active = exportPreset === p.id
                    const est = estimateExportPresetMetrics(
                      p.id,
                      editedTimeline.editedDurationMs,
                      useGpuExport && gpuInfo.available
                    )
                    return (
                      <button
                        key={p.id}
                        onClick={() => setExportPreset(p.id)}
                        className={`p-3 rounded-[10px] border text-left active:scale-[0.98] transition-all ${
                          active
                            ? 'bg-[#0A84FF]/15 border-[#0A84FF] text-white'
                            : 'bg-[#1C1C1E] border-white/[0.07] text-[#EBEBF5]/85 hover:border-white/20'
                        }`}
                      >
                        <div className="text-[12px] font-semibold">{p.title}</div>
                        <div className="text-[11px] text-[#EBEBF5]/45 mt-0.5">{p.sub}</div>
                        <div
                          className={`text-[10px] font-mono tabular-nums mt-1.5 ${
                            active ? 'text-[#93C5FD]/85' : 'text-[#EBEBF5]/40'
                          }`}
                        >
                          {est.sizeText} · {est.timeText}
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* Hardware Acceleration Toggle */}
                <div className="flex items-center justify-between apple-inset-group px-3.5 py-2.5">
                  <div>
                    <div className="text-[12px] font-medium text-[#F5F5F7] flex items-center gap-2">
                      Hardware Acceleration
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          gpuInfo.available
                            ? 'bg-[#30D158]/15 text-[#30D158]'
                            : 'bg-[#2C2C2E] text-[#EBEBF5]/60'
                        }`}
                      >
                        {gpuInfo.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#EBEBF5]/45 mt-0.5">
                      {gpuInfo.available
                        ? 'Uses NVENC / QuickSync hardware H.264 encoder'
                        : 'Automatically uses CPU libx264 encoder'}
                    </p>
                  </div>
                  <button
                    role="switch"
                    aria-checked={useGpuExport}
                    onClick={() => setUseGpuExport((v) => !v)}
                    className={`toggle ${useGpuExport ? 'bg-[#0A84FF]' : 'bg-[#3A3A3C]'}`}
                  >
                    <span className={`toggle-thumb ${useGpuExport ? 'translate-x-4' : 'translate-x-0'}`} />
                  </button>
                </div>

                {/* Export Folder Location ("Save to" + Change...) */}
                <div className="flex items-center justify-between gap-2.5 apple-inset-group px-3.5 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#EBEBF5]/45">
                      Save to
                    </div>
                    <div
                      title={exportOutputDir || fallbackExportDir}
                      className="text-[11.5px] font-mono text-[#EBEBF5]/85 truncate mt-0.5"
                    >
                      {exportOutputDir || fallbackExportDir || 'Resolving folder…'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSelectExportFolder}
                    className="shrink-0 px-2.5 py-1 rounded-[7px] text-[11px] font-medium bg-[#2C2C2E] hover:bg-[#3A3A3C] text-[#F5F5F7] border border-white/[0.08] active:scale-[0.98] transition-all"
                  >
                    Change…
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    onClick={() => setExportState({ status: 'idle' })}
                    className="px-3.5 py-1.5 rounded-[8px] text-xs font-medium text-[#EBEBF5]/75 hover:text-white bg-[#2C2C2E] hover:bg-[#3A3A3C] active:scale-[0.98] transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleStartExport}
                    className="px-4 py-1.5 rounded-[8px] bg-[#0A84FF] hover:bg-[#1E8EFF] active:scale-[0.98] text-white text-xs font-semibold shadow-sm transition-all"
                  >
                    Start Export
                  </button>
                </div>
              </>
            ) : exportState.status === 'rendering' || exportState.status === 'finalizing' ? (() => {
              let etaText = ''
              if (
                exportState.status === 'rendering' &&
                exportState.frame >= 15 &&
                exportElapsedSec >= 2 &&
                exportState.frame < exportState.totalFrames
              ) {
                const fpsRate = exportState.frame / Math.max(1, exportElapsedSec)
                const remSec = Math.max(
                  1,
                  Math.round((exportState.totalFrames - exportState.frame) / fpsRate)
                )
                etaText =
                  remSec < 60
                    ? `~${remSec}s left`
                    : `~${Math.floor(remSec / 60)}m ${remSec % 60}s left`
              }
              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#F5F5F7]">
                      {exportState.status === 'finalizing'
                        ? 'Finalizing MP4 Container…'
                        : 'Exporting Video…'}
                    </h3>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[11px] font-mono tabular-nums text-[#EBEBF5]/55">
                        Elapsed {formatElapsedClock(exportElapsedSec)}
                        {etaText ? ` · ${etaText}` : ''}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#0A84FF] font-semibold">
                        {exportState.pct}%
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0A84FF] transition-all duration-150 rounded-full"
                      style={{ width: `${exportState.pct}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#EBEBF5]/55">
                    <span className="tabular-nums">
                      {exportState.status === 'rendering'
                        ? `Frame ${exportState.frame} of ${exportState.totalFrames}`
                        : 'Muxing synchronized audio…'}
                    </span>
                    <span className="font-mono tabular-nums">{exportState.label}</span>
                  </div>

                  {exportOutputDir && (
                    <div
                      title={exportOutputDir}
                      className="flex items-center gap-1.5 text-[10.5px] text-[#EBEBF5]/50 bg-[#0D0D0F]/70 px-2.5 py-1.5 rounded-[8px] border border-white/[0.06] min-w-0"
                    >
                      <span className="shrink-0 text-[#EBEBF5]/40">Save to:</span>
                      <span className="font-mono truncate text-[#EBEBF5]/75">{exportOutputDir}</span>
                    </div>
                  )}

                  {confirmingCancelExport ? (
                    <div className="flex items-center justify-end gap-2 pt-1 animate-fade-in">
                      <span className="text-[11px] font-medium text-[#EBEBF5]/70 mr-1">
                        Cancel export?
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmingCancelExport(false)}
                        className="px-3 py-1.5 rounded-[8px] text-xs font-medium text-[#EBEBF5]/85 hover:text-white bg-[#2C2C2E] hover:bg-[#3A3A3C] active:scale-[0.98] transition-all"
                      >
                        Keep Exporting
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingCancelExport(false)
                          handleCancelExport()
                        }}
                        className="px-3 py-1.5 rounded-[8px] text-xs font-semibold text-[#FF453A] hover:text-white bg-[#FF453A]/15 hover:bg-[#FF453A] border border-[#FF453A]/35 active:scale-[0.98] transition-all"
                      >
                        Yes, Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => setConfirmingCancelExport(true)}
                        className="px-3.5 py-1.5 rounded-[8px] text-xs font-medium text-[#EBEBF5]/75 hover:text-white bg-[#2C2C2E] hover:bg-[#3A3A3C] active:scale-[0.98] transition-all"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </>
              )
            })() : exportState.status === 'done' ? (
              <>
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-[10px] bg-[#30D158]/15 text-[#30D158] flex items-center justify-center shrink-0">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.25} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-[#30D158]">Export Complete</h3>
                    <p className="text-[11px] text-[#EBEBF5]/55 mt-1 break-all font-mono">
                      {exportState.outputPath}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    onClick={() => setExportState({ status: 'idle' })}
                    className="px-3.5 py-1.5 rounded-[8px] text-xs font-medium text-[#EBEBF5]/75 hover:text-white bg-[#2C2C2E] hover:bg-[#3A3A3C] transition-all"
                  >
                    Done
                  </button>
                  <button
                    onClick={() => window.electronAPI.openInFolder(exportState.outputPath)}
                    className="px-3.5 py-1.5 rounded-[8px] bg-[#0A84FF] hover:bg-[#1E8EFF] text-white text-xs font-semibold flex items-center gap-1.5 transition-all"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open Folder
                  </button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-[#FF453A]">Export Failed</h3>
                  <p className="text-xs text-[#EBEBF5]/75 mt-1.5 break-words font-mono bg-[#0D0D0F] p-2.5 rounded-[8px] border border-white/[0.08] max-h-32 overflow-y-auto">
                    {exportState.message}
                  </p>
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={() => setExportState({ status: 'idle' })}
                    className="px-3.5 py-1.5 rounded-[8px] bg-[#2C2C2E] hover:bg-[#3A3A3C] text-white text-xs font-medium"
                  >
                    Dismiss
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
