import { ChangeEvent, memo, useMemo, useRef, useState } from 'react'
import {
  Image as ImageIcon,
  MousePointer2,
  Video,
  AudioLines,
  Settings,
  Sparkles,
  Upload,
  Trash2,
  Lock,
  ArrowUpRight,
  CircleDot,
  Type,
  Bookmark,
  Check,
  Volume2,
  Scissors,
  Keyboard,
  Play,
  RefreshCw,
  Copy,
  X,
  Layers,
  Smartphone,
  MessageSquareText,
  FileUp,
  Wand2,
  Eye,
  Sun,
  Monitor,
  Music,
  Snowflake,
  RotateCcw,
  KeyRound,
  FileAudio,
  Download,
} from 'lucide-react'
import { useEffect } from 'react'
import {
  CLICK_SOUND_PRESETS,
  playClickSoundPreview,
  playSwooshSound,
} from '../utils/soundFx'
import {
  BACKGROUND_PRESETS,
  BlurRegion,
  CALLOUT_COLOR_PRESETS,
  CLICK_EFFECT_COLOR_PRESETS,
  CalloutKind,
  CanvasCallout,
  CaptionStyle,
  CaptionDirection,
  ClickEffectStyle,
  CursorClickAnimStyle,
  CursorStyle,
  DeviceFrameFinish,
  DeviceFrameKind,
  EditorSettings,
  LiveAnnotation,
  MobileLayoutPreset,
  PerspectiveTiltMode,
  SpotlightRegion,
  SpotlightShape,
  WEBCAM_GLOW_COLOR_PRESETS,
  WebcamCorner,
  WebcamPositionPreset,
  getWebcamPresetNorm,
  hasSavedBrandPreset,
  isMobileAspectRatio,
  isWebcamCornerPreset,
  loadBrandPresetFromStorage,
  normalizeAdvancedEnabled,
  resolveCanvasDimensions,
  resolveEffectiveWebcamAnchor,
  saveBrandPresetToStorage,
} from '../utils/autoZoom'
import {
  CaptionSegment,
  formatCaptionsToSrt,
  formatSecTimestampShort,
  formatTranscriptToSrt,
  rebuildWordsFromText,
  resolveEffectiveDirection,
} from '../utils/captions'
import {
  BUILT_IN_MUSIC_LOOPS,
  BackgroundMusicConfig,
  BuiltInMusicLoopId,
} from '../utils/musicEngine'

type InspectorTab = 'scene' | 'cursor' | 'camera' | 'mobile' | 'captions' | 'audio' | 'settings'
type BackgroundCategory = 'wallpaper' | 'gradient' | 'color'

interface EditorSidebarProps {
  settings: EditorSettings
  onChange: (next: EditorSettings) => void
  clickCount: number
  segmentCount: number
  keystrokeCount: number
  hasWebcam: boolean
  blurRegions: BlurRegion[]
  onUpdateBlur?: (next: BlurRegion) => void
  onRemoveBlur: (id: string) => void
  onClearBlurs: () => void
  spotlightRegions?: SpotlightRegion[]
  onUpdateSpotlight?: (next: SpotlightRegion) => void
  onRemoveSpotlight?: (id: string) => void
  onClearSpotlights?: () => void
  spotlightToolActive?: boolean
  onToggleSpotlightTool?: () => void
  musicConfig?: BackgroundMusicConfig | null
  musicLoading?: boolean
  onSelectBuiltInMusic?: (presetId: BuiltInMusicLoopId) => void
  onImportMusicFile?: () => void
  onUpdateMusicConfig?: (next: BackgroundMusicConfig) => void
  onRemoveMusic?: () => void
  callouts: CanvasCallout[]
  onUpdateCallout: (next: CanvasCallout) => void
  onRemoveCallout: (id: string) => void
  onClearCallouts: () => void
  liveAnnotations?: LiveAnnotation[]
  onUpdateLiveAnnotation?: (next: LiveAnnotation) => void
  onRemoveLiveAnnotation?: (id: string) => void
  selectedOverlay?: { kind: 'blur' | 'spotlight' | 'callout' | 'live' | 'fullcam'; id: string } | null
  onSelectOverlay?: (
    ref: { kind: 'blur' | 'spotlight' | 'callout' | 'live' | 'fullcam'; id: string } | null
  ) => void
  onDuplicateOverlay?: (ref: {
    kind: 'blur' | 'spotlight' | 'callout' | 'live' | 'fullcam'
    id: string
  }) => void
  captions?: CaptionSegment[]
  selectedCaptionId?: string | null
  onSelectCaption?: (id: string | null) => void
  onUpdateCaption?: (next: CaptionSegment, commit?: boolean) => void
  onDeleteCaption?: (id: string) => void
  onClearCaptions?: () => void
  onSeekToMs?: (timeMs: number) => void
  onAutoTranscribe?: (opts?: {
    model?: 'whisper-large-v3-turbo' | 'whisper-large-v3'
    language?: string
  }) => void
  transcribing?: boolean
  transcribeProgress?: { pct: number; stage: string } | null
  transcribeStatus?: string | null
  onImportSrt?: (srtText: string) => void
  onSyncPastedScript?: (scriptText: string) => void
  showMobileSafeZone?: boolean
  onToggleMobileSafeZone?: () => void
  focusTabRequest?: { tab: InspectorTab; nonce: number } | null
  silenceCount?: number
  silenceRemoved?: boolean
  onToggleSilenceRemoval?: () => void
  blurToolActive?: boolean
  onToggleBlurTool?: () => void
  calloutToolKind?: CalloutKind | null
  onSelectCalloutTool?: (kind: CalloutKind | null) => void
  onOpenSettings?: (tab?: 'general' | 'recording' | 'motion' | 'transcription' | 'shortcuts' | 'account') => void
  nativeCursorHidden?: boolean
  onRegenerateSmartZooms?: () => void
  onSelectWebcamPreset?: (preset: WebcamPositionPreset) => void
  fullCamCount?: number
  onAddFullCamAtPlayhead?: () => void
}

// Offline SVG mesh wallpapers encoded cleanly as data URIs (10 curated swatches for 5-column grid)
const BUILTIN_WALLPAPERS: Array<{ id: string; name: string; dataUrl: string }> = [
  {
    id: 'wp-studio-mesh',
    name: 'Studio Mesh',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><radialGradient id="a" cx="20%" cy="20%" r="70%"><stop offset="0%" stop-color="#2580FF" stop-opacity="0.72"/><stop offset="100%" stop-color="#090B14" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="85%" cy="75%" r="65%"><stop offset="0%" stop-color="#7C3AED" stop-opacity="0.68"/><stop offset="100%" stop-color="#090B14" stop-opacity="0"/></radialGradient><radialGradient id="c" cx="55%" cy="15%" r="50%"><stop offset="0%" stop-color="#06B6D4" stop-opacity="0.45"/><stop offset="100%" stop-color="#090B14" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="#090B14"/><rect width="1600" height="900" fill="url(#a)"/><rect width="1600" height="900" fill="url(#b)"/><rect width="1600" height="900" fill="url(#c)"/></svg>`
      ),
  },
  {
    id: 'wp-sequoia-dusk',
    name: 'Cobalt Dusk',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0B1221"/><stop offset="50%" stop-color="#1D3557"/><stop offset="100%" stop-color="#0F172A"/></linearGradient><radialGradient id="glow" cx="72%" cy="28%" r="55%"><stop offset="0%" stop-color="#38BDF8" stop-opacity="0.55"/><stop offset="100%" stop-color="#0F172A" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="url(#g)"/><rect width="1600" height="900" fill="url(#glow)"/><path d="M0 640 Q420 510 860 620 T1600 540 L1600 900 L0 900 Z" fill="#070B14" opacity="0.55"/></svg>`
      ),
  },
  {
    id: 'wp-crimson-horizon',
    name: 'Warm Silk',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><radialGradient id="r1" cx="25%" cy="80%" r="65%"><stop offset="0%" stop-color="#F97316" stop-opacity="0.65"/><stop offset="100%" stop-color="#140C18" stop-opacity="0"/></radialGradient><radialGradient id="r2" cx="80%" cy="20%" r="65%"><stop offset="0%" stop-color="#EC4899" stop-opacity="0.6"/><stop offset="100%" stop-color="#140C18" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="#140C18"/><rect width="1600" height="900" fill="url(#r1)"/><rect width="1600" height="900" fill="url(#r2)"/></svg>`
      ),
  },
  {
    id: 'wp-emerald-noir',
    name: 'Aurora Pine',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><radialGradient id="e1" cx="30%" cy="30%" r="70%"><stop offset="0%" stop-color="#10B981" stop-opacity="0.55"/><stop offset="100%" stop-color="#061210" stop-opacity="0"/></radialGradient><radialGradient id="e2" cx="85%" cy="70%" r="60%"><stop offset="0%" stop-color="#0EA5E9" stop-opacity="0.45"/><stop offset="100%" stop-color="#061210" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="#061210"/><rect width="1600" height="900" fill="url(#e1)"/><rect width="1600" height="900" fill="url(#e2)"/></svg>`
      ),
  },
  {
    id: 'wp-velvet-violet',
    name: 'Velvet Violet',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><radialGradient id="v1" cx="15%" cy="30%" r="65%"><stop offset="0%" stop-color="#A855F7" stop-opacity="0.65"/><stop offset="100%" stop-color="#0C0714" stop-opacity="0"/></radialGradient><radialGradient id="v2" cx="80%" cy="80%" r="65%"><stop offset="0%" stop-color="#3B82F6" stop-opacity="0.55"/><stop offset="100%" stop-color="#0C0714" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="#0C0714"/><rect width="1600" height="900" fill="url(#v1)"/><rect width="1600" height="900" fill="url(#v2)"/></svg>`
      ),
  },
  {
    id: 'wp-mac-sonoma',
    name: 'Sonoma Hills',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><linearGradient id="s0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1A2E35"/><stop offset="50%" stop-color="#2D5A5E"/><stop offset="100%" stop-color="#1E3A5F"/></linearGradient></defs><rect width="1600" height="900" fill="url(#s0)"/><path d="M0 580 Q380 430 820 550 T1600 470 L1600 900 L0 900 Z" fill="#132A33" opacity="0.72"/><path d="M0 710 Q520 590 1040 690 T1600 620 L1600 900 L0 900 Z" fill="#0B1820" opacity="0.82"/></svg>`
      ),
  },
  {
    id: 'wp-nordic-frost',
    name: 'Nordic Ice',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><linearGradient id="n0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E2E8F0"/><stop offset="55%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#94A3B8"/></linearGradient><radialGradient id="n1" cx="75%" cy="25%" r="55%"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.75"/><stop offset="100%" stop-color="#CBD5E1" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="url(#n0)"/><rect width="1600" height="900" fill="url(#n1)"/></svg>`
      ),
  },
  {
    id: 'wp-amber-clay',
    name: 'Copper Canyon',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><radialGradient id="c1" cx="70%" cy="25%" r="70%"><stop offset="0%" stop-color="#F59E0B" stop-opacity="0.58"/><stop offset="100%" stop-color="#1F1209" stop-opacity="0"/></radialGradient><radialGradient id="c2" cx="20%" cy="75%" r="60%"><stop offset="0%" stop-color="#DC2626" stop-opacity="0.45"/><stop offset="100%" stop-color="#1F1209" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="#1F1209"/><rect width="1600" height="900" fill="url(#c1)"/><rect width="1600" height="900" fill="url(#c2)"/></svg>`
      ),
  },
  {
    id: 'wp-midnight-carbon',
    name: 'Carbon Silk',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><radialGradient id="k1" cx="50%" cy="0%" r="80%"><stop offset="0%" stop-color="#3F3F46" stop-opacity="0.55"/><stop offset="100%" stop-color="#09090B" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="#09090B"/><rect width="1600" height="900" fill="url(#k1)"/></svg>`
      ),
  },
  {
    id: 'wp-pastel-bloom',
    name: 'Iris Bloom',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><defs><linearGradient id="p0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#312E81"/><stop offset="50%" stop-color="#6366F1"/><stop offset="100%" stop-color="#EC4899"/></linearGradient><radialGradient id="p1" cx="30%" cy="25%" r="55%"><stop offset="0%" stop-color="#FDE68A" stop-opacity="0.4"/><stop offset="100%" stop-color="#6366F1" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="url(#p0)"/><rect width="1600" height="900" fill="url(#p1)"/></svg>`
      ),
  },
]

const SOLID_COLOR_SWATCHES = [
  { id: 'solid-obsidian', hex: '#111118', label: 'Obsidian' },
  { id: '#000000', hex: '#000000', label: 'Pure Black' },
  { id: '#18181B', hex: '#18181B', label: 'Graphite' },
  { id: '#0F172A', hex: '#0F172A', label: 'Deep Navy' },
  { id: '#1E1B4B', hex: '#1E1B4B', label: 'Indigo Night' },
  { id: '#064E3B', hex: '#064E3B', label: 'Pine' },
  { id: '#3B0764', hex: '#3B0764', label: 'Plum' },
  { id: '#450A0A', hex: '#450A0A', label: 'Burgundy' },
  { id: '#334155', hex: '#334155', label: 'Slate' },
  { id: 'solid-chalk', hex: '#E2E8F0', label: 'Warm Chalk' },
]

const CURSOR_STYLE_ITEMS: Array<{ id: CursorStyle; label: string }> = [
  { id: 'classic', label: 'Classic Black Arrow' },
  { id: 'hollow-pointer', label: 'Sleek Hollow Pointer' },
  { id: 'white-arrow', label: 'Sharp White Arrow' },
  { id: 'touch-dot', label: 'Soft Touch Dot' },
  { id: 'macos-pointer', label: 'Bold macOS Pointer' },
  { id: 'modern-chevron', label: 'Modern Chevron Arrow' },
  { id: 'pointing-hand', label: 'Pointing Hand' },
  { id: 'minimal-geo', label: 'Minimalist Geometric' },
]

const CLICK_EFFECT_ITEMS: Array<{ id: ClickEffectStyle; label: string }> = [
  { id: 'double-ring', label: 'Double Ring' },
  { id: 'solid-pulse', label: 'Solid Pulse' },
  { id: 'bullseye', label: 'Bullseye' },
  { id: 'starburst', label: 'Starburst' },
]

function CursorStyleGlyphSvg({ style }: { style: CursorStyle }) {
  switch (style) {
    case 'hollow-pointer':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M5 3L5 19L9.8 14.5L17.5 13.8Z" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )
    case 'white-arrow':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M5 2.5L5 19.5L9.4 15.2L12.6 21.5L15 20.3L11.8 14.1L17.5 13.5Z" fill="#FFFFFF" stroke="#111827" strokeWidth="1.65" strokeLinejoin="round" />
        </svg>
      )
    case 'touch-dot':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="6.5" fill="#FFFFFF" stroke="#111827" strokeWidth="2" />
        </svg>
      )
    case 'macos-pointer':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M5 2.5L5 20L9.5 15.6L13.2 22L16.2 20.5L12.5 14.1L18.5 13.7Z" fill="#FFFFFF" stroke="#000000" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
      )
    case 'modern-chevron':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M4 3L9.5 20.5L12.5 14L19.5 12.2Z" fill="#FFFFFF" stroke="#09090B" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      )
    case 'pointing-hand':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M10 3.2C10 2.5 10.6 2 11.3 2C12 2 12.6 2.5 12.6 3.2V9.5C13.6 9 14.8 9.4 15.2 10.3C16.1 9.9 17.2 10.3 17.6 11.2C18.4 10.9 19.4 11.5 19.4 12.4V16.8C19.4 19.6 17.2 21.5 14.5 21.5H11.1C9.2 21.5 7.5 20.3 6.6 18.6L4.8 15.1C4.4 14.3 4.8 13.4 5.6 13.1C6.3 12.8 7.1 13.1 7.6 13.8L8.8 15.4V3.2H10Z" fill="#FFFFFF" stroke="#09090B" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      )
    case 'minimal-geo':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M5 3L7.5 19L11.4 13.8L18 11.5Z" fill="#18181B" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )
    case 'classic':
    default:
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
          <path d="M5 2.5L5 19.5L9.5 15.2L12.8 21.5L15.4 20.2L12.1 14L17.6 13.5Z" fill="#09090B" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )
  }
}

function ClickEffectGlyphSvg({ style, color }: { style: ClickEffectStyle; color: string }) {
  switch (style) {
    case 'solid-pulse':
      return (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="7.5" fill={color} fillOpacity="0.45" />
          <circle cx="12" cy="12" r="3" fill={color} />
        </svg>
      )
    case 'bullseye':
      return (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.4" strokeOpacity="0.7" />
          <circle cx="12" cy="12" r="5.5" stroke={color} strokeWidth="1.5" strokeOpacity="0.88" />
          <circle cx="12" cy="12" r="2" fill={color} />
        </svg>
      )
    case 'starburst':
      return (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round">
          <line x1="12" y1="3" x2="12" y2="6.5" />
          <line x1="12" y1="17.5" x2="12" y2="21" />
          <line x1="3" y1="12" x2="6.5" y2="12" />
          <line x1="17.5" y1="12" x2="21" y2="12" />
          <line x1="5.6" y1="5.6" x2="8.1" y2="8.1" />
          <line x1="15.9" y1="15.9" x2="18.4" y2="18.4" />
          <line x1="18.4" y1="5.6" x2="15.9" y2="8.1" />
          <line x1="8.1" y1="15.9" x2="5.6" y2="18.4" />
        </svg>
      )
    case 'double-ring':
    default:
      return (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth="1.5" />
          <circle cx="12" cy="12" r="4.8" stroke={color} strokeWidth="1.5" strokeOpacity="0.65" />
        </svg>
      )
  }
}

const CORNERS: Array<{ id: WebcamCorner; label: string }> = [
  { id: 'top-left', label: 'TL' },
  { id: 'top-right', label: 'TR' },
  { id: 'bottom-left', label: 'BL' },
  { id: 'bottom-right', label: 'BR' },
]

const SIDE_PRESETS: Array<{ id: WebcamPositionPreset; label: string }> = [
  { id: 'left', label: 'Left' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'right', label: 'Right' },
]

function SliderControl({
  label,
  valueLabel,
  min,
  max,
  step = 1,
  value,
  onChange,
  centered = false,
}: {
  label: string
  valueLabel: string
  min: number
  max: number
  step?: number
  value: number
  onChange: (val: number) => void
  centered?: boolean
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100))
  const fillLeftPct = centered ? Math.min(50, pct) : 0
  const fillWidthPct = centered ? Math.abs(pct - 50) : pct
  return (
    <div className="relative h-8 rounded-[10px] bg-[#1E1E23] border border-white/[0.06] overflow-hidden select-none group">
      {centered && (
        <div
          className="absolute inset-y-1 left-1/2 w-px bg-white/[0.14] pointer-events-none"
          aria-hidden="true"
        />
      )}
      {/* Filled Pill Bar */}
      <div
        className={`absolute inset-y-0 bg-[#2580FF]/30 transition-[width,left] duration-75 pointer-events-none ${
          centered
            ? pct >= 50
              ? 'border-r border-[#3B82F6]/65'
              : 'border-l border-[#3B82F6]/65'
            : 'border-r border-[#3B82F6]/65'
        }`}
        style={{ left: `${fillLeftPct}%`, width: `${fillWidthPct}%` }}
      />
      {/* Label + Numeric Readout */}
      <div className="relative z-10 h-full px-3 flex items-center justify-between pointer-events-none">
        <span className="text-[11.5px] font-medium text-[#F5F5F7]/90 group-hover:text-white transition-colors">
          {label}
        </span>
        <span className="font-mono tabular-nums text-[11px] font-medium text-[#EBEBF5]/70">
          {valueLabel}
        </span>
      </div>
      {/* Transparent Interactive Range Overlay */}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="absolute inset-0 z-20 w-full h-full opacity-0 cursor-ew-resize"
      />
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onToggle,
}: {
  label: string
  hint?: string
  checked: boolean
  onToggle: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5">
      <div className="min-w-0">
        <div className="text-[12px] font-medium text-[#F5F5F7] truncate">{label}</div>
        {hint && <div className="text-[10.5px] text-[#EBEBF5]/45 leading-tight">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`toggle shrink-0 ${checked ? 'bg-[#2580FF]' : 'bg-[#2C2C2E]'}`}
      >
        <span className={`toggle-thumb ${checked ? 'translate-x-4' : 'translate-x-0'}`} />
      </button>
    </div>
  )
}

type AdvancedTabKey = 'scene' | 'cursor' | 'camera' | 'mobile' | 'audio'

function InspectorTabHeader({
  title,
  advanced,
  onToggleAdvanced,
}: {
  title: string
  advanced: boolean
  onToggleAdvanced: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-[15px] font-semibold text-white tracking-[-0.015em]">{title}</h2>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleAdvanced}
          className="flex items-center gap-1.5 text-[11px] font-medium text-[#EBEBF5]/60 hover:text-white transition-colors"
        >
          <span>Advanced</span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={advanced}
          aria-label={`Toggle Advanced ${title} controls`}
          onClick={onToggleAdvanced}
          className={`toggle scale-[0.84] origin-right shrink-0 ${
            advanced ? 'bg-[#2580FF]' : 'bg-[#2C2C2E]'
          }`}
        >
          <span className={`toggle-thumb ${advanced ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>
      </div>
    </div>
  )
}

function AdvancedSection({
  open,
  children,
}: {
  open: boolean
  children: React.ReactNode
}) {
  return (
    <div
      aria-hidden={!open}
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
        open
          ? 'grid-rows-[1fr] opacity-100'
          : 'grid-rows-[0fr] opacity-0 pointer-events-none -mt-4'
      }`}
    >
      <div className={`overflow-hidden min-h-0 ${open ? 'visible' : 'invisible'}`}>
        <div className="pt-1 space-y-4">
          <div className="h-px bg-white/[0.06]" />
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#EBEBF5]/40">
            Advanced
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

function EditorSidebar({
  settings,
  onChange,
  clickCount,
  segmentCount,
  keystrokeCount,
  hasWebcam,
  blurRegions,
  onUpdateBlur,
  onRemoveBlur,
  onClearBlurs,
  spotlightRegions = [],
  onUpdateSpotlight,
  onRemoveSpotlight,
  onClearSpotlights,
  spotlightToolActive = false,
  onToggleSpotlightTool,
  musicConfig = null,
  musicLoading = false,
  onSelectBuiltInMusic,
  onImportMusicFile,
  onUpdateMusicConfig,
  onRemoveMusic,
  callouts,
  onUpdateCallout,
  onRemoveCallout,
  onClearCallouts,
  liveAnnotations = [],
  onUpdateLiveAnnotation,
  onRemoveLiveAnnotation,
  selectedOverlay = null,
  onSelectOverlay,
  onDuplicateOverlay,
  captions = [],
  selectedCaptionId = null,
  onSelectCaption,
  onUpdateCaption,
  onDeleteCaption,
  onClearCaptions,
  onSeekToMs,
  onAutoTranscribe,
  transcribing = false,
  transcribeProgress = null,
  transcribeStatus = null,
  onImportSrt,
  onSyncPastedScript,
  showMobileSafeZone = false,
  onToggleMobileSafeZone,
  focusTabRequest = null,
  silenceCount = 0,
  silenceRemoved = false,
  onToggleSilenceRemoval,
  blurToolActive = false,
  onToggleBlurTool,
  calloutToolKind = null,
  onSelectCalloutTool,
  onOpenSettings,
  nativeCursorHidden = true,
  onRegenerateSmartZooms,
  onSelectWebcamPreset,
  fullCamCount = 0,
  onAddFullCamAtPlayhead,
}: EditorSidebarProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('scene')
  const advancedTabs = normalizeAdvancedEnabled(settings.advancedEnabled)
  const toggleAdvancedTab = (tab: AdvancedTabKey) => {
    onChange({
      ...settings,
      advancedEnabled: {
        ...advancedTabs,
        [tab]: !advancedTabs[tab],
      },
    })
  }
  const [pasteScriptOpen, setPasteScriptOpen] = useState(false)
  const [scriptDraft, setScriptDraft] = useState('')
  const srtInputRef = useRef<HTMLInputElement | null>(null)

  // Groq Whisper API config & external pre-made media transcript state
  const [groqApiKey, setGroqApiKey] = useState('')
  const [groqModel, setGroqModel] = useState<'whisper-large-v3-turbo' | 'whisper-large-v3'>(
    'whisper-large-v3-turbo'
  )
  const [groqLanguage, setGroqLanguage] = useState('auto')
  const [externalTranscribing, setExternalTranscribing] = useState(false)
  const [externalProgress, setExternalProgress] = useState<{ pct: number; stage: string } | null>(
    null
  )
  const [externalError, setExternalError] = useState<string | null>(null)
  const [externalTranscript, setExternalTranscript] = useState<{
    fileName: string
    language: string
    text: string
    segments: Array<{ id: string; start: number; end: number; text: string }>
  } | null>(null)
  const [copiedNotice, setCopiedNotice] = useState<'ext' | 'rec' | null>(null)
  const [exportedNotice, setExportedNotice] = useState<string | null>(null)

  useEffect(() => {
    const loadGroq = () => {
      window.electronAPI
        ?.getGroqConfig?.()
        .then((cfg) => {
          if (!cfg) return
          setGroqApiKey((cfg.apiKey || '').trim())
          setGroqModel(cfg.model || 'whisper-large-v3-turbo')
          setGroqLanguage(cfg.language || 'auto')
        })
        .catch(() => {})
    }
    loadGroq()
    window.addEventListener('recstudio:groq-config-updated', loadGroq)
    return () => {
      window.removeEventListener('recstudio:groq-config-updated', loadGroq)
    }
  }, [])

  const groqConfigured = groqApiKey.trim().length > 0

  const handleChangeGroqLanguage = (nextLang: string) => {
    setGroqLanguage(nextLang)
    window.electronAPI?.saveGroqConfig?.({ language: nextLang }).catch(() => {})
  }

  const handleTranscribeExternalMedia = async () => {
    if (externalTranscribing || transcribing || !window.electronAPI?.selectTranscribeMediaFile) return
    setExternalError(null)
    const picked = await window.electronAPI.selectTranscribeMediaFile()
    if (!picked) return

    setExternalTranscribing(true)
    setExternalProgress({ pct: 6, stage: 'Extracting audio...' })
    const offProg = window.electronAPI.onTranscribeProgress?.((p) => {
      setExternalProgress(p)
    })
    try {
      const res = await window.electronAPI.runGroqTranscribe({
        filePath: picked.filePath,
        model: groqModel,
        language: groqLanguage,
      })
      if (res?.ok && Array.isArray(res.segments)) {
        setExternalTranscript({
          fileName: picked.fileName,
          language: res.language || groqLanguage || 'auto',
          text: res.text || res.segments.map((s) => s.text).join(' ').trim(),
          segments: res.segments,
        })
      } else {
        setExternalError(res?.error || 'Transcription failed.')
      }
    } catch (err) {
      setExternalError(err instanceof Error ? err.message : 'Transcription failed.')
    } finally {
      offProg?.()
      setExternalTranscribing(false)
    }
  }

  const handleCopyTranscriptText = async (text: string, target: 'ext' | 'rec') => {
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedNotice(target)
      setTimeout(() => setCopiedNotice((cur) => (cur === target ? null : cur)), 1600)
    } catch {
      // ignore clipboard failures
    }
  }

  const handleExportTranscript = async (
    content: string,
    defaultName: string,
    extension: 'srt' | 'txt'
  ) => {
    if (!content.trim() || !window.electronAPI?.exportTranscriptFile) return
    const res = await window.electronAPI.exportTranscriptFile({ content, defaultName, extension })
    if (res?.ok) {
      setExportedNotice(`Exported .${extension.toUpperCase()}`)
      setTimeout(() => setExportedNotice(null), 2000)
    }
  }
  const isMobileMode = isMobileAspectRatio(settings.aspectRatio)

  const showBg = settings.showBackground !== false

  useEffect(() => {
    if (focusTabRequest?.tab) {
      setActiveTab(focusTabRequest.tab)
    }
  }, [focusTabRequest?.nonce, focusTabRequest?.tab])
  const [bgCategory, setBgCategory] = useState<BackgroundCategory>(() => {
    if (settings.bgType === 'image' || settings.backgroundId === 'custom') return 'wallpaper'
    if (
      settings.bgType === 'color' ||
      settings.backgroundId.startsWith('#') ||
      settings.backgroundId.startsWith('solid-')
    ) {
      return 'color'
    }
    return 'gradient'
  })

  useEffect(() => {
    if (settings.bgType === 'image' || settings.backgroundId === 'custom') {
      setBgCategory('wallpaper')
    } else if (
      settings.bgType === 'color' ||
      settings.backgroundId.startsWith('#') ||
      settings.backgroundId.startsWith('solid-')
    ) {
      setBgCategory('color')
    } else {
      setBgCategory('gradient')
    }
  }, [settings.bgType, settings.backgroundId])

  const [presetSavedToast, setPresetSavedToast] = useState(false)
  const [savedPresetExists, setSavedPresetExists] = useState(() => hasSavedBrandPreset())
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const gradientPresets = useMemo(
    () => BACKGROUND_PRESETS.filter((p) => p.kind === 'gradient'),
    []
  )

  const update = <K extends keyof EditorSettings>(key: K, val: EditorSettings[K]) => {
    onChange({ ...settings, [key]: val })
  }

  const handleSelectPreset = (preset: WebcamPositionPreset) => {
    if (onSelectWebcamPreset) {
      onSelectWebcamPreset(preset)
      return
    }
    const dims = resolveCanvasDimensions(
      settings.aspectRatio,
      null,
      settings.customWidth,
      settings.customHeight
    )
    const effPad = settings.showBackground !== false ? settings.padding : 0
    const margin = Math.max(28, Math.min(effPad * 0.65, 56))
    const { camX, camY } = getWebcamPresetNorm(preset, dims.width, dims.height, settings.webcamSize, margin)
    onChange({
      ...settings,
      camX,
      camY,
      webcamAnchor: preset,
      ...(isWebcamCornerPreset(preset)
        ? {
            webcamCorner: preset,
            ...(isMobileMode ? { mobileBubbleCorner: preset } : {}),
          }
        : {}),
    })
  }

  const activeWebcamAnchor = resolveEffectiveWebcamAnchor(settings)
  const camZoomVal = Math.max(1, Math.min(2.5, settings.camZoom ?? 1))
  const camPanXVal = Math.max(-100, Math.min(100, settings.camPanX ?? 0))
  const camPanYVal = Math.max(-100, Math.min(100, settings.camPanY ?? 0))
  const isFramingModified =
    Math.abs(camZoomVal - 1) > 0.01 || Math.abs(camPanXVal) > 0.5 || Math.abs(camPanYVal) > 0.5

  const handleUploadImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChange({
          ...settings,
          bgType: 'image',
          backgroundId: 'custom',
          customImageUrl: reader.result,
        })
        setBgCategory('wallpaper')
      }
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  const handleSavePreset = () => {
    if (saveBrandPresetToStorage(settings)) {
      setSavedPresetExists(true)
      setPresetSavedToast(true)
      setTimeout(() => setPresetSavedToast(false), 1800)
    }
  }

  const handleLoadPreset = () => {
    const loaded = loadBrandPresetFromStorage()
    if (loaded) {
      onChange({ ...settings, ...loaded })
    }
  }

  const railItems: Array<{
    id: InspectorTab
    label: string
    icon: typeof ImageIcon
    badgeDot?: boolean
  }> = [
    { id: 'scene', label: 'Scene', icon: ImageIcon },
    { id: 'cursor', label: 'Cursor', icon: MousePointer2 },
    { id: 'camera', label: 'Camera', icon: Video },
    {
      id: 'mobile',
      label: 'Mobile Studio',
      icon: Smartphone,
      badgeDot: isMobileMode,
    },
    {
      id: 'captions',
      label: 'Captions & Transcribe',
      icon: MessageSquareText,
      badgeDot: captions.length > 0 || Boolean(externalTranscript),
    },
    { id: 'audio', label: 'Audio', icon: AudioLines },
  ]

  const currentSolidHex = settings.backgroundId.startsWith('#')
    ? settings.backgroundId
    : settings.backgroundId === 'solid-chalk'
    ? '#E2E8F0'
    : '#111118'

  return (
    <aside className="flex shrink-0 bg-[#000000] select-none h-full">
      {/* Slim Left Vertical Icon Rail (52px) */}
      <nav
        aria-label="Inspector Sections"
        className="w-[52px] shrink-0 bg-[#000000] flex flex-col items-center justify-between py-2.5 border-r border-white/[0.06]"
      >
        <div className="flex flex-col items-center gap-2">
          {railItems.map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => setActiveTab(item.id)}
                className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-all ${
                  isActive
                    ? 'bg-[#163159] text-[#3B82F6] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#EBEBF5]/45 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-[17px] h-[17px]" strokeWidth={1.75} />
                {item.badgeDot && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#22D3EE]" />
                )}
              </button>
            )
          })}
        </div>

        {/* Bottom Pinned Settings Gear */}
        <button
          type="button"
          title="Studio Settings (Motion, Recording & Shortcuts)"
          onClick={() => {
            if (onOpenSettings) {
              onOpenSettings()
            } else {
              setActiveTab((prev) => (prev === 'settings' ? 'scene' : 'settings'))
            }
          }}
          className="w-9 h-9 rounded-xl flex items-center justify-center transition-all text-[#EBEBF5]/45 hover:text-white hover:bg-white/[0.06]"
        >
          <Settings className="w-[17px] h-[17px]" strokeWidth={1.75} />
        </button>
      </nav>

      {/* Floating Inspector Card (272px) */}
      <div className="w-[272px] shrink-0 bg-[#141416] border border-white/[0.07] rounded-2xl p-4 my-2 ml-1.5 mr-1 overflow-y-auto flex flex-col gap-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        {/* Contextual Selected Overlay / Spotlight / Live Annotation Inspector Card */}
        {selectedOverlay && (() => {
          const selBlur =
            selectedOverlay.kind === 'blur'
              ? blurRegions.find((b) => b.id === selectedOverlay.id) ?? null
              : null
          const selSpotlight =
            selectedOverlay.kind === 'spotlight'
              ? spotlightRegions.find((s) => s.id === selectedOverlay.id) ?? null
              : null
          const selCallout =
            selectedOverlay.kind === 'callout'
              ? callouts.find((c) => c.id === selectedOverlay.id) ?? null
              : null
          const selLive =
            selectedOverlay.kind === 'live'
              ? liveAnnotations.find((a) => a.id === selectedOverlay.id) ?? null
              : null
          if (!selBlur && !selSpotlight && !selCallout && !selLive) return null

          const title = selBlur
            ? 'Privacy Blur'
            : selSpotlight
            ? 'Spotlight Focus'
            : selCallout
            ? selCallout.kind === 'arrow'
              ? 'Arrow Callout'
              : selCallout.kind === 'ring'
              ? 'Highlight Ring'
              : 'Text Badge'
            : selLive
            ? selLive.tool === 'pen'
              ? 'Laser Pen Stroke'
              : selLive.tool === 'highlighter'
              ? 'Highlighter Stroke'
              : selLive.tool === 'circle'
              ? 'Circle / Oval'
              : selLive.tool === 'arrow'
              ? 'Live Arrow'
              : selLive.tool === 'box'
              ? 'Rectangle / Box'
              : `Step Stamp #${selLive.stepNumber ?? 1}`
            : 'Overlay'

          const startMs = selBlur
            ? selBlur.startMs
            : selSpotlight
            ? selSpotlight.startMs
            : selCallout
            ? selCallout.startMs
            : selLive!.startTime
          const endMs = selBlur
            ? selBlur.endMs
            : selSpotlight
            ? selSpotlight.endMs
            : selCallout
            ? selCallout.endMs
            : (selLive!.endTime ?? selLive!.startTime + 3000)

          const colorPalette = [...CALLOUT_COLOR_PRESETS, '#A855F7', '#FFFFFF']

          const deleteSelected = () => {
            if (selBlur) onRemoveBlur(selBlur.id)
            else if (selSpotlight) onRemoveSpotlight?.(selSpotlight.id)
            else if (selCallout) onRemoveCallout(selCallout.id)
            else if (selLive) onRemoveLiveAnnotation?.(selLive.id)
            onSelectOverlay?.(null)
          }

          return (
            <div className="p-3 rounded-xl bg-[#1A1A20] border border-[#2580FF]/45 space-y-2.5 shadow-[0_6px_20px_rgba(37,128,255,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Layers className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                  <span className="text-[12px] font-semibold text-white truncate">{title}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectOverlay?.(null)}
                  className="text-[#EBEBF5]/50 hover:text-white p-0.5 rounded"
                  title="Close overlay inspector"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[#EBEBF5]/65 bg-[#0D0D0F] px-2.5 py-1 rounded-lg border border-white/[0.06]">
                <span>{(startMs / 1000).toFixed(1)}s – {(endMs / 1000).toFixed(1)}s</span>
                <span className="text-[#60A5FA]">{((endMs - startMs) / 1000).toFixed(1)}s</span>
              </div>

              {(selCallout || selLive) && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {colorPalette.map((col) => {
                    const activeCol = selCallout ? selCallout.color : selLive!.color
                    const isSel = activeCol.toLowerCase() === col.toLowerCase()
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => {
                          if (selCallout) onUpdateCallout({ ...selCallout, color: col })
                          else if (selLive) onUpdateLiveAnnotation?.({ ...selLive, color: col })
                        }}
                        className={`w-4 h-4 rounded-full border transition-transform ${
                          isSel ? 'border-white scale-115 ring-2 ring-[#2580FF]/60' : 'border-white/20'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    )
                  })}
                </div>
              )}

              {selBlur && onUpdateBlur && (
                <SliderControl
                  label="Blur Intensity"
                  valueLabel={`${selBlur.intensity || 22}px`}
                  min={6}
                  max={48}
                  step={2}
                  value={selBlur.intensity || 22}
                  onChange={(val) => onUpdateBlur({ ...selBlur, intensity: val })}
                />
              )}

              {selSpotlight && onUpdateSpotlight && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'rounded-box', label: 'Rounded Box' },
                        { id: 'circle-pill', label: 'Circle / Pill' },
                      ] as Array<{ id: SpotlightShape; label: string }>
                    ).map((sOpt) => (
                      <button
                        key={sOpt.id}
                        type="button"
                        onClick={() => onUpdateSpotlight({ ...selSpotlight, shape: sOpt.id })}
                        className={`py-1 px-2 rounded-lg border text-[10.5px] font-medium transition-colors ${
                          selSpotlight.shape === sOpt.id
                            ? 'bg-[#163159] border-[#3B82F6] text-white'
                            : 'bg-[#0D0D0F] border-white/[0.08] text-[#EBEBF5]/70'
                        }`}
                      >
                        {sOpt.label}
                      </button>
                    ))}
                  </div>
                  <SliderControl
                    label="Dim Strength"
                    valueLabel={`${Math.round((selSpotlight.dimOpacity ?? 0.65) * 100)}%`}
                    min={30}
                    max={85}
                    step={5}
                    value={Math.round((selSpotlight.dimOpacity ?? 0.65) * 100)}
                    onChange={(val) =>
                      onUpdateSpotlight({ ...selSpotlight, dimOpacity: val / 100 })
                    }
                  />
                  {selSpotlight.shape === 'rounded-box' && (
                    <SliderControl
                      label="Corner Radius"
                      valueLabel={`${selSpotlight.borderRadius ?? 14}px`}
                      min={0}
                      max={48}
                      step={2}
                      value={selSpotlight.borderRadius ?? 14}
                      onChange={(val) =>
                        onUpdateSpotlight({ ...selSpotlight, borderRadius: val })
                      }
                    />
                  )}
                  <ToggleRow
                    label="Border Glow"
                    checked={selSpotlight.borderGlow !== false}
                    onToggle={() =>
                      onUpdateSpotlight({
                        ...selSpotlight,
                        borderGlow: selSpotlight.borderGlow === false,
                      })
                    }
                  />
                </div>
              )}

              {selCallout && (
                <SliderControl
                  label="Overlay Scale"
                  valueLabel={`${(selCallout.scale ?? 1).toFixed(1)}x`}
                  min={0.5}
                  max={2.4}
                  step={0.1}
                  value={selCallout.scale ?? 1}
                  onChange={(val) => onUpdateCallout({ ...selCallout, scale: val })}
                />
              )}

              {selCallout && selCallout.kind === 'badge' && (
                <input
                  type="text"
                  value={selCallout.text ?? ''}
                  maxLength={32}
                  placeholder="Badge text"
                  onChange={(e) => onUpdateCallout({ ...selCallout, text: e.target.value })}
                  className="w-full bg-[#0D0D0F] border border-white/15 rounded-lg px-2.5 py-1 text-[11.5px] text-white focus:outline-none focus:border-[#2580FF]"
                />
              )}

              {selLive && onUpdateLiveAnnotation && (
                <SliderControl
                  label="Stroke Thickness"
                  valueLabel={`${selLive.strokeWidth}px`}
                  min={2}
                  max={16}
                  step={1}
                  value={selLive.strokeWidth}
                  onChange={(val) => onUpdateLiveAnnotation({ ...selLive, strokeWidth: val })}
                />
              )}

              {selLive && selLive.tool === 'step' && onUpdateLiveAnnotation && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#EBEBF5]/75">Step Number</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={selLive.stepNumber ?? 1}
                    onChange={(e) =>
                      onUpdateLiveAnnotation({
                        ...selLive,
                        stepNumber: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                      })
                    }
                    className="w-16 bg-[#0D0D0F] border border-white/15 rounded-lg px-2 py-1 text-[11.5px] text-white text-center font-mono focus:outline-none focus:border-[#2580FF]"
                  />
                </div>
              )}

              <div className="flex items-center gap-1.5 pt-0.5">
                {onDuplicateOverlay && (
                  <button
                    type="button"
                    onClick={() => onDuplicateOverlay(selectedOverlay)}
                    className="flex-1 py-1.5 px-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] text-[11px] font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Copy className="w-3 h-3" />
                    Duplicate
                  </button>
                )}
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-[#FF453A]/18 hover:bg-[#FF453A]/30 text-[11px] font-semibold text-[#FF453A] flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete
                </button>
              </div>
            </div>
          )
        })()}

        {/* ───────── TAB 1: SCENE ───────── */}
        {activeTab === 'scene' && (
          <>
            <InspectorTabHeader
              title="Scene"
              advanced={advancedTabs.scene}
              onToggleAdvanced={() => toggleAdvancedTab('scene')}
            />

            <ToggleRow
              label="Background"
              hint="Wallpaper, padding & frame styling"
              checked={showBg}
              onToggle={() => update('showBackground', !showBg)}
            />

            <div className="h-px bg-white/[0.06]" />

            {showBg && (
              <>
                {/* 3-Way Background Type Selector (Main) */}
                <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                {(
                  [
                    { id: 'wallpaper', label: 'Image' },
                    { id: 'gradient', label: 'Gradient' },
                    { id: 'color', label: 'Colors' },
                  ] as Array<{ id: BackgroundCategory; label: string }>
                ).map((cat) => {
                  const active = bgCategory === cat.id
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setBgCategory(cat.id)}
                      className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all ${
                        active
                          ? 'bg-[#262629] text-white shadow-sm'
                          : 'text-[#EBEBF5]/50 hover:text-[#EBEBF5]/85'
                      }`}
                    >
                      {cat.label}
                    </button>
                  )
                })}
              </div>

              {bgCategory === 'wallpaper' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-5 gap-1.5">
                    {BUILTIN_WALLPAPERS.map((wp) => {
                      const active =
                        (settings.bgType === 'image' || settings.backgroundId === 'custom') &&
                        settings.customImageUrl === wp.dataUrl
                      return (
                        <button
                          key={wp.id}
                          type="button"
                          title={wp.name}
                          onClick={() =>
                            onChange({
                              ...settings,
                              bgType: 'image',
                              backgroundId: 'custom',
                              customImageUrl: wp.dataUrl,
                            })
                          }
                          className={`aspect-square rounded-[9px] border transition-all overflow-hidden bg-cover bg-center ${
                            active
                              ? 'border-[#3B82F6] ring-2 ring-[#2580FF]/45 scale-[1.04]'
                              : 'border-white/[0.1] hover:border-white/30'
                          }`}
                          style={{ backgroundImage: `url("${wp.dataUrl}")` }}
                        />
                      )
                    })}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleUploadImage}
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 py-1.5 px-2.5 rounded-xl bg-[#1C1C1F] hover:bg-[#242428] border border-white/[0.08] text-[11.5px] font-medium text-[#EBEBF5]/85 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#3B82F6]" />
                      Custom Image…
                    </button>
                    {(settings.bgType === 'image' || settings.backgroundId === 'custom') && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...settings,
                            bgType: 'gradient',
                            backgroundId: 'aurora-indigo',
                            customImageUrl: null,
                          })
                        }
                        title="Reset to gradient preset"
                        className="p-1.5 rounded-xl bg-[#1C1C1F] hover:bg-[#FF453A]/20 border border-white/[0.08] text-[#EBEBF5]/60 hover:text-[#FF453A] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {bgCategory === 'gradient' && (
                <div className="grid grid-cols-5 gap-1.5">
                  {gradientPresets.map((preset) => {
                    const active =
                      settings.bgType !== 'image' && settings.backgroundId === preset.id
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.name}
                        onClick={() =>
                          onChange({
                            ...settings,
                            bgType: 'gradient',
                            backgroundId: preset.id,
                          })
                        }
                        className={`aspect-square rounded-[9px] border transition-all relative overflow-hidden ${
                          active
                            ? 'border-[#3B82F6] ring-2 ring-[#2580FF]/45 scale-[1.04]'
                            : 'border-white/[0.09] hover:border-white/25'
                        }`}
                        style={{ background: preset.cssPreview }}
                      >
                        <span className="sr-only">{preset.name}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {bgCategory === 'color' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-5 gap-1.5">
                    {SOLID_COLOR_SWATCHES.map((sw) => {
                      const active =
                        settings.bgType !== 'image' &&
                        (settings.backgroundId === sw.id || settings.backgroundId === sw.hex)
                      return (
                        <button
                          key={sw.id}
                          type="button"
                          title={sw.label}
                          onClick={() =>
                            onChange({
                              ...settings,
                              bgType: 'color',
                              backgroundId: sw.id,
                            })
                          }
                          className={`aspect-square rounded-lg border transition-all ${
                            active
                              ? 'border-[#3B82F6] ring-2 ring-[#2580FF]/45 scale-105'
                              : 'border-white/15 hover:border-white/35'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      )
                    })}
                  </div>
                  <label className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-[#1C1C1F] border border-white/[0.08] cursor-pointer">
                    <span className="text-[11.5px] text-[#EBEBF5]/75">Custom Fill</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[#EBEBF5]/50 uppercase">
                        {currentSolidHex}
                      </span>
                      <input
                        type="color"
                        value={currentSolidHex}
                        onChange={(e) =>
                          onChange({
                            ...settings,
                            bgType: 'color',
                            backgroundId: e.target.value,
                          })
                        }
                        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                      />
                    </div>
                  </label>
                </div>
              )}
            </div>

            <div className="h-px bg-white/[0.06]" />

                {/* Core Geometry Sliders (Main) */}
                <div className="space-y-2.5">
                  <SliderControl
                    label="Padding"
                    valueLabel={`${settings.padding}px`}
                    min={0}
                    max={140}
                    step={4}
                    value={settings.padding}
                    onChange={(val) => update('padding', val)}
                  />
                  <SliderControl
                    label="Radius"
                    valueLabel={`${settings.borderRadius}px`}
                    min={0}
                    max={48}
                    step={2}
                    value={settings.borderRadius}
                    onChange={(val) => update('borderRadius', val)}
                  />
                </div>

                <div className="h-px bg-white/[0.06]" />
              </>
            )}

            {/* Compact Device Frame Picker (Main) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45 flex items-center gap-1.5">
                  <Monitor className="w-3 h-3 text-[#3B82F6]" />
                  Device Frame
                </span>
                {settings.deviceFrame !== 'none' && (
                  <span className="text-[10px] font-mono text-[#60A5FA]">
                    {settings.deviceFrame === 'macbook-pro'
                      ? 'MacBook Pro'
                      : settings.deviceFrame === 'studio-glass'
                      ? 'Studio Glass'
                      : 'Desktop Monitor'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'none', label: 'None' },
                    { id: 'macbook-pro', label: 'MacBook Pro' },
                    { id: 'monitor', label: 'Desktop Monitor' },
                    { id: 'studio-glass', label: 'Studio Glass' },
                  ] as Array<{ id: DeviceFrameKind; label: string }>
                ).map((dev) => {
                  const normalizedDeviceFrame: DeviceFrameKind =
                    (settings.deviceFrame as string) === 'iphone-pro' ||
                    (settings.deviceFrame as string) === 'iphone'
                      ? 'monitor'
                      : (settings.deviceFrame ?? 'none')
                  const active = normalizedDeviceFrame === dev.id
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => update('deviceFrame', dev.id)}
                      className={`p-2 rounded-xl border text-left flex flex-col items-center gap-1.5 transition-all ${
                        active
                          ? 'bg-[#163159] border-[#3B82F6] text-white'
                          : 'bg-[#0D0D0F] border-white/[0.07] text-[#EBEBF5]/75 hover:border-white/20'
                      }`}
                    >
                      <div className="h-7 w-full flex items-center justify-center">
                        {dev.id === 'none' && (
                          <div className="w-9 h-6 rounded-[4px] border border-dashed border-[#EBEBF5]/35" />
                        )}
                        {dev.id === 'macbook-pro' && (
                          <div className="flex flex-col items-center">
                            <div className="w-9 h-5 rounded-t-[3px] border border-[#EBEBF5]/55 bg-white/[0.08] relative">
                              <div className="w-2.5 h-0.5 bg-[#09090B] mx-auto" />
                            </div>
                            <div className="w-11 h-1 rounded-b-sm bg-[#EBEBF5]/55" />
                          </div>
                        )}
                        {dev.id === 'monitor' && (
                          <svg
                            className="w-10 h-7 text-[#EBEBF5]/75"
                            viewBox="0 0 40 28"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <rect
                              x="3"
                              y="2.5"
                              width="34"
                              height="19"
                              rx="2.5"
                              fill="rgba(255,255,255,0.08)"
                            />
                            <circle cx="20" cy="4.4" r="0.65" fill="currentColor" stroke="none" />
                            <path d="M17.5 21.5L16.5 25.5H23.5L22.5 21.5" />
                            <path d="M12.5 25.5H27.5" />
                          </svg>
                        )}
                        {dev.id === 'studio-glass' && (
                          <div className="w-9 h-6 rounded-md border-2 border-white/40 bg-white/[0.12]" />
                        )}
                      </div>
                      <span className="text-[10.5px] font-medium leading-none">{dev.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="h-px bg-white/[0.06]" />

            {/* Overlays & Privacy Quick Actions (Main) */}
            <div className="space-y-2">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                Overlays &amp; Privacy
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {onToggleBlurTool && (
                  <button
                    type="button"
                    onClick={onToggleBlurTool}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                      blurToolActive
                        ? 'bg-[#2580FF]/20 border-[#3B82F6] text-white'
                        : 'bg-[#1C1C1F] border-white/[0.08] text-[#EBEBF5]/80 hover:text-white'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    Blur Box
                  </button>
                )}
                {onSelectCalloutTool && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectCalloutTool(calloutToolKind === 'arrow' ? null : 'arrow')
                    }
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                      calloutToolKind === 'arrow'
                        ? 'bg-[#2580FF]/20 border-[#3B82F6] text-white'
                        : 'bg-[#1C1C1F] border-white/[0.08] text-[#EBEBF5]/80 hover:text-white'
                    }`}
                  >
                    <ArrowUpRight className="w-3 h-3" />
                    Arrow
                  </button>
                )}
                {onSelectCalloutTool && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectCalloutTool(calloutToolKind === 'ring' ? null : 'ring')
                    }
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                      calloutToolKind === 'ring'
                        ? 'bg-[#2580FF]/20 border-[#3B82F6] text-white'
                        : 'bg-[#1C1C1F] border-white/[0.08] text-[#EBEBF5]/80 hover:text-white'
                    }`}
                  >
                    <CircleDot className="w-3 h-3" />
                    Ring
                  </button>
                )}
                {onSelectCalloutTool && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectCalloutTool(calloutToolKind === 'badge' ? null : 'badge')
                    }
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                      calloutToolKind === 'badge'
                        ? 'bg-[#2580FF]/20 border-[#3B82F6] text-white'
                        : 'bg-[#1C1C1F] border-white/[0.08] text-[#EBEBF5]/80 hover:text-white'
                    }`}
                  >
                    <Type className="w-3 h-3" />
                    Badge
                  </button>
                )}
                {onToggleSpotlightTool && (
                  <button
                    type="button"
                    onClick={onToggleSpotlightTool}
                    className={`col-span-2 py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                      spotlightToolActive
                        ? 'bg-[#FACC15]/20 border-[#FACC15] text-white'
                        : 'bg-[#1C1C1F] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white'
                    }`}
                  >
                    <Sun className="w-3 h-3 text-[#FACC15]" />
                    Spotlight Focus{spotlightRegions.length > 0 ? ` (${spotlightRegions.length})` : ''}
                  </button>
                )}
                {onAddFullCamAtPlayhead && (
                  <button
                    type="button"
                    onClick={onAddFullCamAtPlayhead}
                    disabled={!hasWebcam}
                    title={hasWebcam ? 'Add Full Cam segment at playhead (~4s)' : 'No camera recorded in this clip'}
                    className={`col-span-2 py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                      !hasWebcam
                        ? 'bg-[#1C1C1F]/60 border-white/[0.05] text-[#EBEBF5]/35 cursor-not-allowed'
                        : 'bg-[#1C1C1F] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white hover:border-[#3B82F6]/50'
                    }`}
                  >
                    <Video className={`w-3 h-3 ${hasWebcam ? 'text-[#3B82F6]' : 'text-[#EBEBF5]/35'}`} />
                    Full Cam{fullCamCount > 0 ? ` (${fullCamCount})` : ''}
                  </button>
                )}
              </div>
            </div>

            {/* Advanced Scene Section */}
            <AdvancedSection open={advancedTabs.scene}>
              {showBg && (
                <div className="space-y-3">
                  <SliderControl
                    label="Background Blur"
                    valueLabel={`${settings.sceneBlur ?? 0}px`}
                    min={0}
                    max={40}
                    step={2}
                    value={settings.sceneBlur ?? 0}
                    onChange={(val) => update('sceneBlur', val)}
                  />
                  <ToggleRow
                    label="Drop Shadow"
                    checked={settings.shadowEnabled}
                    onToggle={() => update('shadowEnabled', !settings.shadowEnabled)}
                  />
                  {settings.shadowEnabled && (
                    <SliderControl
                      label="Shadow Depth"
                      valueLabel={`${settings.shadowIntensity}%`}
                      min={0}
                      max={100}
                      step={5}
                      value={settings.shadowIntensity}
                      onChange={(val) => update('shadowIntensity', val)}
                    />
                  )}
                </div>
              )}

              {(settings.deviceFrame === 'macbook-pro' ||
                settings.deviceFrame === 'monitor' ||
                (settings.deviceFrame as string) === 'iphone-pro' ||
                (settings.deviceFrame as string) === 'iphone') && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#EBEBF5]/65">Device Finish</div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                    {(
                      [
                        { id: 'space-black', label: 'Space Black' },
                        { id: 'silver', label: 'Silver' },
                      ] as Array<{ id: DeviceFrameFinish; label: string }>
                    ).map((fin) => (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() => update('deviceFinish', fin.id)}
                        className={`py-1 rounded-lg text-[10.5px] font-medium transition-colors ${
                          (settings.deviceFinish ?? 'space-black') === fin.id
                            ? 'bg-[#262629] text-white'
                            : 'text-[#EBEBF5]/55 hover:text-white'
                        }`}
                      >
                        {fin.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3D Perspective Tilt Controls */}
              <div className="space-y-2">
                <span className="text-[11px] text-[#EBEBF5]/65">3D Perspective Tilt</span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                  {(
                    [
                      { id: 'flat', label: 'Flat' },
                      { id: 'left-hero', label: 'Left Hero' },
                      { id: 'right-hero', label: 'Right Hero' },
                      { id: 'dynamic', label: 'Dynamic' },
                    ] as Array<{ id: PerspectiveTiltMode; label: string }>
                  ).map((tm) => (
                    <button
                      key={tm.id}
                      type="button"
                      onClick={() => update('perspectiveTiltMode', tm.id)}
                      className={`py-1 px-0.5 rounded-lg text-[10px] font-medium truncate transition-colors ${
                        (settings.perspectiveTiltMode ?? 'flat') === tm.id
                          ? 'bg-[#2580FF] text-white'
                          : 'text-[#EBEBF5]/55 hover:text-white'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>
                {(settings.perspectiveTiltMode ?? 'flat') !== 'flat' && (
                  <SliderControl
                    label="Tilt Depth"
                    valueLabel={`${settings.perspectiveTiltDepth ?? 55}%`}
                    min={0}
                    max={100}
                    step={5}
                    value={settings.perspectiveTiltDepth ?? 55}
                    onChange={(val) => update('perspectiveTiltDepth', val)}
                  />
                )}
                <ToggleRow
                  label="Dynamic Pan Tilt"
                  hint="Subtle camera pitch during pan"
                  checked={settings.dynamicTiltEnabled}
                  onToggle={() => update('dynamicTiltEnabled', !settings.dynamicTiltEnabled)}
                />
              </div>

              <div className="h-px bg-white/[0.06]" />

              {/* Browser / Window Frame */}
              <div className="space-y-2.5">
                <ToggleRow
                  label="Glass Browser Frame"
                  hint="macOS traffic-light titlebar chrome"
                  checked={settings.windowFrameEnabled}
                  onToggle={() => update('windowFrameEnabled', !settings.windowFrameEnabled)}
                />
                {settings.windowFrameEnabled && (
                  <input
                    type="text"
                    value={settings.windowFrameTitle}
                    maxLength={40}
                    onChange={(e) => update('windowFrameTitle', e.target.value)}
                    placeholder="Window Title"
                    className="w-full bg-[#0D0D0F] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12px] text-white focus:outline-none focus:border-[#2580FF]"
                  />
                )}
              </div>

              <div className="h-px bg-white/[0.06]" />

              {/* Global Keystrokes HUD Settings */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/40">
                  <Keyboard className="w-3 h-3 text-[#3B82F6]" />
                  Keystrokes HUD
                </div>
                <ToggleRow
                  label="Keystroke HUD Pill"
                  hint={`${keystrokeCount} key events captured`}
                  checked={settings.keystrokeHudEnabled}
                  onToggle={() => update('keystrokeHudEnabled', !settings.keystrokeHudEnabled)}
                />
              </div>

              <div className="h-px bg-white/[0.06]" />

              {/* Watermark & Brand Presets */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/40">
                  <Sparkles className="w-3 h-3 text-[#3B82F6]" />
                  Watermark &amp; Brand
                </div>
                <ToggleRow
                  label="Watermark Badge"
                  checked={settings.watermarkEnabled}
                  onToggle={() => update('watermarkEnabled', !settings.watermarkEnabled)}
                />
                {settings.watermarkEnabled && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={settings.watermarkText}
                      maxLength={32}
                      onChange={(e) => update('watermarkText', e.target.value)}
                      placeholder="@YourHandle"
                      className="w-full bg-[#0D0D0F] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12px] text-white focus:outline-none focus:border-[#2580FF]"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {CORNERS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => update('watermarkCorner', c.id)}
                          className={`py-1 rounded text-[10px] font-mono border ${
                            settings.watermarkCorner === c.id
                              ? 'bg-[#163159] border-[#3B82F6]/60 text-[#3B82F6]'
                              : 'bg-[#0D0D0F] border-white/[0.07] text-[#EBEBF5]/55'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={handleSavePreset}
                    className="py-1.5 px-2.5 rounded-xl bg-[#1C1C1F] hover:bg-[#242428] border border-white/[0.08] text-[11.5px] font-medium text-[#EBEBF5]/90 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {presetSavedToast ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#30D158]" />
                        Saved
                      </>
                    ) : (
                      <>
                        <Bookmark className="w-3.5 h-3.5 text-[#3B82F6]" />
                        Save Brand
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!savedPresetExists}
                    onClick={handleLoadPreset}
                    className="py-1.5 px-2.5 rounded-xl bg-[#2580FF]/15 hover:bg-[#2580FF]/25 disabled:opacity-35 border border-[#3B82F6]/35 text-[11.5px] font-medium text-[#3B82F6] flex items-center justify-center transition-colors"
                  >
                    Apply Saved
                  </button>
                </div>
              </div>

              {/* Active Overlays Lists */}
              {blurRegions.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-[#EBEBF5]/60">
                    <span>Privacy Blurs ({blurRegions.length})</span>
                    <button
                      type="button"
                      onClick={onClearBlurs}
                      className="text-[#FF453A] hover:underline text-[10.5px]"
                    >
                      Clear all
                    </button>
                  </div>
                  {blurRegions.map((b, idx) => (
                    <div
                      key={b.id}
                      onClick={() => onSelectOverlay?.({ kind: 'blur', id: b.id })}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0D0F] border border-white/[0.06] text-[11px] cursor-pointer hover:border-white/20"
                    >
                      <span className="text-[#EBEBF5]/80">Blur #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onRemoveBlur(b.id)
                        }}
                        className="text-[#EBEBF5]/45 hover:text-[#FF453A]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {spotlightRegions.length > 0 && onRemoveSpotlight && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-[#EBEBF5]/60">
                    <span>Spotlights ({spotlightRegions.length})</span>
                    {onClearSpotlights && (
                      <button
                        type="button"
                        onClick={onClearSpotlights}
                        className="text-[#FF453A] hover:underline text-[10.5px]"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                  {spotlightRegions.map((sp, idx) => (
                    <div
                      key={sp.id}
                      onClick={() => onSelectOverlay?.({ kind: 'spotlight', id: sp.id })}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0D0F] border border-white/[0.06] text-[11px] cursor-pointer hover:border-white/20"
                    >
                      <span className="text-[#EBEBF5]/80">Spotlight #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onRemoveSpotlight(sp.id)
                        }}
                        className="text-[#EBEBF5]/45 hover:text-[#FF453A]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {callouts.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-[#EBEBF5]/60">
                    <span>Callouts ({callouts.length})</span>
                    <button
                      type="button"
                      onClick={onClearCallouts}
                      className="text-[#FF453A] hover:underline text-[10.5px]"
                    >
                      Clear all
                    </button>
                  </div>
                  {callouts.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => onSelectOverlay?.({ kind: 'callout', id: c.id })}
                      className="p-2 rounded-lg bg-[#0D0D0F] border border-white/[0.06] space-y-1.5 cursor-pointer hover:border-white/20"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="capitalize font-medium text-white flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: c.color }}
                          />
                          {c.kind}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onRemoveCallout(c.id)
                          }}
                          className="text-[#EBEBF5]/45 hover:text-[#FF453A]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      {c.kind === 'badge' && (
                        <input
                          type="text"
                          value={c.text ?? ''}
                          maxLength={28}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onUpdateCallout({ ...c, text: e.target.value })}
                          placeholder="Badge label"
                          className="w-full bg-[#161618] border border-white/10 rounded px-2 py-0.5 text-[11px] text-white"
                        />
                      )}
                      <div className="flex items-center gap-1">
                        {CALLOUT_COLOR_PRESETS.map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onUpdateCallout({ ...c, color: col })
                            }}
                            className={`w-3.5 h-3.5 rounded-full border ${
                              c.color === col ? 'border-white scale-110' : 'border-white/20'
                            }`}
                            style={{ backgroundColor: col }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </AdvancedSection>
          </>
        )}

        {/* ───────── TAB 2: CURSOR & CLICK EFFECTS STUDIO ───────── */}
        {activeTab === 'cursor' && (
          <>
            <InspectorTabHeader
              title="Cursor"
              advanced={advancedTabs.cursor}
              onToggleAdvanced={() => toggleAdvancedTab('cursor')}
            />

            {!nativeCursorHidden && (
              <div className="p-2.5 rounded-xl bg-[#FF9F0A]/10 border border-[#FF9F0A]/30 text-[10.5px] text-[#FFD60A]/90 leading-snug">
                OS cursor already baked into this older clip. Leave <strong>Show Cursor</strong> off to prevent double cursors.
              </div>
            )}

            {/* Main Cursor Visibility + 8 SVG Styles + Size */}
            <div className="space-y-3">
              <ToggleRow
                label="Show Cursor"
                checked={settings.customCursorEnabled}
                onToggle={() => update('customCursorEnabled', !settings.customCursorEnabled)}
              />

              {settings.customCursorEnabled && (
                <>
                  <div className="grid grid-cols-4 gap-2">
                    {CURSOR_STYLE_ITEMS.map((item) => {
                      const active =
                        (advancedTabs.cursor && settings.cursorAlwaysDefault
                          ? 'classic'
                          : settings.cursorStyle) === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          title={item.label}
                          onClick={() =>
                            onChange({
                              ...settings,
                              cursorAlwaysDefault: false,
                              cursorStyle: item.id,
                            })
                          }
                          className={`h-11 rounded-xl border flex items-center justify-center transition-all ${
                            active
                              ? 'theme-cursor-tile-active bg-[#162944] border-[#2580FF] text-white shadow-[0_0_0_1px_rgba(37,128,255,0.28)]'
                              : 'theme-cursor-tile bg-[#1A1A1E] border-white/[0.07] text-white hover:border-white/25 hover:bg-[#222228]'
                          }`}
                        >
                          <CursorStyleGlyphSvg style={item.id} />
                        </button>
                      )
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <MousePointer2 className="w-3 h-3 text-[#EBEBF5]/45 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <SliderControl
                        label="Cursor Size"
                        valueLabel={`${settings.cursorSize}px`}
                        min={16}
                        max={64}
                        step={2}
                        value={settings.cursorSize}
                        onChange={(val) => update('cursorSize', val)}
                      />
                    </div>
                    <MousePointer2 className="w-4 h-4 text-[#EBEBF5]/75 shrink-0" />
                  </div>
                </>
              )}
            </div>

            <div className="h-px bg-white/[0.06]" />

            {/* Click Effects (Main) */}
            <div className="space-y-3">
              <ToggleRow
                label="Click Effects"
                hint={`${clickCount} click anchors`}
                checked={settings.ripplesEnabled}
                onToggle={() => update('ripplesEnabled', !settings.ripplesEnabled)}
              />

              {settings.ripplesEnabled && (
                <>
                  <div className="grid grid-cols-4 gap-2">
                    {CLICK_EFFECT_ITEMS.map((eff) => {
                      const active = settings.clickEffectStyle === eff.id
                      return (
                        <button
                          key={eff.id}
                          type="button"
                          title={eff.label}
                          onClick={() => update('clickEffectStyle', eff.id)}
                          className={`h-11 rounded-xl border flex items-center justify-center transition-all ${
                            active
                              ? 'bg-[#162944] border-[#2580FF] shadow-[0_0_0_1px_rgba(37,128,255,0.28)]'
                              : 'bg-[#1A1A1E] border-white/[0.07] hover:border-white/25 hover:bg-[#222228]'
                          }`}
                        >
                          <ClickEffectGlyphSvg style={eff.id} color={settings.rippleColor} />
                        </button>
                      )
                    })}
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {CLICK_EFFECT_COLOR_PRESETS.map((c) => {
                      const active = settings.rippleColor.toLowerCase() === c.hex.toLowerCase()
                      const isLight = c.hex.toUpperCase() === '#FFFFFF'
                      return (
                        <button
                          key={c.hex}
                          type="button"
                          title={c.name}
                          onClick={() => update('rippleColor', c.hex)}
                          className={`h-7 rounded-lg border flex items-center justify-center transition-all ${
                            active
                              ? 'border-white ring-2 ring-[#2580FF]/70 scale-[1.04]'
                              : 'border-white/15 hover:border-white/40'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {active && (
                            <Check
                              className={`w-3.5 h-3.5 ${
                                isLight ? 'text-[#09090B]' : 'keep-white-text text-white'
                              }`}
                              strokeWidth={2.5}
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>

                  <label className="w-full py-2 px-3 rounded-xl bg-[#1A1A1E] hover:bg-[#222228] border border-white/[0.08] flex items-center justify-between cursor-pointer transition-colors">
                    <span className="text-[11.5px] font-medium text-[#EBEBF5]/85">
                      Custom effect color
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-4 h-4 rounded-md border border-white/25"
                        style={{ backgroundColor: settings.rippleColor }}
                      />
                      <input
                        type="color"
                        value={settings.rippleColor}
                        onChange={(e) => update('rippleColor', e.target.value)}
                        className="sr-only"
                      />
                    </div>
                  </label>
                </>
              )}
            </div>

            <div className="h-px bg-white/[0.06]" />

            {/* Core Auto-Zoom (Main) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                  Auto-Zoom
                </span>
                <span className="text-[10.5px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-[#163159] text-[#3B82F6]">
                  {segmentCount} zooms
                </span>
              </div>
              <ToggleRow
                label="Auto-Zoom on Clicks"
                checked={settings.autoZoom && settings.autoZoomOnClicks}
                onToggle={() => {
                  const next = !(settings.autoZoom && settings.autoZoomOnClicks)
                  onChange({
                    ...settings,
                    autoZoom: next,
                    autoZoomOnClicks: next,
                  })
                }}
              />
              {settings.autoZoom && settings.autoZoomOnClicks && (
                <SliderControl
                  label="Zoom Strength"
                  valueLabel={`${settings.zoomStrength.toFixed(1)}x`}
                  min={1.4}
                  max={2.8}
                  step={0.1}
                  value={settings.zoomStrength}
                  onChange={(val) => update('zoomStrength', val)}
                />
              )}
            </div>

            {/* Advanced Cursor, Click Sound & Zoom Controls */}
            <AdvancedSection open={advancedTabs.cursor}>
              <div className="space-y-2.5">
                <ToggleRow
                  label="Loop cursor"
                  hint="Smooth return glide at end"
                  checked={settings.cursorLoop}
                  onToggle={() => update('cursorLoop', !settings.cursorLoop)}
                />
                <ToggleRow
                  label="Always use default cursor"
                  checked={settings.cursorAlwaysDefault}
                  onToggle={() => update('cursorAlwaysDefault', !settings.cursorAlwaysDefault)}
                />
                <ToggleRow
                  label="Hide when idle"
                  checked={settings.cursorAutoHide}
                  onToggle={() => update('cursorAutoHide', !settings.cursorAutoHide)}
                />
                <ToggleRow
                  label="Cursor Motion Blur"
                  checked={settings.cursorMotionBlur}
                  onToggle={() => update('cursorMotionBlur', !settings.cursorMotionBlur)}
                />
              </div>

              <SliderControl
                label="Path Smoothing"
                valueLabel={`${Math.round((settings.cursorSmoothingStrength ?? 0.65) * 100)}%`}
                min={0}
                max={1}
                step={0.05}
                value={settings.cursorSmoothingStrength ?? 0.65}
                onChange={(val) => update('cursorSmoothingStrength', val)}
              />

              <div className="h-px bg-white/[0.06]" />

              {/* Scale on Click + Tactile Physics */}
              <div className="space-y-2.5">
                <ToggleRow
                  label="Scale on click"
                  hint="Physical squish, tilt & spring bounce"
                  checked={settings.cursorScaleOnClick}
                  onToggle={() => update('cursorScaleOnClick', !settings.cursorScaleOnClick)}
                />
                {settings.cursorScaleOnClick && (
                  <>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                      {(
                        [
                          { id: 'spring-press', label: 'Spring Press' },
                          { id: 'tap-tilt', label: 'Tap Tilt' },
                          { id: 'pop-pulse', label: 'Pop Pulse' },
                        ] as Array<{ id: CursorClickAnimStyle; label: string }>
                      ).map((opt) => {
                        const isSel = (settings.cursorClickAnimStyle || 'spring-press') === opt.id
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => update('cursorClickAnimStyle', opt.id)}
                            className={`py-1 px-1.5 rounded-lg text-[10.5px] font-medium transition-all ${
                              isSel
                                ? 'bg-[#2580FF] text-white shadow-sm'
                                : 'text-[#EBEBF5]/55 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>
                    <SliderControl
                      label="Scale Strength"
                      valueLabel={`${Math.round(settings.cursorScaleStrength * 100)}%`}
                      min={0.05}
                      max={0.55}
                      step={0.05}
                      value={settings.cursorScaleStrength}
                      onChange={(val) => update('cursorScaleStrength', val)}
                    />
                    <SliderControl
                      label="Bounce Speed"
                      valueLabel={`${settings.cursorBounceSpeed.toFixed(1)}x`}
                      min={0.5}
                      max={2.5}
                      step={0.1}
                      value={settings.cursorBounceSpeed}
                      onChange={(val) => update('cursorBounceSpeed', val)}
                    />
                  </>
                )}
              </div>

              {settings.ripplesEnabled && (
                <>
                  <div className="h-px bg-white/[0.06]" />
                  <div className="space-y-2.5">
                    <SliderControl
                      label="Effect Size"
                      valueLabel={`${settings.clickEffectSize}px`}
                      min={20}
                      max={100}
                      step={2}
                      value={settings.clickEffectSize}
                      onChange={(val) => update('clickEffectSize', val)}
                    />
                    <SliderControl
                      label="Effect Opacity"
                      valueLabel={`${settings.clickEffectOpacity}%`}
                      min={10}
                      max={100}
                      step={5}
                      value={settings.clickEffectOpacity}
                      onChange={(val) => update('clickEffectOpacity', val)}
                    />
                    <SliderControl
                      label="Effect Duration"
                      valueLabel={`${settings.clickEffectDuration}ms`}
                      min={200}
                      max={1400}
                      step={50}
                      value={settings.clickEffectDuration}
                      onChange={(val) => update('clickEffectDuration', val)}
                    />
                  </div>
                </>
              )}

              <div className="h-px bg-white/[0.06]" />

              {/* 7 Click Sound FX + Swoosh */}
              <div className="space-y-2.5">
                <ToggleRow
                  label="Click Sound"
                  hint="48kHz studio sound effects"
                  checked={settings.clickSoundEnabled}
                  onToggle={() => update('clickSoundEnabled', !settings.clickSoundEnabled)}
                />

                {settings.clickSoundEnabled && (
                  <div className="space-y-2">
                    <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                      {CLICK_SOUND_PRESETS.map((snd) => {
                        const selected = settings.clickSoundId === snd.id
                        return (
                          <div
                            key={snd.id}
                            onClick={() => {
                              update('clickSoundId', snd.id)
                              playClickSoundPreview(snd.id, settings.clickSoundVolume)
                            }}
                            title={snd.hint}
                            className={`w-full px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all ${
                              selected
                                ? 'bg-[#162944] border-[#2580FF] text-white'
                                : 'bg-[#1A1A1E] border-white/[0.06] text-[#EBEBF5]/75 hover:border-white/20 hover:text-white'
                            }`}
                          >
                            <span className="text-[11.5px] font-medium truncate">{snd.name}</span>
                            <button
                              type="button"
                              title={`Preview ${snd.name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                playClickSoundPreview(snd.id, settings.clickSoundVolume)
                              }}
                              className="w-6 h-6 rounded-lg bg-white/[0.07] hover:bg-[#2580FF] text-white/80 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                            >
                              <Play className="w-2.5 h-2.5 fill-current translate-x-[0.5px]" />
                            </button>
                          </div>
                        )
                      })}
                    </div>

                    <SliderControl
                      label="SFX Volume"
                      valueLabel={`${settings.clickSoundVolume}%`}
                      min={0}
                      max={100}
                      step={5}
                      value={settings.clickSoundVolume}
                      onChange={(val) => update('clickSoundVolume', val)}
                    />
                  </div>
                )}

                <ToggleRow
                  label="Zoom / Page Swoosh"
                  hint="Soft transition whoosh on zoom & scroll"
                  checked={settings.swooshSoundEnabled}
                  onToggle={() => {
                    const next = !settings.swooshSoundEnabled
                    update('swooshSoundEnabled', next)
                    if (next) playSwooshSound(settings.clickSoundVolume)
                  }}
                />
              </div>

              <div className="h-px bg-white/[0.06]" />

              {/* Zoom Duration, Regenerate & Spotlight Halo */}
              <div className="space-y-2.5">
                {settings.autoZoom && settings.autoZoomOnClicks && (
                  <>
                    <SliderControl
                      label="Click Zoom Duration"
                      valueLabel={`${((settings.clickZoomDurationMs ?? 1850) / 1000).toFixed(2)}s`}
                      min={1.0}
                      max={3.5}
                      step={0.05}
                      value={(settings.clickZoomDurationMs ?? 1850) / 1000}
                      onChange={(val) => update('clickZoomDurationMs', Math.round(val * 1000))}
                    />
                    {onRegenerateSmartZooms && (
                      <button
                        type="button"
                        onClick={onRegenerateSmartZooms}
                        className="w-full py-2 px-3 rounded-xl bg-[#162944] hover:bg-[#1D385C] border border-[#2580FF]/45 text-[11.5px] font-medium text-[#60A5FA] flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Regenerate Click Zooms</span>
                      </button>
                    )}
                  </>
                )}
                <ToggleRow
                  label="Cursor Halo Vignette"
                  checked={settings.spotlightEnabled}
                  onToggle={() => update('spotlightEnabled', !settings.spotlightEnabled)}
                />
              </div>
            </AdvancedSection>
          </>
        )}

        {/* ───────── TAB 3: CAMERA ───────── */}
        {activeTab === 'camera' && (
          <>
            <InspectorTabHeader
              title="Camera"
              advanced={advancedTabs.camera}
              onToggleAdvanced={() => toggleAdvancedTab('camera')}
            />

            {!hasWebcam && (
              <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.06] text-[11px] text-[#EBEBF5]/55 leading-relaxed">
                This clip does not contain a separate camera track. Layout preferences saved here still apply to camera recordings and presets.
              </div>
            )}

            {/* Main Camera Controls */}
            <div className="space-y-3">
              <ToggleRow
                label="Show Camera Bubble"
                checked={settings.webcamEnabled}
                onToggle={() => update('webcamEnabled', !settings.webcamEnabled)}
              />

              <div className="space-y-1.5">
                <div className="text-[12px] text-[#EBEBF5]/75">Shape</div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => update('webcamShape', 'circle')}
                    className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-colors ${
                      settings.webcamShape === 'circle'
                        ? 'bg-[#262629] text-white'
                        : 'text-[#EBEBF5]/50 hover:text-white'
                    }`}
                  >
                    Circle
                  </button>
                  <button
                    type="button"
                    onClick={() => update('webcamShape', 'rounded-square')}
                    className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-colors ${
                      settings.webcamShape === 'rounded-square'
                        ? 'bg-[#262629] text-white'
                        : 'text-[#EBEBF5]/50 hover:text-white'
                    }`}
                  >
                    Rounded Sq
                  </button>
                </div>
              </div>

              <SliderControl
                label="Bubble Size"
                valueLabel={`${settings.webcamSize}px`}
                min={120}
                max={340}
                step={4}
                value={settings.webcamSize}
                onChange={(val) => update('webcamSize', val)}
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-[#EBEBF5]/75">Position</span>
                  {activeWebcamAnchor === 'custom' && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/[0.06] text-[#EBEBF5]/60">
                      Custom
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {CORNERS.map((c) => {
                    const active = activeWebcamAnchor === c.id
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectPreset(c.id)}
                        className={`py-1.5 rounded-lg text-[11px] font-mono border transition-colors ${
                          active
                            ? 'bg-[#163159] border-[#3B82F6]/60 text-[#3B82F6] font-semibold'
                            : 'bg-[#0D0D0F] border-white/[0.07] text-[#EBEBF5]/60 hover:text-white'
                        }`}
                      >
                        {c.label}
                      </button>
                    )
                  })}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SIDE_PRESETS.map((p) => {
                    const active = activeWebcamAnchor === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPreset(p.id)}
                        className={`py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                          active
                            ? 'bg-[#163159] border-[#3B82F6]/60 text-[#3B82F6] font-semibold'
                            : 'bg-[#0D0D0F] border-white/[0.07] text-[#EBEBF5]/60 hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-1 border-t border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-[#EBEBF5]/75">Camera Framing</span>
                  <button
                    type="button"
                    disabled={!isFramingModified}
                    onClick={() =>
                      onChange({
                        ...settings,
                        camZoom: 1.0,
                        camPanX: 0,
                        camPanY: 0,
                      })
                    }
                    title="Reset camera framing to 1.0x centered"
                    className={`inline-flex items-center gap-1 text-[10.5px] font-medium transition-colors ${
                      isFramingModified
                        ? 'text-[#3B82F6] hover:text-[#60A5FA] cursor-pointer'
                        : 'text-[#EBEBF5]/25 cursor-default'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                    Reset
                  </button>
                </div>
                <SliderControl
                  label="Zoom"
                  valueLabel={`${camZoomVal.toFixed(2)}x`}
                  min={1.0}
                  max={2.5}
                  step={0.05}
                  value={camZoomVal}
                  onChange={(val) => update('camZoom', val)}
                />
                <SliderControl
                  label="Pan X"
                  valueLabel={`${camPanXVal > 0 ? `+${Math.round(camPanXVal)}` : Math.round(camPanXVal)}%`}
                  min={-100}
                  max={100}
                  step={1}
                  value={camPanXVal}
                  centered
                  onChange={(val) => update('camPanX', val)}
                />
                <SliderControl
                  label="Pan Y"
                  valueLabel={`${camPanYVal > 0 ? `+${Math.round(camPanYVal)}` : Math.round(camPanYVal)}%`}
                  min={-100}
                  max={100}
                  step={1}
                  value={camPanYVal}
                  centered
                  onChange={(val) => update('camPanY', val)}
                />
              </div>
            </div>

            {/* Advanced Camera Controls */}
            <AdvancedSection open={advancedTabs.camera}>
              <div className="space-y-3">
                <ToggleRow
                  label="Smart Dodge"
                  hint="Evades zoomed click targets"
                  checked={settings.smartDodge}
                  onToggle={() => update('smartDodge', !settings.smartDodge)}
                />
                <ToggleRow
                  label="Audio-Reactive Glow"
                  hint="Neon voice aura around camera"
                  checked={settings.webcamAudioGlow}
                  onToggle={() => update('webcamAudioGlow', !settings.webcamAudioGlow)}
                />
                {settings.webcamAudioGlow && (
                  <div className="space-y-2.5 pt-0.5 pl-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] text-[#EBEBF5]/65">Glow Color</span>
                      <div className="flex items-center gap-1.5">
                        {WEBCAM_GLOW_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => update('webcamGlowColor', c)}
                            className={`w-4 h-4 rounded-full border transition-transform ${
                              settings.webcamGlowColor === c
                                ? 'border-white scale-115 ring-2 ring-white/25'
                                : 'border-white/20 hover:scale-105'
                            }`}
                            style={{
                              backgroundColor: c,
                              boxShadow: settings.webcamGlowColor === c ? `0 0 8px ${c}` : undefined,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                    <ToggleRow
                      label="Frame Border Pulse"
                      hint="Also pulse video frame edge"
                      checked={settings.frameAudioGlow}
                      onToggle={() => update('frameAudioGlow', !settings.frameAudioGlow)}
                    />
                  </div>
                )}
              </div>
            </AdvancedSection>
          </>
        )}

        {/* ───────── TAB 4: MOBILE STUDIO & ANIMATED CAPTIONS ───────── */}
        {activeTab === 'mobile' && (
          <>
            <InspectorTabHeader
              title="Mobile Studio"
              advanced={advancedTabs.mobile}
              onToggleAdvanced={() => toggleAdvancedTab('mobile')}
            />

            {isMobileMode ? (
              <div className="space-y-3.5">
                {/* 6 Visual 1-Click Templates */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                      Templates
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#163159] border border-[#3B82F6]/40 text-[#60A5FA]">
                      {settings.aspectRatio}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'clean-studio',
                          title: 'Clean Studio',
                          sub: 'Blurred BG + expanding zoom',
                          thumb: (
                            <div className="w-8 h-12 rounded-[5px] bg-gradient-to-br from-[#312e81]/90 via-[#1e1b4b]/80 to-[#0f172a] border border-white/20 p-1 flex flex-col items-center justify-between relative">
                              <div className="w-full flex justify-end">
                                <div className="w-2 h-2 rounded-full bg-[#30D158]/70 border border-white/40" />
                              </div>
                              <div className="w-full h-4.5 rounded-[3px] bg-[#2580FF]/55 border border-white/40 shadow-sm" />
                              <div className="h-1 w-4/5 rounded-full bg-[#FACC15]" />
                            </div>
                          ),
                        },
                        {
                          id: 'hook-card',
                          title: 'Hook Card',
                          sub: 'Story text + screen',
                          thumb: (
                            <div className="w-8 h-12 rounded-[5px] bg-[#070709] border border-white/15 p-1 flex flex-col items-center justify-between">
                              <div className="space-y-0.5 w-full">
                                <div className="h-1 w-5/6 mx-auto rounded-full bg-white/85" />
                                <div className="h-1 w-3/5 mx-auto rounded-full bg-[#EF4444]" />
                              </div>
                              <div className="w-full h-5 rounded-[3px] bg-[#2580FF]/45 border border-[#60A5FA]/50" />
                              <div className="h-1 w-4/5 rounded-full bg-[#FACC15]" />
                            </div>
                          ),
                        },
                        {
                          id: 'stack',
                          title: 'Stack',
                          sub: 'Cam + ribbon + screen',
                          thumb: (
                            <div className="w-8 h-12 rounded-[5px] bg-[#070709] border border-white/15 p-0.5 flex flex-col items-center justify-between relative overflow-hidden">
                              <div className="w-full h-4 rounded-[3px] bg-[#30D158]/35 border border-white/25" />
                              <div className="w-full h-1 bg-[#FACC15] flex items-center justify-center">
                                <div className="w-5 h-2 rounded-[2px] bg-white -rotate-2" />
                              </div>
                              <div className="w-full h-4 rounded-[3px] bg-[#2580FF]/45 border border-[#60A5FA]/50" />
                            </div>
                          ),
                        },
                        {
                          id: 'bubble',
                          title: 'Bubble',
                          sub: 'Full screen + circle cam',
                          thumb: (
                            <div className="w-8 h-12 rounded-[5px] bg-[#2580FF]/30 border border-[#60A5FA]/45 relative overflow-hidden p-1 flex items-end justify-between">
                              <div className="w-3.5 h-3.5 rounded-full bg-[#30D158]/50 border-[1.5px] border-[#FACC15] mb-1.5" />
                              <div className="w-5 h-1 rounded-full bg-[#FACC15] mb-0.5" />
                            </div>
                          ),
                        },
                        {
                          id: 'cinematic',
                          title: 'Cinematic',
                          sub: 'Blurred movie backdrop',
                          thumb: (
                            <div className="w-8 h-12 rounded-[5px] bg-gradient-to-b from-[#1e1b4b]/80 via-[#312e81]/60 to-[#09090d] border border-white/15 p-1 flex flex-col items-center justify-center gap-1">
                              <div className="h-0.5 w-3 rounded-full bg-white/50" />
                              <div className="h-1 w-5 rounded-full bg-white/90" />
                              <div className="w-full h-4 rounded-[2px] bg-[#2580FF]/50 border border-white/25" />
                              <div className="h-1 w-4 rounded-full bg-white/75" />
                            </div>
                          ),
                        },
                        {
                          id: 'breaking-news',
                          title: 'Breaking News',
                          sub: 'Red badge + news ticker',
                          thumb: (
                            <div className="w-8 h-12 rounded-[5px] bg-[#070709] border border-white/15 p-0.5 flex flex-col justify-between">
                              <div className="space-y-0.5 px-0.5 pt-0.5">
                                <div className="h-1.5 w-3.5 rounded-[2px] bg-[#EF4444]" />
                                <div className="h-1 w-full rounded-full bg-white/90" />
                              </div>
                              <div>
                                <div className="w-full h-4 bg-[#2580FF]/45 border-t border-white/20" />
                                <div className="w-full h-1.5 bg-[#18181B] border-t border-[#EF4444]" />
                              </div>
                              <div className="h-1 w-4/5 mx-auto rounded-full bg-[#FACC15] mb-0.5" />
                            </div>
                          ),
                        },
                      ] as Array<{
                        id: MobileLayoutPreset
                        title: string
                        sub: string
                        thumb: JSX.Element
                      }>
                    ).map((tpl) => {
                      const active = settings.mobileLayoutPreset === tpl.id
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            onChange({
                              ...settings,
                              mobileLayoutPreset: tpl.id,
                              mobileScreenFraming:
                                tpl.id === 'bubble' ? 'smart-follow' : settings.mobileScreenFraming,
                              ...(tpl.id === 'hook-card' ? { mobileHookEnabled: true } : {}),
                            })
                          }}
                          className={`p-2 rounded-xl border text-left flex items-center gap-2 transition-all ${
                            active
                              ? 'bg-[#162944] border-[#2580FF] text-white shadow-[0_0_0_1px_rgba(37,128,255,0.28)]'
                              : 'bg-[#1A1A1E] border-white/[0.07] text-[#EBEBF5]/85 hover:border-white/25'
                          }`}
                        >
                          <div className="shrink-0">{tpl.thumb}</div>
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold leading-tight truncate">
                              {tpl.title}
                            </div>
                            <div className="text-[9px] text-[#EBEBF5]/50 leading-tight mt-0.5 line-clamp-2">
                              {tpl.sub}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Essential 2-3 Contextual Template Controls (Main) */}
                <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.07] space-y-2.5">
                  {settings.mobileLayoutPreset === 'clean-studio' && (
                    <>
                      <SliderControl
                        label="Wallpaper Blur"
                        valueLabel={`${settings.sceneBlur ?? 18}px`}
                        min={0}
                        max={40}
                        step={2}
                        value={settings.sceneBlur ?? 18}
                        onChange={(val) => update('sceneBlur', val)}
                      />
                      <ToggleRow
                        label="Auto-Zoom on Clicks"
                        checked={settings.autoZoom && settings.autoZoomOnClicks}
                        onToggle={() => {
                          const next = !(settings.autoZoom && settings.autoZoomOnClicks)
                          onChange({
                            ...settings,
                            autoZoom: next,
                            autoZoomOnClicks: next,
                          })
                        }}
                      />
                      {settings.autoZoom && settings.autoZoomOnClicks && (
                        <SliderControl
                          label="Zoom Strength"
                          valueLabel={`${settings.zoomStrength.toFixed(1)}x`}
                          min={1.4}
                          max={2.8}
                          step={0.1}
                          value={settings.zoomStrength}
                          onChange={(val) => update('zoomStrength', val)}
                        />
                      )}
                    </>
                  )}
                  {settings.mobileLayoutPreset === 'hook-card' && (
                    <>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#EBEBF5]/80 font-medium">Hook Story Text</span>
                          <span className="text-[9.5px] text-[#EBEBF5]/45">Use *word* to highlight</span>
                        </div>
                        <textarea
                          rows={2}
                          value={settings.mobileHookText}
                          maxLength={96}
                          onChange={(e) => update('mobileHookText', e.target.value)}
                          placeholder="Why creators switched to *this workflow*…"
                          className="w-full bg-[#161618] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[11.5px] text-white resize-none focus:outline-none focus:border-[#2580FF]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#EBEBF5]/65">Highlight Color</span>
                        <div className="flex items-center gap-1.5">
                          {['#EF4444', '#FACC15', '#22D3EE', '#30D158', '#A855F7'].map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => update('mobileHookHighlightColor', col)}
                              className={`w-4 h-4 rounded-full border ${
                                settings.mobileHookHighlightColor.toUpperCase() === col
                                  ? 'border-white scale-115 ring-2 ring-white/25'
                                  : 'border-white/20'
                              }`}
                              style={{ backgroundColor: col }}
                            />
                          ))}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={settings.mobileHandleTag}
                        maxLength={32}
                        onChange={(e) => update('mobileHandleTag', e.target.value)}
                        placeholder="@handle"
                        className="w-full bg-[#161618] border border-white/[0.1] rounded-lg px-2.5 py-1 text-[11px] text-white focus:outline-none focus:border-[#2580FF]"
                      />
                    </>
                  )}
                  {settings.mobileLayoutPreset === 'stack' && (
                    <>
                      {!hasWebcam && (
                        <div className="text-[10.5px] text-[#FFD60A]/85 bg-[#FF9F0A]/10 border border-[#FF9F0A]/25 rounded-lg px-2 py-1">
                          No webcam recorded — top cam slot collapses cleanly.
                        </div>
                      )}
                      <div className="space-y-1">
                        <div className="text-[11px] text-[#EBEBF5]/80 font-medium">
                          Center Ribbon Headline
                        </div>
                        <input
                          type="text"
                          value={settings.mobileStackHeadline}
                          maxLength={48}
                          onChange={(e) => update('mobileStackHeadline', e.target.value)}
                          placeholder="WAIT FOR THE RESULT"
                          className="w-full bg-[#161618] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[11.5px] text-white focus:outline-none focus:border-[#2580FF]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#EBEBF5]/65">Accent Line</span>
                        <div className="flex items-center gap-1.5">
                          {['#FACC15', '#EF4444', '#22D3EE', '#30D158', '#FFFFFF'].map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => update('mobileTemplateAccentColor', col)}
                              className={`w-4 h-4 rounded-full border ${
                                settings.mobileTemplateAccentColor.toUpperCase() === col
                                  ? 'border-white scale-115 ring-2 ring-white/25'
                                  : 'border-white/20'
                              }`}
                              style={{ backgroundColor: col }}
                            />
                          ))}
                        </div>
                      </div>
                      {hasWebcam && (
                        <SliderControl
                          label="Webcam Zoom / Fit"
                          valueLabel={`${settings.mobileWebcamZoom.toFixed(2)}x`}
                          min={1.0}
                          max={2.2}
                          step={0.05}
                          value={settings.mobileWebcamZoom}
                          onChange={(val) => update('mobileWebcamZoom', val)}
                        />
                      )}
                    </>
                  )}
                  {settings.mobileLayoutPreset === 'bubble' && (
                    <>
                      <div className="space-y-1">
                        <div className="text-[11px] text-[#EBEBF5]/80 font-medium">
                          Bubble Position
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {CORNERS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectPreset(c.id)}
                              className={`py-1 rounded-lg text-[10.5px] font-mono border ${
                                settings.mobileBubbleCorner === c.id && activeWebcamAnchor !== 'custom'
                                  ? 'bg-[#163159] border-[#3B82F6] text-white font-semibold'
                                  : 'bg-[#161618] border-white/[0.08] text-[#EBEBF5]/65'
                              }`}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#EBEBF5]/65">Ring Color</span>
                        <div className="flex items-center gap-1.5">
                          {['#FACC15', '#2580FF', '#22D3EE', '#30D158', '#EF4444', '#FFFFFF'].map(
                            (col) => (
                              <button
                                key={col}
                                type="button"
                                onClick={() => update('mobileTemplateAccentColor', col)}
                                className={`w-4 h-4 rounded-full border ${
                                  settings.mobileTemplateAccentColor.toUpperCase() === col
                                    ? 'border-white scale-115 ring-2 ring-white/25'
                                    : 'border-white/20'
                                }`}
                                style={{ backgroundColor: col }}
                              />
                            )
                          )}
                        </div>
                      </div>
                      <SliderControl
                        label="Bubble Size"
                        valueLabel={`${settings.webcamSize}px`}
                        min={120}
                        max={320}
                        step={4}
                        value={settings.webcamSize}
                        onChange={(val) => update('webcamSize', val)}
                      />
                    </>
                  )}
                  {settings.mobileLayoutPreset === 'cinematic' && (
                    <>
                      <input
                        type="text"
                        value={settings.mobileCinematicKicker}
                        maxLength={36}
                        onChange={(e) => update('mobileCinematicKicker', e.target.value)}
                        placeholder="CHAPTER 1 · DEMO"
                        className="w-full bg-[#161618] border border-white/[0.1] rounded-lg px-2.5 py-1 text-[11px] text-white uppercase tracking-wider focus:outline-none focus:border-[#2580FF]"
                      />
                      <input
                        type="text"
                        value={settings.mobileCinematicTitle}
                        maxLength={48}
                        onChange={(e) => update('mobileCinematicTitle', e.target.value)}
                        placeholder="Main Centered Title"
                        className="w-full bg-[#161618] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[11.5px] text-white focus:outline-none focus:border-[#2580FF]"
                      />
                      <SliderControl
                        label="Ambient Blur"
                        valueLabel={`${settings.mobileCinematicBlur}px`}
                        min={12}
                        max={44}
                        step={2}
                        value={settings.mobileCinematicBlur}
                        onChange={(val) => update('mobileCinematicBlur', val)}
                      />
                    </>
                  )}
                  {settings.mobileLayoutPreset === 'breaking-news' && (
                    <>
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={settings.mobileNewsBadgeText}
                          maxLength={16}
                          onChange={(e) => update('mobileNewsBadgeText', e.target.value)}
                          placeholder="BREAKING"
                          className="col-span-1 bg-[#EF4444]/15 border border-[#EF4444]/50 rounded-lg px-2 py-1 text-[10.5px] font-bold text-white uppercase focus:outline-none"
                        />
                        <input
                          type="text"
                          value={settings.mobileNewsSourceText}
                          maxLength={32}
                          onChange={(e) => update('mobileNewsSourceText', e.target.value)}
                          placeholder="SOURCE: STUDIO"
                          className="col-span-2 bg-[#161618] border border-white/[0.1] rounded-lg px-2 py-1 text-[10.5px] text-white focus:outline-none focus:border-[#2580FF]"
                        />
                      </div>
                      <input
                        type="text"
                        value={settings.mobileNewsHeadline}
                        maxLength={64}
                        onChange={(e) => update('mobileNewsHeadline', e.target.value)}
                        placeholder="MAIN UPPERCASE HEADLINE"
                        className="w-full bg-[#161618] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[11.5px] text-white focus:outline-none focus:border-[#2580FF]"
                      />
                      <input
                        type="text"
                        value={settings.mobileNewsTickerText}
                        maxLength={120}
                        onChange={(e) => update('mobileNewsTickerText', e.target.value)}
                        placeholder="Scrolling news ticker text…"
                        className="w-full bg-[#161618] border border-white/[0.1] rounded-lg px-2.5 py-1 text-[11px] text-white focus:outline-none focus:border-[#2580FF]"
                      />
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.06] text-[11px] text-[#EBEBF5]/60 leading-relaxed flex items-start gap-2">
                <Eye className="w-3.5 h-3.5 text-[#3B82F6] shrink-0 mt-0.5" />
                <span>
                  Switch aspect ratio above canvas to <span className="font-mono text-white">9:16</span>,{' '}
                  <span className="font-mono text-white">4:5</span>, or <span className="font-mono text-white">3:4</span> for the 6 Vertical Templates.
                </span>
              </div>
            )}

            <div className="h-px bg-white/[0.06]" />

            {/* Quick jump to Captions & Groq Transcribe */}
            <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/55">
                  <MessageSquareText className="w-3 h-3 text-[#22D3EE]" />
                  Captions{captions.length > 0 ? ` (${captions.length})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('captions')}
                  className="text-[10.5px] font-medium text-[#3B82F6] hover:text-[#60A5FA] transition-colors"
                >
                  Open Transcribe →
                </button>
              </div>
              <ToggleRow
                label="Show Captions"
                checked={settings.captionsEnabled}
                onToggle={() => update('captionsEnabled', !settings.captionsEnabled)}
              />
            </div>

            {/* Unified Mobile Advanced Controls */}
            <AdvancedSection open={advancedTabs.mobile}>
              {isMobileMode && (
                <div className="space-y-2.5">
                  {settings.mobileLayoutPreset !== 'bubble' && (
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => update('mobileScreenFraming', 'smart-follow')}
                        className={`py-1 rounded-lg text-[10.5px] font-medium transition-colors ${
                          settings.mobileScreenFraming === 'smart-follow'
                            ? 'bg-[#2580FF] text-white'
                            : 'text-[#EBEBF5]/55 hover:text-white'
                        }`}
                      >
                        Smart Follow
                      </button>
                      <button
                        type="button"
                        onClick={() => update('mobileScreenFraming', 'full-fit')}
                        className={`py-1 rounded-lg text-[10.5px] font-medium transition-colors ${
                          settings.mobileScreenFraming === 'full-fit'
                            ? 'bg-[#2580FF] text-white'
                            : 'text-[#EBEBF5]/55 hover:text-white'
                        }`}
                      >
                        Full Screen Fit
                      </button>
                    </div>
                  )}
                  {hasWebcam && settings.mobileLayoutPreset === 'stack' && (
                    <SliderControl
                      label="Top Cam Height"
                      valueLabel={`${settings.mobileTopCamHeightPct}%`}
                      min={22}
                      max={40}
                      step={2}
                      value={settings.mobileTopCamHeightPct}
                      onChange={(val) => update('mobileTopCamHeightPct', val)}
                    />
                  )}
                  {settings.mobileLayoutPreset === 'clean-studio' && hasWebcam && (
                    <ToggleRow
                      label="Webcam Bubble"
                      checked={settings.webcamEnabled}
                      onToggle={() => update('webcamEnabled', !settings.webcamEnabled)}
                    />
                  )}
                  {settings.mobileLayoutPreset === 'clean-studio' &&
                    settings.autoZoom &&
                    settings.autoZoomOnClicks && (
                      <SliderControl
                        label="Click Zoom Duration"
                        valueLabel={`${((settings.clickZoomDurationMs ?? 1850) / 1000).toFixed(2)}s`}
                        min={1.0}
                        max={3.5}
                        step={0.05}
                        value={(settings.clickZoomDurationMs ?? 1850) / 1000}
                        onChange={(val) => update('clickZoomDurationMs', Math.round(val * 1000))}
                      />
                    )}
                  <SliderControl
                    label="Screen Padding"
                    valueLabel={`${settings.padding}px`}
                    min={0}
                    max={80}
                    step={4}
                    value={Math.min(80, settings.padding)}
                    onChange={(val) => update('padding', val)}
                  />
                  <SliderControl
                    label="Zone Gap"
                    valueLabel={`${settings.mobileZoneGap}px`}
                    min={8}
                    max={40}
                    step={2}
                    value={Math.min(40, settings.mobileZoneGap)}
                    onChange={(val) => update('mobileZoneGap', val)}
                  />
                  {onToggleMobileSafeZone && (
                    <ToggleRow
                      label="Social Safe-Zone Guide"
                      hint="Preview TikTok / Reels UI limits"
                      checked={showMobileSafeZone}
                      onToggle={onToggleMobileSafeZone}
                    />
                  )}
                </div>
              )}
            </AdvancedSection>
          </>
        )}

        {/* ───────── TAB 4.5: CAPTIONS & GROQ WHISPER TRANSCRIBE ───────── */}
        {activeTab === 'captions' && (
          <>
            <InspectorTabHeader
              title="Captions"
              advanced={advancedTabs.mobile}
              onToggleAdvanced={() => toggleAdvancedTab('mobile')}
            />

            {!groqConfigured ? (
              /* Clean Settings-First Setup Card when API key is not configured */
              <div className="p-3 rounded-xl bg-[#0D0D0F] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-[#163159] border border-[#3B82F6]/35 flex items-center justify-center shrink-0">
                    <KeyRound className="w-3.5 h-3.5 text-[#60A5FA]" />
                  </div>
                  <div className="text-[11.5px] font-semibold text-white">
                    Groq Whisper Setup Required
                  </div>
                </div>
                <p className="text-[10.5px] text-[#EBEBF5]/60 leading-relaxed">
                  Add your Groq API key in Settings to generate synced captions and transcribe
                  pre-made videos.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenSettings?.('transcription')}
                  className="w-full py-2 px-3 rounded-xl bg-[#2580FF] hover:bg-[#3A8EFF] text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5 shadow-[0_4px_14px_rgba(37,128,255,0.3)] transition-all"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Open Settings to Add API Key</span>
                </button>
              </div>
            ) : (
              /* Clean Editor Transcribe Panel (once API key is saved in Settings) */
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                      Language
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenSettings?.('transcription')}
                      className="text-[10px] text-[#60A5FA] hover:text-[#93C5FD] flex items-center gap-1 transition-colors"
                      title="Change Groq API Key or Whisper Model in Settings"
                    >
                      <span className="font-mono">
                        {groqModel === 'whisper-large-v3' ? 'Large v3' : 'Turbo'}
                      </span>
                      <span>· Settings</span>
                    </button>
                  </div>
                  <select
                    value={groqLanguage}
                    onChange={(e) => handleChangeGroqLanguage(e.target.value)}
                    className="w-full bg-[#0D0D0F] border border-white/[0.1] rounded-xl px-2.5 py-2 text-[11.5px] text-white focus:outline-none focus:border-[#2580FF]"
                  >
                    <option value="auto">Auto-Detect</option>
                    <option value="roman-ur">Roman Urdu</option>
                    <option value="ur">Urdu (اردو)</option>
                    <option value="en">English</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                    <option value="ar">Arabic (العربية)</option>
                    <option value="es">Spanish (Español)</option>
                    <option value="fr">French (Français)</option>
                    <option value="de">German (Deutsch)</option>
                    <option value="pt">Portuguese (Português)</option>
                    <option value="tr">Turkish (Türkçe)</option>
                    <option value="zh">Chinese (中文)</option>
                    <option value="ja">Japanese (日本語)</option>
                  </select>
                </div>

                {onAutoTranscribe && (
                  <button
                    type="button"
                    disabled={transcribing || externalTranscribing}
                    onClick={() =>
                      onAutoTranscribe({ model: groqModel, language: groqLanguage })
                    }
                    className="w-full py-2 px-3 rounded-xl bg-[#2580FF] hover:bg-[#3A8EFF] disabled:opacity-60 text-white text-[12px] font-semibold flex items-center justify-center gap-2 shadow-[0_4px_14px_rgba(37,128,255,0.35)] transition-all"
                  >
                    <Wand2 className={`w-3.5 h-3.5 ${transcribing ? 'animate-spin' : ''}`} />
                    <span>
                      {transcribing ? 'Transcribing Recording...' : 'Transcribe Current Recording'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={externalTranscribing || transcribing}
                  onClick={handleTranscribeExternalMedia}
                  className="w-full py-2 px-3 rounded-xl bg-[#1C1C1F] hover:bg-[#242429] disabled:opacity-60 border border-white/[0.09] text-white text-[11.5px] font-medium flex items-center justify-center gap-2 transition-all"
                >
                  <FileAudio
                    className={`w-3.5 h-3.5 text-[#22D3EE] ${
                      externalTranscribing ? 'animate-pulse' : ''
                    }`}
                  />
                  <span>
                    {externalTranscribing
                      ? 'Transcribing Media...'
                      : 'Transcribe Pre-Made Video...'}
                  </span>
                </button>
              </div>
            )}

            <div className="space-y-2">

              {(transcribing || externalTranscribing) &&
                (transcribeProgress || externalProgress) && (
                  <div className="p-2 rounded-xl bg-[#0D0D0F] border border-white/[0.07] space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px] text-[#EBEBF5]/75">
                      <span className="truncate">
                        {(externalTranscribing ? externalProgress : transcribeProgress)?.stage}
                      </span>
                      <span className="font-mono shrink-0">
                        {(externalTranscribing ? externalProgress : transcribeProgress)?.pct ?? 0}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[#22D3EE] transition-all duration-150"
                        style={{
                          width: `${
                            (externalTranscribing ? externalProgress : transcribeProgress)?.pct ?? 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

              {externalError && !externalTranscribing && (
                <div className="px-2.5 py-1.5 rounded-lg bg-[#FF453A]/10 border border-[#FF453A]/35 text-[10.5px] text-[#FF8A80]">
                  {externalError}
                </div>
              )}

              {transcribeStatus && !transcribing && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg border text-[10.5px] ${
                    transcribeStatus.startsWith('Error:')
                      ? 'bg-[#FF453A]/10 border-[#FF453A]/35 text-[#FF8A80]'
                      : 'bg-[#0D0D0F] border-white/[0.06] text-[#EBEBF5]/70'
                  }`}
                >
                  {transcribeStatus}
                </div>
              )}

              {exportedNotice && (
                <div className="px-2.5 py-1 rounded-lg bg-[#30D158]/15 border border-[#30D158]/35 text-[10.5px] text-[#30D158]">
                  {exportedNotice}
                </div>
              )}
            </div>

            {/* External Pre-Made Media Timestamped Transcript Card */}
            {externalTranscript && (
              <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-[#22D3EE]/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-white truncate">
                      {externalTranscript.fileName}
                    </div>
                    <div className="text-[9.5px] text-[#EBEBF5]/50 font-mono">
                      {externalTranscript.segments.length} segments ·{' '}
                      {externalTranscript.language.toUpperCase()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExternalTranscript(null)}
                    className="text-[#EBEBF5]/40 hover:text-white p-0.5"
                    title="Close external transcript"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => handleCopyTranscriptText(externalTranscript.text, 'ext')}
                    className="py-1 px-1.5 rounded-lg bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.08] text-[10px] font-medium text-white flex items-center justify-center gap-1"
                  >
                    <Copy className="w-2.5 h-2.5 text-[#22D3EE]" />
                    <span>{copiedNotice === 'ext' ? 'Copied!' : 'Copy Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleExportTranscript(
                        formatTranscriptToSrt(externalTranscript.segments),
                        externalTranscript.fileName,
                        'srt'
                      )
                    }
                    className="py-1 px-1.5 rounded-lg bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.08] text-[10px] font-medium text-white flex items-center justify-center gap-1"
                  >
                    <Download className="w-2.5 h-2.5 text-[#3B82F6]" />
                    <span>Export .SRT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleExportTranscript(
                        externalTranscript.text,
                        externalTranscript.fileName,
                        'txt'
                      )
                    }
                    className="py-1 px-1.5 rounded-lg bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.08] text-[10px] font-medium text-white flex items-center justify-center gap-1"
                  >
                    <Download className="w-2.5 h-2.5 text-[#A855F7]" />
                    <span>Export .TXT</span>
                  </button>
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
                  {externalTranscript.segments.map((seg) => {
                    const effectiveDir = resolveEffectiveDirection(
                      seg.text,
                      settings.captionDirection ?? 'auto'
                    )
                    return (
                      <div
                        key={seg.id}
                        dir={effectiveDir}
                        className={`px-2 py-1.5 rounded-lg bg-[#141416] border border-white/[0.05] text-[10.5px] leading-snug text-[#EBEBF5]/90 ${
                          effectiveDir === 'rtl' ? 'text-right' : 'text-left'
                        }`}
                      >
                        <span
                          dir="ltr"
                          className={`inline-block font-mono text-[9.5px] text-[#22D3EE] ${
                            effectiveDir === 'rtl' ? 'ml-1.5' : 'mr-1.5'
                          }`}
                        >
                          [{formatSecTimestampShort(seg.start)}–{formatSecTimestampShort(seg.end)}]
                        </span>
                        <span>{seg.text}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="h-px bg-white/[0.06]" />

            {/* Core Recording Timeline Captions Controls */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                  <MessageSquareText className="w-3 h-3 text-[#22D3EE]" />
                  Recording Captions
                </span>
                {captions.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearCaptions}
                    className="text-[10.5px] text-[#FF453A] hover:underline"
                  >
                    Clear ({captions.length})
                  </button>
                )}
              </div>

              {captions.length > 0 && (
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyTranscriptText(
                        captions.map((c) => c.text).join(' ').trim(),
                        'rec'
                      )
                    }
                    className="py-1 px-1.5 rounded-lg bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.08] text-[10px] font-medium text-white flex items-center justify-center gap-1"
                  >
                    <Copy className="w-2.5 h-2.5 text-[#22D3EE]" />
                    <span>{copiedNotice === 'rec' ? 'Copied!' : 'Copy Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleExportTranscript(
                        formatCaptionsToSrt(captions),
                        'recording-captions',
                        'srt'
                      )
                    }
                    className="py-1 px-1.5 rounded-lg bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.08] text-[10px] font-medium text-white flex items-center justify-center gap-1"
                  >
                    <Download className="w-2.5 h-2.5 text-[#3B82F6]" />
                    <span>Export .SRT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleExportTranscript(
                        captions.map((c) => c.text).join(' ').trim(),
                        'recording-transcript',
                        'txt'
                      )
                    }
                    className="py-1 px-1.5 rounded-lg bg-[#1A1A1E] hover:bg-[#242429] border border-white/[0.08] text-[10px] font-medium text-white flex items-center justify-center gap-1"
                  >
                    <Download className="w-2.5 h-2.5 text-[#A855F7]" />
                    <span>Export .TXT</span>
                  </button>
                </div>
              )}

              <ToggleRow
                label="Show Captions"
                checked={settings.captionsEnabled}
                onToggle={() => update('captionsEnabled', !settings.captionsEnabled)}
              />

              {/* Compact Text Direction Selector (Auto | LTR | RTL) */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#EBEBF5]/70">Text Direction</span>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-[#0D0D0F] border border-white/[0.07]">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'ltr', label: 'LTR' },
                      { id: 'rtl', label: 'RTL' },
                    ] as Array<{ id: CaptionDirection; label: string }>
                  ).map((opt) => {
                    const active = (settings.captionDirection ?? 'auto') === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => update('captionDirection', opt.id)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                          active
                            ? 'bg-[#2580FF] text-white'
                            : 'text-[#EBEBF5]/55 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {settings.captionsEnabled && (
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'pop-highlight', label: 'Pop Highlight' },
                      { id: 'apple-clean', label: 'Apple Clean' },
                      { id: 'neon-kinetic', label: 'Neon Kinetic' },
                      { id: 'subtitle-classic', label: 'Subtitle Classic' },
                    ] as Array<{ id: CaptionStyle; label: string }>
                  ).map((st) => {
                    const active = settings.captionStyle === st.id
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => update('captionStyle', st.id)}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all ${
                          active
                            ? 'bg-[#162944] border-[#2580FF] text-white'
                            : 'bg-[#1A1A1E] border-white/[0.07] text-[#EBEBF5]/75 hover:text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Advanced Captions Styling & Inline Editor */}
            <AdvancedSection open={advancedTabs.mobile}>
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    ref={srtInputRef}
                    type="file"
                    accept=".srt,.vtt,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (!file || !onImportSrt) return
                      file.text().then((txt) => onImportSrt(txt)).catch(() => {})
                      e.target.value = ''
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => srtInputRef.current?.click()}
                    className="py-1.5 px-2 rounded-lg bg-[#1A1A1E] hover:bg-[#222228] border border-white/[0.08] text-[11px] font-medium text-[#EBEBF5]/85 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <FileUp className="w-3 h-3 text-[#22D3EE]" />
                    <span>Import .srt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteScriptOpen((v) => !v)}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      pasteScriptOpen
                        ? 'bg-[#163159] border-[#3B82F6] text-white'
                        : 'bg-[#1A1A1E] hover:bg-[#222228] border-white/[0.08] text-[#EBEBF5]/85'
                    }`}
                  >
                    <MessageSquareText className="w-3 h-3 text-[#3B82F6]" />
                    <span>Paste Script</span>
                  </button>
                </div>

                {pasteScriptOpen && onSyncPastedScript && (
                  <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.08] space-y-2">
                    {(() => {
                      const draftDir = resolveEffectiveDirection(
                        scriptDraft,
                        settings.captionDirection ?? 'auto'
                      )
                      return (
                        <textarea
                          rows={3}
                          dir={draftDir}
                          value={scriptDraft}
                          onChange={(e) => setScriptDraft(e.target.value)}
                          placeholder="Paste your voiceover script here to auto-sync with speech peaks…"
                          className={`w-full bg-[#161618] border border-white/[0.1] rounded-lg px-2 py-1.5 text-[11px] text-white resize-none focus:outline-none focus:border-[#2580FF] ${
                            draftDir === 'rtl' ? 'text-right' : 'text-left'
                          }`}
                        />
                      )
                    })()}
                    <button
                      type="button"
                      disabled={!scriptDraft.trim()}
                      onClick={() => {
                        onSyncPastedScript(scriptDraft)
                        setPasteScriptOpen(false)
                      }}
                      className="w-full py-1.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] disabled:opacity-40 text-white text-[11px] font-semibold"
                    >
                      Auto-Sync to Speech
                    </button>
                  </div>
                )}

                {settings.captionsEnabled && (
                  <>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-[#EBEBF5]/65">Active Color</span>
                      <div className="flex items-center gap-1.5">
                        {['#FFD60A', '#2580FF', '#22D3EE', '#30D158', '#FF453A', '#FFFFFF'].map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => update('captionHighlightColor', c)}
                            className={`w-4 h-4 rounded-full border transition-transform ${
                              settings.captionHighlightColor.toUpperCase() === c
                                ? 'border-[#2580FF] scale-115 ring-2 ring-[#2580FF]/45'
                                : 'border-white/20'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>

                    <SliderControl
                      label="Font Size"
                      valueLabel={`${settings.captionFontSize}px`}
                      min={28}
                      max={76}
                      step={2}
                      value={settings.captionFontSize}
                      onChange={(val) => update('captionFontSize', val)}
                    />
                    <SliderControl
                      label="Words Per Line"
                      valueLabel={`${settings.captionWordsPerLine}`}
                      min={2}
                      max={6}
                      step={1}
                      value={settings.captionWordsPerLine}
                      onChange={(val) => update('captionWordsPerLine', val)}
                    />
                    <SliderControl
                      label="Vertical Offset"
                      valueLabel={`${settings.captionVerticalOffset}px`}
                      min={36}
                      max={240}
                      step={6}
                      value={settings.captionVerticalOffset}
                      onChange={(val) => update('captionVerticalOffset', val)}
                    />

                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0D0D0F] border border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => update('captionPosition', 'bottom')}
                        className={`py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          settings.captionPosition === 'bottom'
                            ? 'bg-[#262629] text-white'
                            : 'text-[#EBEBF5]/55 hover:text-white'
                        }`}
                      >
                        Bottom Safe
                      </button>
                      <button
                        type="button"
                        onClick={() => update('captionPosition', 'center-low')}
                        className={`py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          settings.captionPosition === 'center-low'
                            ? 'bg-[#262629] text-white'
                            : 'text-[#EBEBF5]/55 hover:text-white'
                        }`}
                      >
                        Center-Low
                      </button>
                    </div>
                  </>
                )}

                {/* Inline Transcript Editor List */}
                {captions.length > 0 && (
                  <div className="space-y-1.5 pt-1 max-h-56 overflow-y-auto pr-0.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/40">
                      Transcript ({captions.length})
                    </div>
                    {captions.map((cap) => {
                      const isSel = selectedCaptionId === cap.id
                      const effectiveDir = resolveEffectiveDirection(
                        cap.text,
                        settings.captionDirection ?? 'auto'
                      )
                      return (
                        <div
                          key={cap.id}
                          onClick={() => {
                            onSelectCaption?.(cap.id)
                            onSeekToMs?.(cap.startTime + 60)
                          }}
                          className={`p-2 rounded-xl border space-y-1 cursor-pointer transition-colors ${
                            isSel
                              ? 'bg-[#162944] border-[#22D3EE]/70'
                              : 'bg-[#0D0D0F] border-white/[0.06] hover:border-white/15'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[9.5px] font-mono text-[#EBEBF5]/55">
                            <span>
                              {(cap.startTime / 1000).toFixed(1)}s – {(cap.endTime / 1000).toFixed(1)}s
                            </span>
                            {onDeleteCaption && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onDeleteCaption(cap.id)
                                }}
                                className="text-[#EBEBF5]/40 hover:text-[#FF453A]"
                                title="Delete caption"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            dir={effectiveDir}
                            value={cap.text}
                            onChange={(e) => {
                              const txt = e.target.value
                              onUpdateCaption?.(
                                {
                                  ...cap,
                                  text: txt,
                                  words: rebuildWordsFromText(txt, cap.startTime, cap.endTime),
                                },
                                true
                              )
                            }}
                            className={`w-full bg-[#161618] border border-white/[0.08] rounded-md px-2 py-1 text-[11px] text-white focus:outline-none focus:border-[#22D3EE] ${
                              effectiveDir === 'rtl' ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </AdvancedSection>
          </>
        )}

        {/* ───────── TAB 5: AUDIO & BACKGROUND MUSIC ───────── */}
        {activeTab === 'audio' && (
          <>
            <InspectorTabHeader
              title="Audio"
              advanced={advancedTabs.audio}
              onToggleAdvanced={() => toggleAdvancedTab('audio')}
            />

            {/* Voice Enhancer (Main) */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                <Volume2 className="w-3 h-3 text-[#3B82F6]" />
                Voice
              </div>
              <ToggleRow
                label="Studio Voice Enhancer"
                hint="HPF 85Hz + clarity + compressor"
                checked={settings.voiceEnhancerEnabled}
                onToggle={() => update('voiceEnhancerEnabled', !settings.voiceEnhancerEnabled)}
              />
            </div>

            <div className="h-px bg-white/[0.06]" />

            {/* Background Music Quick Selector & Volume (Main) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                  <Music className="w-3 h-3 text-[#A855F7]" />
                  Background Music
                </span>
                {musicConfig && onRemoveMusic && (
                  <button
                    type="button"
                    onClick={onRemoveMusic}
                    className="text-[10.5px] text-[#FF453A] hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>

              {onImportMusicFile && (
                <button
                  type="button"
                  disabled={musicLoading}
                  onClick={onImportMusicFile}
                  className="w-full py-2 px-3 rounded-xl bg-[#1C1C1F] hover:bg-[#242429] disabled:opacity-50 border border-white/[0.09] text-[11.5px] font-medium text-white flex items-center justify-center gap-2 transition-all"
                >
                  <Upload className="w-3.5 h-3.5 text-[#A855F7]" />
                  <span>{musicLoading ? 'Loading Audio…' : 'Import Music (.mp3, .wav)'}</span>
                </button>
              )}

              {onSelectBuiltInMusic && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-medium text-[#EBEBF5]/45">
                    Built-In Studio Loops
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {BUILT_IN_MUSIC_LOOPS.map((lp) => {
                      const active =
                        musicConfig?.sourceKind === 'preset' && musicConfig?.presetId === lp.id
                      return (
                        <button
                          key={lp.id}
                          type="button"
                          disabled={musicLoading}
                          onClick={() => onSelectBuiltInMusic(lp.id)}
                          className={`px-2.5 py-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                            active
                              ? 'bg-[#163159] border-[#3B82F6] text-white'
                              : 'bg-[#0D0D0F] border-white/[0.07] text-[#EBEBF5]/85 hover:border-white/20'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11.5px] font-medium truncate">{lp.name}</div>
                            <div className="text-[9.5px] text-[#EBEBF5]/45 truncate">
                              {lp.tagline} · {lp.bpm} BPM
                            </div>
                          </div>
                          {active ? (
                            <Check className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                          ) : (
                            <Play className="w-3 h-3 text-[#EBEBF5]/45 shrink-0" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {musicConfig && onUpdateMusicConfig && (
                <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.07] space-y-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-white truncate">{musicConfig.name}</span>
                    <span className="font-mono text-[10px] text-[#A855F7] shrink-0">Active</span>
                  </div>
                  <SliderControl
                    label="Music Volume"
                    valueLabel={`${musicConfig.volume}%`}
                    min={0}
                    max={100}
                    step={2}
                    value={musicConfig.volume}
                    onChange={(val) => onUpdateMusicConfig({ ...musicConfig, volume: val })}
                  />
                </div>
              )}
            </div>

            {/* Advanced Audio Controls (Ducking, Loop, Fades, Silence Trim) */}
            <AdvancedSection open={advancedTabs.audio}>
              {musicConfig && onUpdateMusicConfig && (
                <div className="space-y-2.5">
                  <ToggleRow
                    label="Auto-Duck on Voice"
                    hint="Smoothly dips music when speaking"
                    checked={musicConfig.autoDuck}
                    onToggle={() =>
                      onUpdateMusicConfig({ ...musicConfig, autoDuck: !musicConfig.autoDuck })
                    }
                  />
                  {musicConfig.autoDuck && (
                    <SliderControl
                      label="Duck Level"
                      valueLabel={`${musicConfig.duckLevel}%`}
                      min={10}
                      max={60}
                      step={2}
                      value={musicConfig.duckLevel}
                      onChange={(val) => onUpdateMusicConfig({ ...musicConfig, duckLevel: val })}
                    />
                  )}
                  <ToggleRow
                    label="Loop Music"
                    checked={musicConfig.loop}
                    onToggle={() => onUpdateMusicConfig({ ...musicConfig, loop: !musicConfig.loop })}
                  />
                  <SliderControl
                    label="Fade In"
                    valueLabel={`${musicConfig.fadeInSec.toFixed(1)}s`}
                    min={0}
                    max={3}
                    step={0.2}
                    value={musicConfig.fadeInSec}
                    onChange={(val) => onUpdateMusicConfig({ ...musicConfig, fadeInSec: val })}
                  />
                  <SliderControl
                    label="Fade Out"
                    valueLabel={`${musicConfig.fadeOutSec.toFixed(1)}s`}
                    min={0}
                    max={3}
                    step={0.2}
                    value={musicConfig.fadeOutSec}
                    onChange={(val) => onUpdateMusicConfig({ ...musicConfig, fadeOutSec: val })}
                  />
                </div>
              )}

              {musicConfig && onUpdateMusicConfig && onToggleSilenceRemoval && (
                <div className="h-px bg-white/[0.06]" />
              )}

              {onToggleSilenceRemoval && (
                <div className="space-y-2">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#EBEBF5]/40">
                    Silence Cleanup
                  </div>
                  <button
                    type="button"
                    disabled={silenceCount === 0 && !silenceRemoved}
                    onClick={onToggleSilenceRemoval}
                    className={`w-full py-2 px-3 rounded-xl border text-[11.5px] font-medium flex items-center justify-between transition-all ${
                      silenceRemoved
                        ? 'bg-[#30D158]/15 border-[#30D158]/40 text-[#30D158]'
                        : silenceCount > 0
                        ? 'bg-[#1C1C1F] hover:bg-[#242428] border-white/[0.09] text-[#EBEBF5]/90'
                        : 'bg-[#0D0D0F] border-white/[0.05] text-[#EBEBF5]/30 cursor-not-allowed'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Scissors className="w-3.5 h-3.5" />
                      {silenceRemoved ? 'Silent Gaps Cut' : 'Auto-Cut Silence (>1.5s)'}
                    </span>
                    <span className="font-mono text-[11px]">{silenceCount}</span>
                  </button>
                </div>
              )}
            </AdvancedSection>
          </>
        )}

        {/* ───────── TAB 5: EDITOR PREFERENCES & SHORTCUTS ───────── */}
        {activeTab === 'settings' && (
          <>
            <h2 className="text-[15px] font-semibold text-white tracking-[-0.015em]">
              Studio Shortcuts
            </h2>
            <div className="space-y-2 text-[11.5px]">
              {[
                { key: 'Space', label: 'Play / Pause canvas' },
                { key: 'S', label: 'Split clip at playhead' },
                { key: 'Ctrl + Z', label: 'Undo timeline/style change' },
                { key: 'Ctrl + Shift + Z', label: 'Redo change' },
                { key: 'Ctrl + K', label: 'Command Palette' },
                { key: 'Shift + Drag', label: 'Select range on timeline' },
                { key: 'Esc', label: 'Exit blur or callout tool' },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0D0F] border border-white/[0.06]"
                >
                  <span className="text-[#EBEBF5]/75">{item.label}</span>
                  <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.08] text-white">
                    {item.key}
                  </kbd>
                </div>
              ))}
            </div>
            <div className="p-2.5 rounded-xl bg-[#0D0D0F] border border-white/[0.06] text-[11px] text-[#EBEBF5]/55 leading-relaxed">
              Changes to styling, zoom blocks, splits, cuts, blurs, and callouts are auto-saved per project automatically.
            </div>
          </>
        )}
      </div>
    </aside>
  )
}

export default memo(EditorSidebar)
