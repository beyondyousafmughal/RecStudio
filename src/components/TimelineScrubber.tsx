import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Scissors,
  Plus,
  Trash2,
  RotateCcw,
  ZoomIn,
  Volume2,
  Film,
  Sparkles,
  ArrowUpRight,
  CircleDot,
  Type,
  Lock,
  ChevronDown,
  Layers,
  PenTool,
  Highlighter,
  Circle,
  Square,
  Hash,
  MessageSquareText,
  Snowflake,
  Sun,
  Music,
  Loader2,
  Check,
  Video,
} from 'lucide-react'
import { CaptionSegment, rescaleCaptionSegment } from '../utils/captions'
import {
  CONNECT_ZOOMS_MAX_GAP_MS,
  type CalloutKind,
  type ClickPoint,
  type HighlightMarker,
  type KeystrokeEvent,
  type ZoomSegment,
} from '../utils/autoZoom'
import {
  CutRange,
  FreezeFrameItem,
  SpeedMultiplier,
  SpeedRange,
  Track1Clip,
  buildTrack1Clips,
  generateFallbackWaveform,
  mapSourceToTimelineTime,
} from '../utils/timelineEdit'
import type { BackgroundMusicConfig } from '../utils/musicEngine'

export interface SelectionRange {
  startMs: number
  endMs: number
}

export type TimelineOverlayRef = {
  kind: 'blur' | 'spotlight' | 'callout' | 'live' | 'fullcam'
  id: string
}

export interface OverlayTimelineItem {
  kind: 'blur' | 'spotlight' | 'callout' | 'live' | 'fullcam'
  id: string
  label: string
  subType: string
  color: string
  startMs: number
  endMs: number
}

interface TimelineScrubberProps {
  isPlaying: boolean
  currentTimeMs: number
  durationMs: number
  editedDurationMs: number
  clicks: ClickPoint[]
  keystrokes: KeystrokeEvent[]
  markers?: HighlightMarker[]
  segments: ZoomSegment[]
  autoZoomEnabled: boolean
  connectZooms?: boolean
  globalZoomStrength: number
  clickZoomDurationMs?: number
  onChangeClickZoomDurationMs?: (durationMs: number) => void
  onRegenerateSmartZooms?: () => void
  rmsWindows: number[]
  splitPointsMs: number[]
  cuts: CutRange[]
  silenceCount: number
  silenceRemoved: boolean
  speedRanges: SpeedRange[]
  selection: SelectionRange | null
  overlays?: OverlayTimelineItem[]
  selectedOverlay?: TimelineOverlayRef | null
  onSelectOverlay?: (ref: TimelineOverlayRef | null) => void
  onUpdateOverlayTiming?: (
    ref: TimelineOverlayRef,
    startMs: number,
    endMs: number,
    commit?: boolean
  ) => void
  onDeleteOverlay?: (ref: TimelineOverlayRef) => void
  autoDetectingBlurId?: string | null
  autoDetectProgressPct?: number
  autoDetectConfirmedBlurId?: string | null
  onAutoDetectBlurRange?: (blurId: string) => void
  onCancelAutoDetectBlur?: () => void
  captions?: CaptionSegment[]
  selectedCaptionId?: string | null
  onSelectCaption?: (id: string | null) => void
  onUpdateCaption?: (next: CaptionSegment, commit?: boolean) => void
  onDeleteCaption?: (id: string) => void
  onTogglePlay: () => void
  onSeek: (timeMs: number) => void
  onSelectionChange: (range: SelectionRange | null) => void
  onToggleSilenceRemoval: () => void
  onApplySpeed: (speed: SpeedMultiplier) => void
  onCutSelection: () => void
  onSplitAtPlayhead: (timeMs: number) => void
  onCutClip: (startMs: number, endMs: number) => void
  onRestoreClip: (cutId?: string, reason?: 'silence' | 'manual') => void
  onUpdateZoomSegment: (seg: ZoomSegment, commit?: boolean) => void
  onDeleteZoomSegment: (id: string) => void
  onAddZoomAtPlayhead: (timeMs: number) => void
  onClearEdits: () => void
  onToggleBlurTool?: () => void
  onToggleSpotlightTool?: () => void
  onStartCallout?: (kind: CalloutKind) => void
  onAddFullCamAtPlayhead?: (timeMs: number) => void
  hasWebcam?: boolean
  blurCount?: number
  spotlightCount?: number
  calloutCount?: number
  sourceDurationMs?: number
  freezeFrames?: FreezeFrameItem[]
  onAddFreezeFrame?: (timelineMs: number) => void
  onUpdateFreezeFrame?: (item: FreezeFrameItem, commit?: boolean) => void
  onDeleteFreezeFrame?: (id: string) => void
  musicConfig?: BackgroundMusicConfig | null
  onUpdateMusicConfig?: (next: BackgroundMusicConfig, commit?: boolean) => void
  onRemoveMusic?: () => void
  onRegisterDeleteAction?: (fn: (() => boolean) | null) => void
  subscribePlayhead?: (cb: (timeMs: number) => void) => () => void
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || Number.isNaN(ms)) return '00:00.0'
  const safe = Math.max(0, ms)
  const totalSeconds = safe / 1000
  const mins = Math.floor(totalSeconds / 60)
  const secs = Math.floor(totalSeconds % 60)
  const tenths = Math.floor((safe % 1000) / 100)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`
}

function formatRulerTick(ms: number): string {
  const safe = Math.max(0, ms)
  const totalSec = Math.floor(safe / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

const SPEEDS: SpeedMultiplier[] = [1, 2, 4, 8]
const TIMELINE_ZOOM_LEVELS = [1, 1.5, 2, 4]

type ZoomDragState = {
  segId: string
  mode: 'move' | 'left' | 'right'
  startClientX: number
  moved: boolean
  orig: ZoomSegment
  lastSeg?: ZoomSegment
}

type OverlayPillDragState = {
  ref: TimelineOverlayRef
  mode: 'move' | 'left' | 'right'
  startClientX: number
  moved: boolean
  origStartMs: number
  origEndMs: number
  lastStartMs: number
  lastEndMs: number
}

type CaptionPillDragState = {
  orig: CaptionSegment
  mode: 'move' | 'left' | 'right'
  startClientX: number
  moved: boolean
  lastNext: CaptionSegment
}

type FreezePillDragState = {
  orig: FreezeFrameItem
  mode: 'move' | 'right'
  startClientX: number
  moved: boolean
  lastNext: FreezeFrameItem
}

type MusicPillDragState = {
  orig: BackgroundMusicConfig
  mode: 'move' | 'left' | 'right'
  startClientX: number
  moved: boolean
  lastNext: BackgroundMusicConfig
}

function OverlayMiniIcon({ subType }: { subType: string }) {
  switch (subType) {
    case 'blur':
      return <Lock className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'spotlight':
      return <Sun className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'arrow':
      return <ArrowUpRight className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'ring':
      return <CircleDot className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'badge':
      return <Type className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'pen':
      return <PenTool className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'highlighter':
      return <Highlighter className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'circle':
      return <Circle className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'box':
      return <Square className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'step':
      return <Hash className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    case 'fullcam':
      return <Video className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
    default:
      return <Layers className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
  }
}

function TimelineScrubber({
  isPlaying,
  currentTimeMs,
  durationMs,
  editedDurationMs,
  clicks,
  keystrokes,
  markers = [],
  segments,
  autoZoomEnabled,
  connectZooms = false,
  globalZoomStrength,
  clickZoomDurationMs = 1850,
  onChangeClickZoomDurationMs,
  onRegenerateSmartZooms,
  rmsWindows,
  splitPointsMs,
  cuts,
  silenceCount,
  silenceRemoved,
  speedRanges,
  selection,
  overlays = [],
  selectedOverlay = null,
  onSelectOverlay,
  onUpdateOverlayTiming,
  onDeleteOverlay,
  autoDetectingBlurId = null,
  autoDetectProgressPct = 0,
  autoDetectConfirmedBlurId = null,
  onAutoDetectBlurRange,
  onCancelAutoDetectBlur,
  captions = [],
  selectedCaptionId = null,
  onSelectCaption,
  onUpdateCaption,
  onDeleteCaption,
  onTogglePlay,
  onSeek,
  onSelectionChange,
  onToggleSilenceRemoval,
  onApplySpeed,
  onCutSelection,
  onSplitAtPlayhead,
  onCutClip,
  onRestoreClip,
  onUpdateZoomSegment,
  onDeleteZoomSegment,
  onAddZoomAtPlayhead,
  onClearEdits,
  onToggleBlurTool,
  onToggleSpotlightTool,
  onStartCallout,
  onAddFullCamAtPlayhead,
  hasWebcam = false,
  blurCount = 0,
  spotlightCount = 0,
  calloutCount = 0,
  sourceDurationMs,
  freezeFrames = [],
  onAddFreezeFrame,
  onUpdateFreezeFrame,
  onDeleteFreezeFrame,
  musicConfig = null,
  onUpdateMusicConfig,
  onRemoveMusic,
  onRegisterDeleteAction,
  subscribePlayhead,
}: TimelineScrubberProps) {
  const lanesRef = useRef<HTMLDivElement | null>(null)
  const addMenuRef = useRef<HTMLDivElement | null>(null)
  const playheadNeedleRef = useRef<HTMLDivElement | null>(null)
  const timecodeCurRef = useRef<HTMLSpanElement | null>(null)
  const lanesWidthRef = useRef<number>(0)
  const [lanesWidthPx, setLanesWidthPx] = useState<number>(800)
  const [dragMode, setDragMode] = useState<'none' | 'seek' | 'select'>('none')
  const selectAnchorRef = useRef<number>(0)

  const [timelineZoom, setTimelineZoom] = useState<number>(1)
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null)
  const [selectedFreezeId, setSelectedFreezeId] = useState<string | null>(null)
  const [selectedMusic, setSelectedMusic] = useState(false)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const zoomDragRef = useRef<ZoomDragState | null>(null)
  const overlayDragRef = useRef<OverlayPillDragState | null>(null)
  const captionDragRef = useRef<CaptionPillDragState | null>(null)
  const freezeDragRef = useRef<FreezePillDragState | null>(null)
  const musicDragRef = useRef<MusicPillDragState | null>(null)
  const playheadDragRef = useRef(false)
  const clipDragDownRef = useRef<{ id: string; x: number } | null>(null)

  useEffect(() => {
    if (!addMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [addMenuOpen])

  const safeDuration =
    Number.isFinite(durationMs) && durationMs > 0 ? Math.max(200, durationMs) : 1000
  const safeEditedDuration =
    Number.isFinite(editedDurationMs) && editedDurationMs > 0 ? editedDurationMs : safeDuration
  const safeCurrentTime =
    Number.isFinite(currentTimeMs) && currentTimeMs >= 0
      ? Math.min(safeDuration, currentTimeMs)
      : 0

  const livePlayheadMsRef = useRef<number>(safeCurrentTime)
  const lastFormattedTimeRef = useRef<string>(formatMs(safeCurrentTime))

  const applyPlayheadDom = useCallback(
    (ms: number) => {
      const clamped = Number.isFinite(ms) ? Math.min(safeDuration, Math.max(0, ms)) : 0
      livePlayheadMsRef.current = clamped

      const needle = playheadNeedleRef.current
      if (needle) {
        const w = lanesWidthRef.current || lanesRef.current?.clientWidth || 0
        if (w > 0) {
          const px = (clamped / safeDuration) * w
          needle.style.transform = `translate3d(${px.toFixed(2)}px, 0, 0)`
        }
      }

      const tcEl = timecodeCurRef.current
      if (tcEl) {
        const nextStr = formatMs(clamped)
        if (nextStr !== lastFormattedTimeRef.current) {
          lastFormattedTimeRef.current = nextStr
          tcEl.textContent = nextStr
        }
      }
    },
    [safeDuration]
  )

  useLayoutEffect(() => {
    const el = lanesRef.current
    if (!el) return
    lanesWidthRef.current = el.clientWidth
    setLanesWidthPx(el.clientWidth)
    applyPlayheadDom(livePlayheadMsRef.current)
    const ro = new ResizeObserver(() => {
      if (!lanesRef.current) return
      const w = lanesRef.current.clientWidth
      lanesWidthRef.current = w
      setLanesWidthPx(w)
      applyPlayheadDom(livePlayheadMsRef.current)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [timelineZoom, safeDuration, applyPlayheadDom])

  useEffect(() => {
    applyPlayheadDom(safeCurrentTime)
  }, [safeCurrentTime, applyPlayheadDom])

  // Re-apply imperative playhead transform cleanly after any React re-render
  useLayoutEffect(() => {
    applyPlayheadDom(livePlayheadMsRef.current)
  })

  useEffect(() => {
    if (!subscribePlayhead) return
    return subscribePlayhead((ms) => {
      applyPlayheadDom(ms)
    })
  }, [subscribePlayhead, applyPlayheadDom])

  const safeClicks = Array.isArray(clicks) ? clicks : []
  const safeKeystrokes = Array.isArray(keystrokes) ? keystrokes : []
  const safeSegments = Array.isArray(segments) ? segments : []
  const safeCuts = Array.isArray(cuts) ? cuts : []
  const safeSpeedRanges = Array.isArray(speedRanges) ? speedRanges : []
  const safeSplits = Array.isArray(splitPointsMs) ? splitPointsMs : []

  const safeFreezes = Array.isArray(freezeFrames)
    ? [...freezeFrames].sort((a, b) => a.sourceMs - b.sourceMs)
    : []
  const safeSrcDuration =
    Number.isFinite(sourceDurationMs) && (sourceDurationMs ?? 0) > 0
      ? Math.max(200, sourceDurationMs!)
      : safeDuration

  const track1Clips: Track1Clip[] = useMemo(
    () => buildTrack1Clips(safeSrcDuration, safeSplits, safeCuts, safeSpeedRanges),
    [safeSrcDuration, safeSplits, safeCuts, safeSpeedRanges]
  )

  const selectedFreeze = useMemo(
    () => safeFreezes.find((f) => f.id === selectedFreezeId) ?? null,
    [safeFreezes, selectedFreezeId]
  )

  const selectedClip = useMemo(
    () => track1Clips.find((c) => c.id === selectedClipId) ?? null,
    [track1Clips, selectedClipId]
  )

  const selectedZoomSeg = useMemo(
    () => safeSegments.find((s) => s.id === selectedZoomId) ?? null,
    [safeSegments, selectedZoomId]
  )

  useEffect(() => {
    if (!musicConfig) setSelectedMusic(false)
  }, [musicConfig])

  useEffect(() => {
    if (selectedOverlay || selectedCaptionId) {
      setSelectedZoomId(null)
      setSelectedClipId(null)
      setSelectedFreezeId(null)
      setSelectedMusic(false)
    }
  }, [selectedOverlay, selectedCaptionId])

  useEffect(() => {
    if (!onRegisterDeleteAction) return
    onRegisterDeleteAction(() => {
      if (selectedFreeze && onDeleteFreezeFrame) {
        onDeleteFreezeFrame(selectedFreeze.id)
        setSelectedFreezeId(null)
        return true
      }
      if (selectedZoomSeg) {
        onDeleteZoomSegment(selectedZoomSeg.id)
        setSelectedZoomId(null)
        return true
      }
      if (selectedMusic && musicConfig && onRemoveMusic) {
        onRemoveMusic()
        setSelectedMusic(false)
        return true
      }
      if (selectedClip && !selectedClip.isCut && track1Clips.length > 1) {
        onCutClip(selectedClip.startMs, selectedClip.endMs)
        setSelectedClipId(null)
        return true
      }
      return false
    })
    return () => onRegisterDeleteAction(null)
  }, [
    onRegisterDeleteAction,
    selectedFreeze,
    onDeleteFreezeFrame,
    selectedZoomSeg,
    onDeleteZoomSegment,
    selectedMusic,
    musicConfig,
    onRemoveMusic,
    selectedClip,
    track1Clips.length,
    onCutClip,
  ])

  const safeOverlays = Array.isArray(overlays) ? overlays : []
  const overlayLanes = useMemo(() => {
    const packLanes = (items: OverlayTimelineItem[]): OverlayTimelineItem[][] => {
      if (items.length === 0) return []
      const sorted = [...items].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
      const lanes: OverlayTimelineItem[][] = []
      const laneEnds: number[] = []
      for (const item of sorted) {
        let placed = false
        for (let i = 0; i < lanes.length; i++) {
          if (item.startMs >= laneEnds[i]) {
            lanes[i].push(item)
            laneEnds[i] = item.endMs
            placed = true
            break
          }
        }
        if (!placed) {
          lanes.push([item])
          laneEnds.push(item.endMs)
        }
      }
      return lanes
    }

    const blurItems = safeOverlays.filter((o) => o.kind === 'blur')
    const otherItems = safeOverlays.filter((o) => o.kind !== 'blur')
    const blurLanes = packLanes(blurItems).map((items) => ({ kind: 'blur' as const, items }))
    const otherLanes = packLanes(otherItems).map((items) => ({ kind: 'other' as const, items }))
    const combined = [...blurLanes, ...otherLanes]
    return combined.length > 0 ? combined : [{ kind: 'other' as const, items: [] as OverlayTimelineItem[] }]
  }, [safeOverlays])

  const overlaysTrackHeightPx =
    overlayLanes.length <= 1
      ? 28
      : overlayLanes.length * 22 + (overlayLanes.length - 1) * 2 + 4
  const safeCaptions = Array.isArray(captions) ? captions : []
  const selectedOverlayItem = useMemo(
    () =>
      selectedOverlay
        ? safeOverlays.find(
            (o) => o.kind === selectedOverlay.kind && o.id === selectedOverlay.id
          ) ?? null
        : null,
    [safeOverlays, selectedOverlay]
  )
  const selectedCaptionItem = useMemo(
    () =>
      selectedCaptionId
        ? safeCaptions.find((c) => c.id === selectedCaptionId) ?? null
        : null,
    [safeCaptions, selectedCaptionId]
  )

  // Compute waveform bar heights safely (try/catch + simulated fallback when silent/empty)
  const waveformData = useMemo(() => {
    const BAR_COUNT = Math.round(108 * timelineZoom)
    try {
      if (Array.isArray(rmsWindows) && rmsWindows.length > 0) {
        let peak = 0
        for (let i = 0; i < rmsWindows.length; i++) {
          const v = rmsWindows[i]
          if (Number.isFinite(v) && v > peak) peak = v
        }
        if (peak > 0.002) {
          const bars: number[] = []
          for (let b = 0; b < BAR_COUNT; b++) {
            const startIdx = Math.floor((b / BAR_COUNT) * rmsWindows.length)
            const endIdx = Math.max(
              startIdx + 1,
              Math.floor(((b + 1) / BAR_COUNT) * rmsWindows.length)
            )
            let maxVal = 0
            for (let k = startIdx; k < endIdx && k < rmsWindows.length; k++) {
              const v = rmsWindows[k]
              if (Number.isFinite(v) && v > maxVal) maxVal = v
            }
            const norm = Math.min(1, Math.max(0.06, Math.pow(maxVal / peak, 0.72)))
            bars.push(norm)
          }
          return { bars, isSimulated: false }
        }
      }
    } catch {
      // fall through cleanly to deterministic fallback
    }
    return {
      bars: generateFallbackWaveform(safeDuration, safeClicks, BAR_COUNT),
      isSimulated: true,
    }
  }, [rmsWindows, safeDuration, safeClicks, timelineZoom])

  // Time ruler tick marks
  const rulerTicks = useMemo(() => {
    const approxTicks = Math.max(5, Math.min(20, Math.round(8 * timelineZoom)))
    const rawStep = safeDuration / approxTicks
    const niceSteps = [500, 1000, 2000, 5000, 10000, 15000, 30000, 60000]
    const stepMs = niceSteps.find((s) => s >= rawStep) ?? 60000
    const ticks: number[] = []
    for (let t = 0; t <= safeDuration; t += stepMs) {
      ticks.push(t)
    }
    return ticks
  }, [safeDuration, timelineZoom])

  const timeFromClientX = (clientX: number) => {
    const el = lanesRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)))
    return ratio * safeDuration
  }

  const handleZoomBlockPointerDown = (
    e: React.PointerEvent,
    seg: ZoomSegment,
    mode: 'move' | 'left' | 'right'
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    zoomDragRef.current = {
      segId: seg.id,
      mode,
      startClientX: e.clientX,
      moved: false,
      orig: { ...seg, points: [...seg.points] },
    }
  }

  const handleZoomBlockPointerMove = (e: React.PointerEvent) => {
    const drag = zoomDragRef.current
    const el = lanesRef.current
    if (!drag || !el) return
    const dxPx = e.clientX - drag.startClientX
    if (Math.abs(dxPx) > 3) drag.moved = true
    if (!drag.moved) return

    const width = Math.max(1, el.getBoundingClientRect().width)
    const deltaMs = (dxPx / width) * safeDuration
    const { orig } = drag
    const MIN_GAP_MS = 120
    const MIN_DURATION_MS = 650

    const neighbors = safeSegments
      .filter((s) => s.id !== orig.id)
      .sort((a, b) => a.inStartMs - b.inStartMs)
    const origMid = (orig.inStartMs + orig.outEndMs) * 0.5
    let prevNeighbor: ZoomSegment | null = null
    let nextNeighbor: ZoomSegment | null = null
    for (const nb of neighbors) {
      const nbMid = (nb.inStartMs + nb.outEndMs) * 0.5
      if (nbMid <= origMid) prevNeighbor = nb
      else if (!nextNeighbor) nextNeighbor = nb
    }
    const minStartBound = prevNeighbor ? prevNeighbor.outEndMs + MIN_GAP_MS : 0
    const maxEndBound = nextNeighbor ? nextNeighbor.inStartMs - MIN_GAP_MS : safeDuration

    if (drag.mode === 'move') {
      const span = Math.max(MIN_DURATION_MS, orig.outEndMs - orig.inStartMs)
      if (maxEndBound - minStartBound < span) return
      const maxStart = maxEndBound - span
      const newIn = Math.max(minStartBound, Math.min(maxStart, orig.inStartMs + deltaMs))
      const shift = newIn - orig.inStartMs
      const nextSeg: ZoomSegment = {
        ...orig,
        isManual: true,
        inStartMs: orig.inStartMs + shift,
        holdStartMs: orig.holdStartMs + shift,
        holdEndMs: orig.holdEndMs + shift,
        outEndMs: orig.outEndMs + shift,
        points: orig.points.map((p) => ({ ...p, ts: p.ts + shift })),
      }
      drag.lastSeg = nextSeg
      onUpdateZoomSegment(nextSeg, false)
    } else if (drag.mode === 'left') {
      const inDur = Math.max(180, orig.holdStartMs - orig.inStartMs)
      const maxInAllowed = orig.outEndMs - MIN_DURATION_MS
      if (minStartBound > maxInAllowed) return
      const newInStart = Math.max(minStartBound, Math.min(maxInAllowed, orig.inStartMs + deltaMs))
      const newSpan = orig.outEndMs - newInStart
      const newHoldStart = Math.min(
        orig.outEndMs - 260,
        Math.max(newInStart + Math.min(180, newSpan * 0.28), newInStart + inDur)
      )
      const newHoldEnd = Math.max(newHoldStart + 100, orig.holdEndMs)
      const nextSeg: ZoomSegment = {
        ...orig,
        isManual: true,
        inStartMs: newInStart,
        holdStartMs: newHoldStart,
        holdEndMs: Math.min(orig.outEndMs - 140, newHoldEnd),
      }
      drag.lastSeg = nextSeg
      onUpdateZoomSegment(nextSeg, false)
    } else if (drag.mode === 'right') {
      const outDur = Math.max(220, orig.outEndMs - orig.holdEndMs)
      const minOutAllowed = orig.inStartMs + MIN_DURATION_MS
      if (maxEndBound < minOutAllowed) return
      const newOutEnd = Math.min(maxEndBound, Math.max(minOutAllowed, orig.outEndMs + deltaMs))
      const newSpan = newOutEnd - orig.inStartMs
      const newHoldEnd = Math.max(
        orig.inStartMs + 260,
        Math.min(newOutEnd - Math.min(180, newSpan * 0.28), newOutEnd - outDur)
      )
      const newHoldStart = Math.min(newHoldEnd - 100, orig.holdStartMs)
      const nextSeg: ZoomSegment = {
        ...orig,
        isManual: true,
        holdStartMs: Math.max(orig.inStartMs + 140, newHoldStart),
        holdEndMs: newHoldEnd,
        outEndMs: newOutEnd,
      }
      drag.lastSeg = nextSeg
      onUpdateZoomSegment(nextSeg, false)
    }
  }

  const handleZoomBlockPointerUp = (e: React.PointerEvent, seg: ZoomSegment) => {
    const drag = zoomDragRef.current
    if (!drag) return
    e.stopPropagation()
    const wasClick = !drag.moved
    const committedSeg = drag.lastSeg
    zoomDragRef.current = null
    if (wasClick) {
      setSelectedZoomId((prev) => (prev === seg.id ? null : seg.id))
      setSelectedClipId(null)
      setSelectedFreezeId(null)
      setSelectedMusic(false)
      onSelectOverlay?.(null)
      onSelectCaption?.(null)
    } else if (committedSeg) {
      onUpdateZoomSegment(committedSeg, true)
    }
  }

  const handleOverlayPillPointerDown = (
    e: React.PointerEvent,
    item: OverlayTimelineItem,
    mode: 'move' | 'left' | 'right'
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    overlayDragRef.current = {
      ref: { kind: item.kind, id: item.id },
      mode,
      startClientX: e.clientX,
      moved: false,
      origStartMs: item.startMs,
      origEndMs: item.endMs,
      lastStartMs: item.startMs,
      lastEndMs: item.endMs,
    }
  }

  const handleOverlayPillPointerMove = (e: React.PointerEvent) => {
    const drag = overlayDragRef.current
    const el = lanesRef.current
    if (!drag || !el || !onUpdateOverlayTiming) return
    const dxPx = e.clientX - drag.startClientX
    if (Math.abs(dxPx) > 3) drag.moved = true
    if (!drag.moved) return

    const width = Math.max(1, el.getBoundingClientRect().width)
    const deltaMs = (dxPx / width) * safeDuration
    const MIN_SPAN = 250

    let nextStart = drag.origStartMs
    let nextEnd = drag.origEndMs
    if (drag.mode === 'move') {
      const span = Math.max(MIN_SPAN, drag.origEndMs - drag.origStartMs)
      nextStart = Math.max(0, Math.min(safeDuration - span, drag.origStartMs + deltaMs))
      nextEnd = nextStart + span
    } else if (drag.mode === 'left') {
      nextStart = Math.max(0, Math.min(drag.origEndMs - MIN_SPAN, drag.origStartMs + deltaMs))
    } else {
      nextEnd = Math.min(safeDuration, Math.max(drag.origStartMs + MIN_SPAN, drag.origEndMs + deltaMs))
    }

    drag.lastStartMs = nextStart
    drag.lastEndMs = nextEnd
    onUpdateOverlayTiming(drag.ref, Math.round(nextStart), Math.round(nextEnd), false)
  }

  const handleOverlayPillPointerUp = (e: React.PointerEvent, item: OverlayTimelineItem) => {
    const drag = overlayDragRef.current
    if (!drag) return
    e.stopPropagation()
    const wasClick = !drag.moved
    const finalStart = Math.round(drag.lastStartMs)
    const finalEnd = Math.round(drag.lastEndMs)
    overlayDragRef.current = null

    if (wasClick) {
      setSelectedZoomId(null)
      setSelectedClipId(null)
      setSelectedFreezeId(null)
      setSelectedMusic(false)
      onSelectCaption?.(null)
      onSelectOverlay?.({ kind: item.kind, id: item.id })
      const curPlayhead = livePlayheadMsRef.current
      if (curPlayhead < item.startMs || curPlayhead > item.endMs) {
        const targetSeek =
          item.startMs + Math.min(400, Math.max(80, (item.endMs - item.startMs) * 0.25))
        onSeek(targetSeek)
      }
    } else if (onUpdateOverlayTiming) {
      onUpdateOverlayTiming(drag.ref, finalStart, finalEnd, true)
    }
  }

  const handleCaptionPillPointerDown = (
    e: React.PointerEvent,
    cap: CaptionSegment,
    mode: 'move' | 'left' | 'right'
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    captionDragRef.current = {
      orig: cap,
      mode,
      startClientX: e.clientX,
      moved: false,
      lastNext: cap,
    }
  }

  const handleCaptionPillPointerMove = (e: React.PointerEvent) => {
    const drag = captionDragRef.current
    const el = lanesRef.current
    if (!drag || !el || !onUpdateCaption) return
    const dxPx = e.clientX - drag.startClientX
    if (Math.abs(dxPx) > 3) drag.moved = true
    if (!drag.moved) return

    const width = Math.max(1, el.getBoundingClientRect().width)
    const deltaMs = (dxPx / width) * safeDuration
    const MIN_SPAN = 250
    const { orig } = drag

    let nextStart = orig.startTime
    let nextEnd = orig.endTime
    if (drag.mode === 'move') {
      const span = Math.max(MIN_SPAN, orig.endTime - orig.startTime)
      nextStart = Math.max(0, Math.min(safeDuration - span, orig.startTime + deltaMs))
      nextEnd = nextStart + span
    } else if (drag.mode === 'left') {
      nextStart = Math.max(0, Math.min(orig.endTime - MIN_SPAN, orig.startTime + deltaMs))
    } else {
      nextEnd = Math.min(safeDuration, Math.max(orig.startTime + MIN_SPAN, orig.endTime + deltaMs))
    }

    const rescaled = rescaleCaptionSegment(orig, nextStart, nextEnd)
    drag.lastNext = rescaled
    onUpdateCaption(rescaled, false)
  }

  const handleCaptionPillPointerUp = (e: React.PointerEvent, cap: CaptionSegment) => {
    const drag = captionDragRef.current
    if (!drag) return
    e.stopPropagation()
    const wasClick = !drag.moved
    const committed = drag.lastNext
    captionDragRef.current = null
    if (wasClick) {
      setSelectedZoomId(null)
      setSelectedClipId(null)
      setSelectedFreezeId(null)
      setSelectedMusic(false)
      onSelectOverlay?.(null)
      onSelectCaption?.(selectedCaptionId === cap.id ? null : cap.id)
      if (safeCurrentTime < cap.startTime || safeCurrentTime > cap.endTime) {
        onSeek(cap.startTime + Math.min(250, (cap.endTime - cap.startTime) * 0.2))
      }
    } else if (onUpdateCaption) {
      onUpdateCaption(committed, true)
    }
  }

  const handleFreezePillPointerDown = (
    e: React.PointerEvent,
    freeze: FreezeFrameItem,
    mode: 'move' | 'right'
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    freezeDragRef.current = {
      orig: freeze,
      mode,
      startClientX: e.clientX,
      moved: false,
      lastNext: freeze,
    }
  }

  const handleFreezePillPointerMove = (e: React.PointerEvent) => {
    const drag = freezeDragRef.current
    const el = lanesRef.current
    if (!drag || !el || !onUpdateFreezeFrame) return
    const dxPx = e.clientX - drag.startClientX
    if (Math.abs(dxPx) > 3) drag.moved = true
    if (!drag.moved) return

    const width = Math.max(1, el.getBoundingClientRect().width)
    const deltaMs = (dxPx / width) * safeDuration
    const { orig } = drag
    const next: FreezeFrameItem =
      drag.mode === 'move'
        ? {
            ...orig,
            sourceMs: Math.max(0, Math.min(safeSrcDuration, orig.sourceMs + deltaMs)),
          }
        : {
            ...orig,
            durationMs: Math.max(500, Math.min(10000, Math.round((orig.durationMs + deltaMs) / 100) * 100)),
          }
    drag.lastNext = next
    onUpdateFreezeFrame(next, false)
  }

  const handleFreezePillPointerUp = (e: React.PointerEvent, freeze: FreezeFrameItem) => {
    const drag = freezeDragRef.current
    if (!drag) return
    e.stopPropagation()
    const wasClick = !drag.moved
    const committed = drag.lastNext
    freezeDragRef.current = null
    if (wasClick) {
      setSelectedFreezeId((prev) => (prev === freeze.id ? null : freeze.id))
      setSelectedClipId(null)
      setSelectedZoomId(null)
      setSelectedMusic(false)
      onSelectOverlay?.(null)
      onSelectCaption?.(null)
      onSelectCaption?.(null)
      const vStart = mapSourceToTimelineTime(
        freeze.sourceMs,
        safeFreezes.filter((x) => x.id !== freeze.id && x.sourceMs <= freeze.sourceMs)
      )
      onSeek(vStart + Math.min(200, freeze.durationMs * 0.25))
    } else if (onUpdateFreezeFrame) {
      onUpdateFreezeFrame(committed, true)
    }
  }

  const handleMusicPillPointerDown = (
    e: React.PointerEvent,
    cfg: BackgroundMusicConfig,
    mode: 'move' | 'left' | 'right'
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    musicDragRef.current = {
      orig: cfg,
      mode,
      startClientX: e.clientX,
      moved: false,
      lastNext: cfg,
    }
  }

  const handleMusicPillPointerMove = (e: React.PointerEvent) => {
    const drag = musicDragRef.current
    const el = lanesRef.current
    if (!drag || !el || !onUpdateMusicConfig) return
    const dxPx = e.clientX - drag.startClientX
    if (Math.abs(dxPx) > 3) drag.moved = true
    if (!drag.moved) return

    const width = Math.max(1, el.getBoundingClientRect().width)
    const deltaMs = (dxPx / width) * safeDuration
    const { orig } = drag
    const origStart = Math.max(0, orig.startOffsetMs || 0)
    const origEnd = Math.min(safeDuration, orig.endOffsetMs ?? safeDuration)
    const MIN_SPAN = 500

    let nextStart = origStart
    let nextEnd = origEnd
    if (drag.mode === 'move') {
      const span = Math.max(MIN_SPAN, origEnd - origStart)
      nextStart = Math.max(0, Math.min(safeDuration - span, origStart + deltaMs))
      nextEnd = nextStart + span
    } else if (drag.mode === 'left') {
      nextStart = Math.max(0, Math.min(origEnd - MIN_SPAN, origStart + deltaMs))
    } else {
      nextEnd = Math.min(safeDuration, Math.max(origStart + MIN_SPAN, origEnd + deltaMs))
    }
    const nextCfg: BackgroundMusicConfig = {
      ...orig,
      startOffsetMs: Math.round(nextStart),
      endOffsetMs: Math.round(nextEnd),
    }
    drag.lastNext = nextCfg
    onUpdateMusicConfig(nextCfg, false)
  }

  const handleMusicPillPointerUp = (e: React.PointerEvent) => {
    const drag = musicDragRef.current
    if (!drag) return
    e.stopPropagation()
    const committed = drag.lastNext
    const moved = drag.moved
    musicDragRef.current = null
    if (!moved) {
      setSelectedMusic((v) => !v)
      setSelectedZoomId(null)
      setSelectedClipId(null)
      setSelectedFreezeId(null)
      onSelectOverlay?.(null)
      onSelectCaption?.(null)
    } else if (moved && onUpdateMusicConfig) {
      onUpdateMusicConfig(committed, true)
    }
  }

  const hasValidSelection = selection && selection.endMs - selection.startMs >= 150
  const hasAnyEdits =
    safeCuts.length > 0 || safeSpeedRanges.length > 0 || safeSplits.length > 0

  return (
    <div className="theme-timeline bg-[#0D0D0F] border-t border-white/[0.07] px-4 py-2.5 flex flex-col gap-2 shrink-0 select-none">
      {/* Compact Filmstrip Deck Toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap border-b border-white/[0.06] pb-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Play/Pause */}
          <button
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className="keep-white-text w-8 h-8 rounded-full bg-[#2580FF] hover:bg-[#3A8EFF] active:scale-[0.97] text-white flex items-center justify-center shrink-0 shadow-[0_2px_10px_rgba(37,128,255,0.35)] transition-all"
          >
            {isPlaying ? (
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                <rect x="5" y="4" width="3.5" height="12" rx="1" />
                <rect x="11.5" y="4" width="3.5" height="12" rx="1" />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5 translate-x-0.5" fill="currentColor" viewBox="0 0 20 20">
                <path d="M6.3 3.8A1 1 0 004.8 4.65v10.7a1 1 0 001.5.85l9.2-5.35a1 1 0 000-1.7L6.3 3.8z" />
              </svg>
            )}
          </button>

          {/* Timecode */}
          <div className="text-[11px] font-mono tabular-nums text-[#EBEBF5]/75 px-2.5 border-r border-white/[0.08]">
            <span ref={timecodeCurRef} className="text-white font-semibold">
              {formatMs(safeCurrentTime)}
            </span>
            <span className="text-[#EBEBF5]/30 mx-1">/</span>
            <span className="text-[#EBEBF5]/55">{formatMs(safeDuration)}</span>
            {Math.abs(safeEditedDuration - safeDuration) > 150 && (
              <span className="ml-2 text-[10px] text-[#30D158]">
                Out {formatMs(safeEditedDuration)}
              </span>
            )}
          </div>

          {/* Non-Destructive Split (S) */}
          <button
            type="button"
            onClick={() => onSplitAtPlayhead(livePlayheadMsRef.current)}
            title="Split clip at playhead (S)"
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-[#18181B] hover:bg-[#232329] active:scale-[0.98] text-[#F5F5F7] border border-white/[0.07] flex items-center gap-1.5 transition-all"
          >
            <Scissors className="w-3 h-3 text-[#FF9F0A]" strokeWidth={1.6} />
            Split
          </button>

          {onAddFreezeFrame && (
            <button
              type="button"
              onClick={() => onAddFreezeFrame(livePlayheadMsRef.current)}
              title="Insert 2.5s Freeze Frame at playhead"
              className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-[#18181B] hover:bg-[#232329] active:scale-[0.98] text-[#F5F5F7] border border-white/[0.07] flex items-center gap-1.5 transition-all"
            >
              <Snowflake className="w-3 h-3 text-[#22D3EE]" strokeWidth={1.6} />
              Freeze
            </button>
          )}

          {/* + Add Dropdown Menu (Zoom, Callouts, Privacy Blur, Split) */}
          <div className="relative" ref={addMenuRef}>
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              className="h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-[#163159] hover:bg-[#1D4073] active:scale-[0.98] text-[#60A5FA] border border-[#2580FF]/45 flex items-center gap-1 transition-all"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              Add
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {addMenuOpen && (
              <div className="absolute left-0 bottom-full mb-2 w-48 rounded-xl bg-[#18181B] border border-white/[0.1] shadow-2xl p-1.5 z-40">
                <button
                  type="button"
                  onClick={() => {
                    onAddZoomAtPlayhead(livePlayheadMsRef.current)
                    setAddMenuOpen(false)
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-white hover:bg-[#2580FF]/20 flex items-center gap-2 transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>Zoom Block</span>
                </button>
                {onStartCallout && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onStartCallout('arrow')
                        setAddMenuOpen(false)
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Arrow Callout</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartCallout('ring')
                        setAddMenuOpen(false)
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
                    >
                      <CircleDot className="w-3.5 h-3.5 text-[#818CF8]" />
                      <span>Highlight Ring</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartCallout('badge')
                        setAddMenuOpen(false)
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
                    >
                      <Type className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>Text Badge{calloutCount > 0 ? ` (${calloutCount})` : ''}</span>
                    </button>
                  </>
                )}
                {onToggleSpotlightTool && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSpotlightTool()
                      setAddMenuOpen(false)
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
                  >
                    <Sun className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>Spotlight Focus{spotlightCount > 0 ? ` (${spotlightCount})` : ''}</span>
                  </button>
                )}
                {onToggleBlurTool && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleBlurTool()
                      setAddMenuOpen(false)
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
                  >
                    <Lock className="w-3.5 h-3.5 text-[#FB7185]" />
                    <span>Privacy Blur{blurCount > 0 ? ` (${blurCount})` : ''}</span>
                  </button>
                )}
                {onAddFullCamAtPlayhead && hasWebcam && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddFullCamAtPlayhead(livePlayheadMsRef.current)
                      setAddMenuOpen(false)
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-[#2580FF]/20 flex items-center gap-2 transition-colors"
                  >
                    <Video className="w-3.5 h-3.5 text-[#3B82F6]" />
                    <span>Full Cam</span>
                  </button>
                )}
                <div className="my-1 h-px bg-white/[0.07]" />
                {onAddFreezeFrame && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddFreezeFrame(livePlayheadMsRef.current)
                      setAddMenuOpen(false)
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
                  >
                    <Snowflake className="w-3.5 h-3.5 text-[#22D3EE]" />
                    <span>Freeze Frame</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onSplitAtPlayhead(livePlayheadMsRef.current)
                    setAddMenuOpen(false)
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11.5px] text-[#EBEBF5]/90 hover:bg-white/[0.07] flex items-center justify-between transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Scissors className="w-3.5 h-3.5 text-[#FF9F0A]" />
                    Split at Playhead
                  </span>
                  <kbd className="text-[10px] font-mono text-[#EBEBF5]/45">S</kbd>
                </button>
              </div>
            )}
          </div>

          {/* Selected Split Clip Action */}
          {selectedClip && (
            <div className="flex items-center gap-1.5 bg-[#1C1C1E] px-2 py-0.5 rounded-[8px] border border-[#FF9F0A]/35">
              <span className="text-[10px] font-mono tabular-nums text-[#FFD60A]">
                Clip {formatMs(selectedClip.startMs)}–{formatMs(selectedClip.endMs)}
              </span>
              {selectedClip.isCut ? (
                <button
                  type="button"
                  onClick={() => {
                    onRestoreClip(selectedClip.cutId, selectedClip.cutReason)
                    setSelectedClipId(null)
                  }}
                  className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#30D158]/20 hover:bg-[#30D158]/30 text-[#30D158] flex items-center gap-1"
                >
                  <RotateCcw className="w-2.5 h-2.5" strokeWidth={1.75} />
                  Restore
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onCutClip(selectedClip.startMs, selectedClip.endMs)
                    setSelectedClipId(null)
                  }}
                  className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#FF453A]/20 hover:bg-[#FF453A]/30 text-[#FF453A] flex items-center gap-1"
                >
                  <Trash2 className="w-2.5 h-2.5" strokeWidth={1.75} />
                  Delete Cut
                </button>
              )}
            </div>
          )}

          {/* Selected Freeze Frame Inspector */}
          {selectedFreeze && onUpdateFreezeFrame && onDeleteFreezeFrame && (
            <div className="flex flex-wrap items-center gap-2 bg-[#1C1C1E] px-2.5 py-1 rounded-[8px] border border-[#22D3EE]/45">
              <Snowflake className="w-3 h-3 text-[#22D3EE] shrink-0" />
              <span className="text-[10px] font-mono tabular-nums text-[#22D3EE]">
                {(selectedFreeze.durationMs / 1000).toFixed(1)}s
              </span>
              <input
                type="range"
                min={500}
                max={10000}
                step={250}
                value={selectedFreeze.durationMs}
                onChange={(e) =>
                  onUpdateFreezeFrame(
                    { ...selectedFreeze, durationMs: parseInt(e.target.value, 10) },
                    true
                  )
                }
                className="apple-slider w-16"
                title="Adjust Freeze Frame Hold Duration (0.5s - 10s)"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateFreezeFrame(
                    { ...selectedFreeze, slowZoomDrift: !selectedFreeze.slowZoomDrift },
                    true
                  )
                }
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium border transition-colors ${
                  selectedFreeze.slowZoomDrift
                    ? 'bg-[#22D3EE]/25 border-[#22D3EE] text-white'
                    : 'bg-[#141416] border-white/[0.08] text-[#EBEBF5]/65'
                }`}
                title="Subtle 1.0x to 1.06x push-in during Freeze hold"
              >
                Slow Drift
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteFreezeFrame(selectedFreeze.id)
                  setSelectedFreezeId(null)
                }}
                className="p-0.5 rounded text-[#EBEBF5]/45 hover:text-[#FF453A]"
                title="Delete Freeze Frame"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Selected Zoom Block Inspector Popover */}
          {selectedZoomSeg && (() => {
            const val = selectedZoomSeg.strength ?? globalZoomStrength
            const zPct = Math.max(0, Math.min(100, ((val - 1.4) / 1.4) * 100))
            const durSec = Math.max(1.0, Math.min(3.5, clickZoomDurationMs / 1000))
            const dPct = Math.max(0, Math.min(100, ((durSec - 1.0) / 2.5) * 100))
            return (
              <div className="flex flex-wrap items-center gap-2 bg-[#1C1C1E] px-2.5 py-1 rounded-[8px] border border-[#0A84FF]/45">
                <ZoomIn className="w-3 h-3 text-[#0A84FF] shrink-0" strokeWidth={1.75} />
                <span className="text-[10px] font-mono text-[#F5F5F7] tabular-nums">
                  {val.toFixed(1)}x
                </span>
                <input
                  type="range"
                  min={1.4}
                  max={2.8}
                  step={0.1}
                  value={Math.max(1.4, Math.min(2.8, val))}
                  onChange={(e) =>
                    onUpdateZoomSegment({
                      ...selectedZoomSeg,
                      isManual: true,
                      strength: parseFloat(e.target.value),
                    })
                  }
                  style={{
                    background: `linear-gradient(to right, #0A84FF ${zPct}%, rgba(255,255,255,0.14) ${zPct}%)`,
                  }}
                  className="apple-slider w-16"
                  title="Adjust zoom strength for this click block"
                />
                {onChangeClickZoomDurationMs && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9.5px] font-mono text-[#EBEBF5]/70 tabular-nums">
                      Dur {durSec.toFixed(2)}s
                    </span>
                    <input
                      type="range"
                      min={1.0}
                      max={3.5}
                      step={0.05}
                      value={durSec}
                      onChange={(e) =>
                        onChangeClickZoomDurationMs(Math.round(parseFloat(e.target.value) * 1000))
                      }
                      style={{
                        background: `linear-gradient(to right, #0A84FF ${dPct}%, rgba(255,255,255,0.14) ${dPct}%)`,
                      }}
                      className="apple-slider w-16"
                      title="Adjust click zoom duration"
                    />
                  </div>
                )}
                {onRegenerateSmartZooms && (
                  <button
                    type="button"
                    onClick={onRegenerateSmartZooms}
                    className="px-1.5 py-0.5 rounded-[6px] text-[9.5px] font-medium bg-[#162944] hover:bg-[#1D385C] text-[#60A5FA]"
                    title="Regenerate click zoom pills"
                  >
                    Regenerate
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDeleteZoomSegment(selectedZoomSeg.id)
                    setSelectedZoomId(null)
                  }}
                  className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#FF453A]/20 hover:bg-[#FF453A]/30 text-[#FF453A]"
                  title="Delete zoom block"
                >
                  Delete
                </button>
              </div>
            )
          })()}

          {/* Selected Overlay / Annotation Pill Quick Bar */}
          {selectedOverlayItem && (() => {
            const isBlur = selectedOverlayItem.kind === 'blur'
            const isAutoScanning = isBlur && autoDetectingBlurId === selectedOverlayItem.id
            const isAutoConfirmed = isBlur && autoDetectConfirmedBlurId === selectedOverlayItem.id
            return (
              <div className="flex flex-wrap items-center gap-1.5 bg-[#1C1C1E] px-2.5 py-1 rounded-[8px] border border-[#A855F7]/45">
                <span
                  className="flex items-center gap-1 text-[10px] font-semibold text-white"
                  style={{ color: selectedOverlayItem.color }}
                >
                  <OverlayMiniIcon subType={selectedOverlayItem.subType} />
                  <span>{selectedOverlayItem.label}</span>
                </span>
                <span
                  className={`text-[10px] font-mono tabular-nums transition-colors flex items-center gap-1 ${
                    isAutoConfirmed ? 'text-[#30D158]' : 'text-[#EBEBF5]/65'
                  }`}
                >
                  {isAutoConfirmed && <Check className="w-2.5 h-2.5 text-[#30D158]" />}
                  {formatMs(selectedOverlayItem.startMs)}–{formatMs(selectedOverlayItem.endMs)}
                </span>
                {onUpdateOverlayTiming && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const playheadMs = Math.round(livePlayheadMsRef.current)
                        const nextStart = Math.max(0, Math.min(safeDuration - 250, playheadMs))
                        const nextEnd =
                          nextStart > selectedOverlayItem.endMs - 250
                            ? Math.min(
                                safeDuration,
                                Math.max(selectedOverlayItem.endMs, nextStart + 4000)
                              )
                            : selectedOverlayItem.endMs
                        onUpdateOverlayTiming(
                          { kind: selectedOverlayItem.kind, id: selectedOverlayItem.id },
                          Math.min(nextStart, nextEnd - 250),
                          nextEnd,
                          true
                        )
                      }}
                      className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-medium bg-[#162944] hover:bg-[#1D385C] text-[#60A5FA] transition-colors"
                      title="Set overlay start time to current playhead"
                    >
                      Set Start
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const playheadMs = Math.round(livePlayheadMsRef.current)
                        const nextEnd = Math.max(250, Math.min(safeDuration, playheadMs))
                        const nextStart =
                          nextEnd < selectedOverlayItem.startMs + 250
                            ? Math.max(0, nextEnd - 4000)
                            : selectedOverlayItem.startMs
                        onUpdateOverlayTiming(
                          { kind: selectedOverlayItem.kind, id: selectedOverlayItem.id },
                          Math.min(nextStart, nextEnd - 250),
                          nextEnd,
                          true
                        )
                      }}
                      className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-medium bg-[#162944] hover:bg-[#1D385C] text-[#60A5FA] transition-colors"
                      title="Set overlay end time to current playhead"
                    >
                      Set End
                    </button>
                  </>
                )}
                {isBlur && onAutoDetectBlurRange && (
                  isAutoScanning ? (
                    <button
                      type="button"
                      onClick={() => onCancelAutoDetectBlur?.()}
                      className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#818CF8]/25 hover:bg-[#FF453A]/25 text-[#C7D2FE] hover:text-[#FF453A] border border-[#818CF8]/45 flex items-center gap-1 transition-colors"
                      title="Click to cancel Auto-Detect scan"
                    >
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      <span>
                        Scanning{autoDetectProgressPct > 0 ? ` ${autoDetectProgressPct}%` : '…'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onAutoDetectBlurRange(selectedOverlayItem.id)}
                      className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#818CF8]/22 hover:bg-[#818CF8]/35 text-[#C7D2FE] border border-[#818CF8]/40 flex items-center gap-1 transition-colors"
                      title="Auto-detect when this sensitive region appears and disappears"
                    >
                      <Sparkles className="w-2.5 h-2.5 text-[#A5B4FC]" />
                      <span>Auto</span>
                    </button>
                  )
                )}
                {onDeleteOverlay && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteOverlay({
                        kind: selectedOverlayItem.kind,
                        id: selectedOverlayItem.id,
                      })
                    }}
                    className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#FF453A]/20 hover:bg-[#FF453A]/30 text-[#FF453A] flex items-center gap-1"
                    title="Delete selected overlay (Delete)"
                  >
                    <Trash2 className="w-2.5 h-2.5" strokeWidth={1.75} />
                    Delete
                  </button>
                )}
              </div>
            )
          })()}

          {/* Selected Caption Pill Quick Bar */}
          {selectedCaptionItem && (
            <div className="flex items-center gap-2 bg-[#1C1C1E] px-2.5 py-1 rounded-[8px] border border-[#22D3EE]/45">
              <span className="flex items-center gap-1 text-[10px] font-semibold text-[#22D3EE] max-w-[160px] truncate">
                <MessageSquareText className="w-3 h-3 shrink-0" />
                <span className="truncate">{selectedCaptionItem.text}</span>
              </span>
              <span className="text-[10px] font-mono tabular-nums text-[#EBEBF5]/65">
                {formatMs(selectedCaptionItem.startTime)}–{formatMs(selectedCaptionItem.endTime)}
              </span>
              {onDeleteCaption && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCaption(selectedCaptionItem.id)
                    onSelectCaption?.(null)
                  }}
                  className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#FF453A]/20 hover:bg-[#FF453A]/30 text-[#FF453A] flex items-center gap-1"
                  title="Delete selected caption"
                >
                  <Trash2 className="w-2.5 h-2.5" strokeWidth={1.75} />
                  Delete
                </button>
              )}
            </div>
          )}

          {/* Selected Background Music Pill Quick Bar */}
          {selectedMusic && musicConfig && onRemoveMusic && (
            <div className="flex items-center gap-2 bg-[#1C1C1E] px-2.5 py-1 rounded-[8px] border border-[#A855F7]/45">
              <span className="flex items-center gap-1 text-[10px] font-semibold text-[#C084FC] max-w-[160px] truncate">
                <Music className="w-3 h-3 shrink-0" />
                <span className="truncate">{musicConfig.name}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  onRemoveMusic()
                  setSelectedMusic(false)
                }}
                className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#FF453A]/20 hover:bg-[#FF453A]/30 text-[#FF453A] flex items-center gap-1"
                title="Remove background music (Delete)"
              >
                <Trash2 className="w-2.5 h-2.5" strokeWidth={1.75} />
                Delete
              </button>
            </div>
          )}

          {/* Range Mark & Speed Ramp */}
          {hasValidSelection && (
            <div className="flex items-center gap-1 bg-[#1C1C1E] px-2 py-0.5 rounded-[8px] border border-white/15">
              <span className="text-[10px] font-mono tabular-nums text-[#EBEBF5]/75 mr-0.5">
                {formatMs(selection.startMs)}–{formatMs(selection.endMs)}
              </span>
              {SPEEDS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => onApplySpeed(sp)}
                  className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-[#0A84FF]/18 hover:bg-[#0A84FF]/30 text-[#0A84FF] transition-colors"
                >
                  {sp}x
                </button>
              ))}
              <button
                type="button"
                onClick={onCutSelection}
                className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-[#FF453A]/18 hover:bg-[#FF453A]/30 text-[#FF453A] transition-colors"
              >
                Cut
              </button>
              <button
                type="button"
                onClick={() => onSelectionChange(null)}
                className="px-1 text-[10px] text-[#EBEBF5]/50 hover:text-white"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {/* Right Timeline Controls: Silence, Timeline Zoom, Reset */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={silenceCount === 0 && !silenceRemoved}
            onClick={onToggleSilenceRemoval}
            className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium border active:scale-[0.98] transition-all ${
              silenceRemoved
                ? 'bg-[#30D158]/18 border-[#30D158]/45 text-[#30D158]'
                : silenceCount > 0
                ? 'bg-[#FF9F0A]/15 border-[#FF9F0A]/40 text-[#FF9F0A] hover:bg-[#FF9F0A]/22'
                : 'bg-[#1C1C1E] border-white/[0.05] text-[#EBEBF5]/30 cursor-not-allowed'
            }`}
            title="Skip silent gaps > 1.5s without clicks"
          >
            {silenceRemoved
              ? `Silence Cut (${silenceCount})`
              : silenceCount > 0
              ? `Remove Silence (${silenceCount})`
              : 'No Silence'}
          </button>

          {/* Segmented Horizontal Timeline Zoom */}
          <div className="apple-segmented flex items-center gap-0.5">
            {TIMELINE_ZOOM_LEVELS.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setTimelineZoom(z)}
                className={`px-2 py-0.5 rounded-[5px] text-[10px] font-mono tabular-nums transition-all ${
                  timelineZoom === z
                    ? 'apple-segmented-active'
                    : 'text-[#EBEBF5]/50 hover:text-[#F5F5F7]'
                }`}
                title={`Zoom timeline ${z}x`}
              >
                {z}x
              </button>
            ))}
          </div>

          {hasAnyEdits && (
            <button
              type="button"
              onClick={onClearEdits}
              className="px-2 py-1 rounded-[8px] text-[11px] text-[#EBEBF5]/55 hover:text-white hover:bg-white/[0.06] border border-white/[0.06] transition-colors"
              title="Reset all cuts, splits, and speed ramps"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Multi-Track Stage: Fixed Left Headers + Scrollable Zoomable Lanes */}
      <div className="flex min-h-0">
        {/* Track Labels Column */}
        <div className="w-[86px] shrink-0 flex flex-col border-r border-white/[0.06] pr-2 mr-2 text-[10px] font-medium text-[#EBEBF5]/55">
          <div className="h-5 flex items-center text-[9px] uppercase tracking-wider text-[#EBEBF5]/30">
            Timecode
          </div>
          <div className="h-8 flex items-center gap-1.5 text-[#EBEBF5]/75">
            <Film className="w-3 h-3 text-[#EBEBF5]/60 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Video</span>
          </div>
          <div className="h-7 flex items-center justify-between gap-1 text-[#EBEBF5]/75 mt-1 pr-1">
            <span className="flex items-center gap-1.5 min-w-0">
              <Sparkles
                className={`w-3 h-3 shrink-0 ${autoZoomEnabled ? 'text-[#0A84FF]' : 'text-[#EBEBF5]/35'}`}
                strokeWidth={1.5}
              />
              <span className="truncate">Zoom</span>
            </span>
            {!autoZoomEnabled && (
              <span
                title="Auto-Zoom disabled in inspector"
                className="text-[8.5px] font-mono px-1 rounded bg-white/[0.07] text-[#EBEBF5]/45 shrink-0"
              >
                Off
              </span>
            )}
          </div>
          <div
            style={{ height: `${overlaysTrackHeightPx}px` }}
            className="flex items-center gap-1.5 text-[#EBEBF5]/75 mt-1"
          >
            <Layers className="w-3 h-3 text-[#A855F7] shrink-0" strokeWidth={1.5} />
            <span className="truncate">Overlays</span>
          </div>
          {safeCaptions.length > 0 && (
            <div className="h-7 flex items-center gap-1.5 text-[#EBEBF5]/75 mt-1">
              <MessageSquareText className="w-3 h-3 text-[#22D3EE] shrink-0" strokeWidth={1.5} />
              <span className="truncate">Captions</span>
            </div>
          )}
          <div className="h-7 flex items-center gap-1.5 text-[#EBEBF5]/75 mt-1">
            <Volume2 className="w-3 h-3 text-[#30D158] shrink-0" strokeWidth={1.5} />
            <span className="truncate">Audio</span>
          </div>
          {musicConfig && (
            <div className="h-7 flex items-center gap-1.5 text-[#EBEBF5]/75 mt-1">
              <Music className="w-3 h-3 text-[#A855F7] shrink-0" strokeWidth={1.5} />
              <span className="truncate">Music</span>
            </div>
          )}
        </div>

        {/* Scrollable Multi-Track Canvas */}
        <div className="flex-1 overflow-x-auto overflow-y-hidden pb-1">
          <div
            ref={lanesRef}
            style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              const t = timeFromClientX(e.clientX)
              if (e.shiftKey) {
                setDragMode('select')
                selectAnchorRef.current = t
                onSelectionChange({ startMs: t, endMs: t })
              } else {
                setDragMode('seek')
                onSeek(t)
              }
            }}
            onPointerMove={(e) => {
              if (zoomDragRef.current) {
                handleZoomBlockPointerMove(e)
                return
              }
              if (overlayDragRef.current) {
                handleOverlayPillPointerMove(e)
                return
              }
              if (captionDragRef.current) {
                handleCaptionPillPointerMove(e)
                return
              }
              if (freezeDragRef.current) {
                handleFreezePillPointerMove(e)
                return
              }
              if (musicDragRef.current) {
                handleMusicPillPointerMove(e)
                return
              }
              if (dragMode === 'none') return
              const t = timeFromClientX(e.clientX)
              if (dragMode === 'select') {
                const a = selectAnchorRef.current
                onSelectionChange({
                  startMs: Math.min(a, t),
                  endMs: Math.max(a, t),
                })
              } else {
                onSeek(t)
              }
            }}
            onPointerUp={(e) => {
              setDragMode('none')
              const down = clipDragDownRef.current
              clipDragDownRef.current = null
              if (down && Math.abs(e.clientX - down.x) <= 4) {
                setSelectedClipId((prev) => (prev === down.id ? null : down.id))
                setSelectedZoomId(null)
                setSelectedFreezeId(null)
                setSelectedMusic(false)
                onSelectOverlay?.(null)
                onSelectCaption?.(null)
              }
            }}
            onPointerCancel={() => {
              setDragMode('none')
              clipDragDownRef.current = null
            }}
            className="relative flex flex-col cursor-pointer"
          >
            {/* Hairline Time Ruler */}
            <div className="relative h-5 border-b border-white/[0.08] text-[9px] font-mono tabular-nums text-[#EBEBF5]/40">
              {rulerTicks.map((t) => {
                const pct = (t / safeDuration) * 100
                return (
                  <div
                    key={t}
                    className="absolute top-0 bottom-0 border-l border-white/[0.09] pl-1 flex items-center pointer-events-none"
                    style={{ left: `${pct}%` }}
                  >
                    {formatRulerTick(t)}
                  </div>
                )
              })}
            </div>

            {/* TRACK 1: Visual Filmstrip Video Clips, Split Boundaries, Markers & Clicks */}
            <div className="relative h-9 bg-[#070709] rounded-lg border border-white/[0.07] overflow-hidden mt-0.5">
              {/* Video Clips */}
              {track1Clips.map((clip) => {
                const startPriorFreezes = safeFreezes.filter((f) => f.sourceMs < clip.startMs)
                const endIncludedFreezes = safeFreezes.filter((f) => f.sourceMs <= clip.endMs)
                const vStart = mapSourceToTimelineTime(clip.startMs, startPriorFreezes)
                const vEnd = mapSourceToTimelineTime(clip.endMs, endIncludedFreezes)
                const left = (vStart / safeDuration) * 100
                const width = Math.max(0.5, ((vEnd - vStart) / safeDuration) * 100)
                const isSelected = selectedClipId === clip.id
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => {
                      clipDragDownRef.current = { id: clip.id, x: e.clientX }
                      if (!e.shiftKey) {
                        setSelectedZoomId(null)
                      }
                    }}
                    title={
                      clip.isCut
                        ? `Cut segment (${clip.cutReason ?? 'manual'}) — click to Restore`
                        : `Clip ${formatMs(clip.startMs)}–${formatMs(clip.endMs)} (${clip.speed}x) — click to Cut/Inspect`
                    }
                    style={{ left: `${left}%`, width: `${width}%` }}
                    className={`absolute top-0.5 bottom-0.5 rounded-md border transition-colors flex items-center px-2 overflow-hidden ${
                      clip.isCut
                        ? 'bg-[#FF453A]/12 border-[#FF453A]/35 opacity-55'
                        : isSelected
                        ? 'theme-video-clip-selected bg-[#20242C] border-[#2580FF] ring-1 ring-[#2580FF]/45'
                        : 'theme-video-clip bg-[#17181D] border-white/[0.11] hover:bg-[#1E2027]'
                    }`}
                  >
                    {!clip.isCut && (
                      <div className="theme-filmstrip-grid absolute inset-0 opacity-20 pointer-events-none" />
                    )}
                    {clip.isCut ? (
                      <span className="relative text-[9px] font-mono text-[#FF453A] line-through truncate">
                        Cut
                      </span>
                    ) : (
                      <span className="theme-clip-duration relative text-[9.5px] font-mono tabular-nums text-[#EBEBF5]/80 truncate">
                        {clip.speed > 1 ? `${clip.speed}x` : formatMs(clip.endMs - clip.startMs)}
                      </span>
                    )}
                  </div>
                )
              })}

              {/* Freeze Frame Ice-Cyan Pills on Track 1 */}
              {safeFreezes.map((frz, fIdx) => {
                const priorDur = safeFreezes
                  .slice(0, fIdx)
                  .reduce((acc, x) => acc + x.durationMs, 0)
                const vStart = frz.sourceMs + priorDur
                const left = Math.min(100, Math.max(0, (vStart / safeDuration) * 100))
                const width = Math.max(1.6, (frz.durationMs / safeDuration) * 100)
                const isSel = selectedFreezeId === frz.id
                return (
                  <div
                    key={frz.id}
                    onPointerDown={(e) => handleFreezePillPointerDown(e, frz, 'move')}
                    onPointerMove={handleFreezePillPointerMove}
                    onPointerUp={(e) => handleFreezePillPointerUp(e, frz)}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`Freeze Frame ${(frz.durationMs / 1000).toFixed(1)}s @ ${formatMs(frz.sourceMs)} — Drag to move, right edge to resize`}
                    className={`theme-freeze-pill absolute top-0.5 bottom-0.5 rounded-md border flex items-center justify-center cursor-grab active:cursor-grabbing z-10 transition-all ${
                      isSel
                        ? 'bg-[#06B6D4] border-white ring-2 ring-[#22D3EE]/60 shadow-[0_0_10px_rgba(34,211,238,0.5)]'
                        : 'bg-[#0891B2]/80 border-[#22D3EE] hover:bg-[#06B6D4]'
                    }`}
                  >
                    <span className="keep-white-text flex items-center gap-1 text-[9px] font-semibold !text-white pointer-events-none px-1.5 truncate">
                      <Snowflake className="w-2.5 h-2.5 shrink-0" />
                      <span>{(frz.durationMs / 1000).toFixed(1)}s</span>
                    </span>
                    <div
                      onPointerDown={(e) => handleFreezePillPointerDown(e, frz, 'right')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-r-md"
                    />
                  </div>
                )
              })}

              {/* Highlight Markers (M) */}
              {(markers || []).map((m, idx) => {
                const pct = Math.min(100, Math.max(0, (m.ts / safeDuration) * 100))
                return (
                  <button
                    key={`m-${m.ts}-${idx}`}
                    type="button"
                    title={`Highlight Marker @ ${formatMs(m.ts)}`}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      onSeek(m.ts)
                    }}
                    className="absolute top-0.5 -translate-x-1/2 w-2 h-2 rotate-45 bg-[#FFD60A] border border-[#0D0D0F] shadow-sm hover:scale-125 transition-transform z-10"
                    style={{ left: `${pct}%` }}
                  />
                )
              })}

              {/* Keystroke subtle ticks */}
              {safeKeystrokes.map((k, idx) => {
                const pct = Math.min(100, Math.max(0, (k.ts / safeDuration) * 100))
                return (
                  <div
                    key={`k-${k.ts}-${idx}`}
                    title={`${k.keys} @ ${formatMs(k.ts)}`}
                    className="absolute bottom-0.5 -translate-x-1/2 w-[3px] h-1.5 rounded-full bg-[#3B82F6]/80 pointer-events-none"
                    style={{ left: `${pct}%` }}
                  />
                )
              })}
            </div>

            {/* TRACK 2: Bright Blue Zoom Pill Blocks (+ subtle connector bridges when Connect Zooms is ON) */}
            <div className="relative h-7 bg-[#070709] rounded-lg border border-white/[0.06] overflow-hidden mt-1">
              {safeSegments.length === 0 && !autoZoomEnabled && (
                <div className="absolute inset-0 flex items-center justify-center text-[10px] text-[#EBEBF5]/30 pointer-events-none">
                  Auto-Zoom disabled in inspector
                </div>
              )}
              {connectZooms &&
                autoZoomEnabled &&
                (() => {
                  const ordered = [...safeSegments].sort((a, b) => a.inStartMs - b.inStartMs)
                  const bridges: JSX.Element[] = []
                  for (let i = 0; i < ordered.length - 1; i++) {
                    const a = ordered[i]
                    const b = ordered[i + 1]
                    if (b.inStartMs - a.outEndMs <= CONNECT_ZOOMS_MAX_GAP_MS) {
                      const aOutMapped = mapSourceToTimelineTime(a.outEndMs, safeFreezes)
                      const bInMapped = mapSourceToTimelineTime(b.inStartMs, safeFreezes)
                      const aRight = Math.min(100, Math.max(0, (aOutMapped / safeDuration) * 100))
                      const bLeft = Math.min(100, Math.max(aRight, (bInMapped / safeDuration) * 100))
                      const bridgeLeft = Math.max(0, aRight - 0.2)
                      const bridgeW = Math.max(0.4, bLeft - bridgeLeft + 0.2)
                      bridges.push(
                        <div
                          key={`bridge-${a.id}-${b.id}`}
                          title="Connected Zoom transition"
                          style={{ left: `${bridgeLeft}%`, width: `${bridgeW}%` }}
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-[3px] rounded-full bg-gradient-to-r from-[#2580FF]/70 via-[#60A5FA]/95 to-[#2580FF]/70 shadow-[0_0_8px_rgba(37,128,255,0.45)]"
                        />
                      )
                    }
                  }
                  return bridges
                })()}
              {[...safeSegments]
                .sort((a, b) => a.inStartMs - b.inStartMs)
                .map((seg, idx, orderedSegs) => {
                  const vIn = mapSourceToTimelineTime(seg.inStartMs, safeFreezes)
                  const vOut = mapSourceToTimelineTime(seg.outEndMs, safeFreezes)
                  const left = Math.min(100, Math.max(0, (vIn / safeDuration) * 100))
                  const right = Math.min(100, Math.max(left, (vOut / safeDuration) * 100))
                  const nextSeg = idx + 1 < orderedSegs.length ? orderedSegs[idx + 1] : null
                  const nextVIn = nextSeg
                    ? mapSourceToTimelineTime(nextSeg.inStartMs, safeFreezes)
                    : safeDuration
                  const nextLeft = nextSeg
                    ? Math.min(100, Math.max(0, (nextVIn / safeDuration) * 100))
                    : 100
                  const maxAllowedW = nextSeg ? Math.max(0.35, nextLeft - left - 0.14) : 100 - left
                  const width = Math.min(maxAllowedW, Math.max(0.4, right - left))
                  const pillWidthPx = (width / 100) * lanesWidthPx
                  const isSel = selectedZoomId === seg.id
                  const effStrength = (seg.strength ?? globalZoomStrength).toFixed(1)

                  return (
                    <div
                      key={seg.id}
                      onPointerDown={(e) => handleZoomBlockPointerDown(e, seg, 'move')}
                      onPointerMove={handleZoomBlockPointerMove}
                      onPointerUp={(e) => handleZoomBlockPointerUp(e, seg)}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`Zoom ${effStrength}x — Drag to move, edges to resize, click to edit`}
                      className={`group/zoom absolute top-0.5 bottom-0.5 rounded-full border flex items-center justify-center cursor-grab active:cursor-grabbing transition-all ${
                        !autoZoomEnabled
                          ? 'opacity-30 bg-[#2C2C2E] border-white/10'
                          : isSel
                          ? 'theme-zoom-pill bg-[#2580FF] border-[#93C5FD] ring-2 ring-[#2580FF]/45 shadow-[0_0_12px_rgba(37,128,255,0.45)]'
                          : 'theme-zoom-pill bg-[#2580FF]/35 border-[#3B82F6] hover:bg-[#2580FF]/50'
                      }`}
                    >
                      {/* Left Resize Handle */}
                      <div
                        onPointerDown={(e) => handleZoomBlockPointerDown(e, seg, 'left')}
                        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 rounded-l-full"
                      />
                      {pillWidthPx >= 36 && (
                        <span className="keep-white-text text-[9.5px] font-mono tabular-nums font-semibold !text-white pointer-events-none px-2 truncate">
                          {effStrength}x
                        </span>
                      )}
                      {/* Right Resize Handle */}
                      <div
                        onPointerDown={(e) => handleZoomBlockPointerDown(e, seg, 'right')}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 rounded-r-full"
                      />
                    </div>
                  )
                })}
            </div>

            {/* TRACK 3: Unified Overlays & Live Annotations Track (with dedicated non-overlapping Privacy Blur lane) */}
            <div
              style={{ height: `${overlaysTrackHeightPx}px` }}
              className="relative bg-[#070709] rounded-lg border border-white/[0.06] overflow-hidden mt-1 flex flex-col justify-center gap-[2px] py-[2px]"
            >
              {safeOverlays.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center text-[10px] text-[#EBEBF5]/28 pointer-events-none">
                  Add blur, arrows, badges, or Ctrl+D live drawings
                </div>
              )}
              {overlayLanes.map((lane, laneIdx) => (
                <div
                  key={`${lane.kind}-${laneIdx}`}
                  className={`relative w-full ${
                    overlayLanes.length <= 1 ? 'h-full' : 'h-[22px]'
                  }`}
                >
                  {lane.items.map((item) => {
                    const left = Math.min(100, Math.max(0, (item.startMs / safeDuration) * 100))
                    const right = Math.min(100, Math.max(left, (item.endMs / safeDuration) * 100))
                    const width = Math.max(1.5, right - left)
                    const isSel =
                      selectedOverlay?.kind === item.kind && selectedOverlay?.id === item.id
                    const durLabel = `${((item.endMs - item.startMs) / 1000).toFixed(1)}s`
                    return (
                      <div
                        key={`${item.kind}-${item.id}`}
                        onPointerDown={(e) => handleOverlayPillPointerDown(e, item, 'move')}
                        onPointerMove={handleOverlayPillPointerMove}
                        onPointerUp={(e) => handleOverlayPillPointerUp(e, item)}
                        style={{
                          left: `${left}%`,
                          width: `${width}%`,
                          backgroundColor: isSel ? `${item.color}4D` : `${item.color}26`,
                          borderColor: isSel ? '#FFFFFF' : item.color,
                        }}
                        title={`${item.label} (${formatMs(item.startMs)}–${formatMs(item.endMs)} · ${durLabel}) — Click to select, drag to move, edges to trim`}
                        className={`absolute top-0 bottom-0 rounded-full border flex items-center justify-center gap-1 cursor-grab active:cursor-grabbing transition-[background-color,border-color,box-shadow] ${
                          isSel
                            ? 'ring-2 ring-[#2580FF]/55 shadow-[0_0_12px_rgba(37,128,255,0.4)] z-10'
                            : 'hover:brightness-125'
                        }`}
                      >
                        <div
                          onPointerDown={(e) => handleOverlayPillPointerDown(e, item, 'left')}
                          className="absolute left-0 top-0 bottom-0 w-2 max-w-[30%] cursor-ew-resize hover:bg-white/35 rounded-l-full z-10"
                          title="Drag to adjust start time"
                        />
                        <span className="flex items-center gap-1 text-[9.5px] font-medium text-white pointer-events-none px-2.5 truncate">
                          <OverlayMiniIcon subType={item.subType} />
                          <span className="truncate">{item.label}</span>
                          {isSel && (
                            <span className="font-mono text-[8.5px] text-white/75 ml-0.5">
                              {durLabel}
                            </span>
                          )}
                        </span>
                        <div
                          onPointerDown={(e) => handleOverlayPillPointerDown(e, item, 'right')}
                          className="absolute right-0 top-0 bottom-0 w-2 max-w-[30%] cursor-ew-resize hover:bg-white/35 rounded-r-full z-10"
                          title="Drag to adjust end time"
                        />
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>

            {/* TRACK 3.5: Synced Captions Track (shown when captions exist) */}
            {safeCaptions.length > 0 && (
              <div className="relative h-7 bg-[#070709] rounded-lg border border-white/[0.06] overflow-hidden mt-1">
                {safeCaptions.map((cap) => {
                  const left = Math.min(100, Math.max(0, (cap.startTime / safeDuration) * 100))
                  const right = Math.min(100, Math.max(left, (cap.endTime / safeDuration) * 100))
                  const width = Math.max(1.5, right - left)
                  const isSel = selectedCaptionId === cap.id
                  return (
                    <div
                      key={cap.id}
                      onPointerDown={(e) => handleCaptionPillPointerDown(e, cap, 'move')}
                      onPointerMove={handleCaptionPillPointerMove}
                      onPointerUp={(e) => handleCaptionPillPointerUp(e, cap)}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${cap.text} (${formatMs(cap.startTime)}–${formatMs(cap.endTime)})`}
                      className={`absolute top-0.5 bottom-0.5 rounded-full border flex items-center justify-center cursor-grab active:cursor-grabbing transition-all ${
                        isSel
                          ? 'bg-[#22D3EE]/35 border-white ring-2 ring-[#22D3EE]/55 z-10'
                          : 'bg-[#14B8A6]/22 border-[#22D3EE]/70 hover:bg-[#14B8A6]/35'
                      }`}
                    >
                      <div
                        onPointerDown={(e) => handleCaptionPillPointerDown(e, cap, 'left')}
                        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 rounded-l-full"
                      />
                      <span className="text-[9.5px] font-medium text-white pointer-events-none px-2 truncate">
                        {cap.text}
                      </span>
                      <div
                        onPointerDown={(e) => handleCaptionPillPointerDown(e, cap, 'right')}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 rounded-r-full"
                      />
                    </div>
                  )
                })}
              </div>
            )}

            {/* TRACK 4: Audio Micro-Waveform Bar Graph */}
            <div className="relative h-7 bg-[#070709] rounded-lg border border-white/[0.06] overflow-hidden mt-1 flex items-center px-0.5 gap-[1.5px]">
              {waveformData.bars.map((amp, i) => (
                <div
                  key={i}
                  className="flex-1 flex items-center justify-center h-full pointer-events-none"
                >
                  <div
                    className={`w-full rounded-full ${
                      waveformData.isSimulated
                        ? 'theme-waveform-bar-sim bg-[#30D158]/25'
                        : 'theme-waveform-bar bg-[#30D158]/60'
                    }`}
                    style={{ height: `${Math.round(amp * 84)}%` }}
                  />
                </div>
              ))}

              {/* Cut overlays on Audio Track */}
              {safeCuts.map((c) => {
                const left = Math.min(100, Math.max(0, (c.startMs / safeDuration) * 100))
                const right = Math.min(100, Math.max(left, (c.endMs / safeDuration) * 100))
                return (
                  <div
                    key={`aud-cut-${c.id}`}
                    className="absolute top-0 bottom-0 bg-[#FF453A]/22 border-x border-[#FF453A]/55 pointer-events-none"
                    style={{ left: `${left}%`, width: `${right - left}%` }}
                  />
                )
              })}
            </div>

            {/* TRACK 5: Background Music Track (Trim & Drag Start/End Offset) */}
            {musicConfig && (
              <div className="relative h-7 bg-[#070709] rounded-lg border border-white/[0.06] overflow-hidden mt-1">
                {(() => {
                  const mStart = Math.max(0, musicConfig.startOffsetMs || 0)
                  const mEnd = Math.min(safeDuration, musicConfig.endOffsetMs ?? safeDuration)
                  const left = Math.min(100, Math.max(0, (mStart / safeDuration) * 100))
                  const width = Math.max(2, ((mEnd - mStart) / safeDuration) * 100)
                  const bars = musicConfig.miniBars ?? []
                  return (
                    <div
                      onPointerDown={(e) => handleMusicPillPointerDown(e, musicConfig, 'move')}
                      onPointerMove={handleMusicPillPointerMove}
                      onPointerUp={handleMusicPillPointerUp}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${musicConfig.name} (${formatMs(mStart)}–${formatMs(mEnd)}) — Click to select, drag to shift, edges to trim`}
                      className={`theme-music-pill absolute top-0.5 bottom-0.5 rounded-full border flex items-center cursor-grab active:cursor-grabbing overflow-hidden px-2 transition-colors ${
                        selectedMusic
                          ? 'border-white bg-[#7E22CE]/55 ring-2 ring-[#A855F7]/55 z-10'
                          : 'border-[#A855F7] bg-[#7E22CE]/35 hover:bg-[#7E22CE]/48'
                      }`}
                    >
                      <div
                        onPointerDown={(e) => handleMusicPillPointerDown(e, musicConfig, 'left')}
                        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 rounded-l-full z-10"
                      />
                      {bars.length > 0 && (
                        <div className="absolute inset-0 flex items-center gap-[2px] px-2 opacity-30 pointer-events-none">
                          {bars.map((v, idx) => (
                            <div
                              key={idx}
                              className="flex-1 bg-[#E9D5FF] rounded-full"
                              style={{ height: `${Math.round(v * 70)}%` }}
                            />
                          ))}
                        </div>
                      )}
                      <span className="keep-white-text relative z-10 flex items-center gap-1 text-[9.5px] font-medium !text-white pointer-events-none truncate">
                        <Music className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{musicConfig.name}</span>
                      </span>
                      <div
                        onPointerDown={(e) => handleMusicPillPointerDown(e, musicConfig, 'right')}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 rounded-r-full z-10"
                      />
                    </div>
                  )
                })()}
              </div>
            )}

            {/* Active Selection Range Overlay */}
            {selection && selection.endMs > selection.startMs && (
              <div
                className="absolute top-5 bottom-0 bg-[#0A84FF]/12 border-x border-[#0A84FF] pointer-events-none z-10"
                style={{
                  left: `${(selection.startMs / safeDuration) * 100}%`,
                  width: `${((selection.endMs - selection.startMs) / safeDuration) * 100}%`,
                }}
              />
            )}

            {/* Slim Final Cut Pro Apple Red Playhead Needle with Interactive Top Cap Handle (GPU translate3d) */}
            <div
              ref={playheadNeedleRef}
              className="absolute left-0 top-0 bottom-0 -ml-[0.75px] w-[1.5px] bg-[#FF453A] shadow-[0_0_8px_rgba(255,69,58,0.65)] pointer-events-none z-20 will-change-transform"
            >
              <div
                title="Drag to scrub playhead"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                  playheadDragRef.current = true
                  const t = timeFromClientX(e.clientX)
                  applyPlayheadDom(t)
                  onSeek(t)
                }}
                onPointerMove={(e) => {
                  if (!playheadDragRef.current) return
                  e.stopPropagation()
                  const t = timeFromClientX(e.clientX)
                  applyPlayheadDom(t)
                  onSeek(t)
                }}
                onPointerUp={(e) => {
                  if (!playheadDragRef.current) return
                  e.stopPropagation()
                  playheadDragRef.current = false
                }}
                onPointerCancel={() => {
                  playheadDragRef.current = false
                }}
                className="pointer-events-auto cursor-ew-resize absolute top-0 left-1/2 -translate-x-1/2 w-3 h-5 flex items-start justify-center z-30"
              >
                <div className="w-2.5 h-2.5 bg-[#FF453A] border border-white/80 rounded-t-[2px] rounded-b-full shadow" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default memo(TimelineScrubber)
