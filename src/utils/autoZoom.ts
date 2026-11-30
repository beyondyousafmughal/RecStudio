import type { BackgroundMusicConfig } from './musicEngine'
import { APP_HANDLE, APP_STUDIO_TITLE } from '../constants/brand'

export interface ClickPoint {
  ts: number
  normX: number
  normY: number
  strengthOverride?: number
}

export interface ScrollNavEvent {
  ts: number
  kind: 'scroll' | 'nav'
  normX: number
  normY: number
  delta?: number
  action?: string
}

export interface CursorSample {
  ts: number
  normX: number
  normY: number
}

export interface KeystrokeEvent {
  ts: number
  keys: string
}

export interface BlurRegion {
  id: string
  normX: number
  normY: number
  normW: number
  normH: number
  startMs: number
  endMs: number
  intensity: number
}

export type MotionPresetId = 'focused' | 'cinematic'
export type MotionEaseStyle = 'cubic' | 'quintic'

export const CONNECT_ZOOMS_MAX_GAP_MS = 750
export const ZOOM_MIN_GAP_MS = 120
export const ZOOM_MIN_DURATION_MS = 650

export const MOTION_PRESET_CONFIGS: Record<
  MotionPresetId,
  {
    id: MotionPresetId
    name: string
    description: string
    clickZoomDurationMs: number
    motionEaseStyle: MotionEaseStyle
    zoomSmoothness: number
    cursorSize: number
    cursorSmoothingStrength: number
    cursorScaleOnClick: boolean
    cursorScaleStrength: number
    cursorBounceSpeed: number
  }
> = {
  focused: {
    id: 'focused',
    name: 'Focused',
    description: 'Snappier motion for demos, walkthroughs, and everyday recordings.',
    clickZoomDurationMs: 1350,
    motionEaseStyle: 'cubic',
    zoomSmoothness: 0.75,
    cursorSize: 28,
    cursorSmoothingStrength: 0.35,
    cursorScaleOnClick: false,
    cursorScaleStrength: 0.28,
    cursorBounceSpeed: 1.55,
  },
  cinematic: {
    id: 'cinematic',
    name: 'Cinematic',
    description: 'Gentler motion with straighter cursor paths and fewer brief hover changes.',
    clickZoomDurationMs: 2150,
    motionEaseStyle: 'quintic',
    zoomSmoothness: 1.15,
    cursorSize: 31,
    cursorSmoothingStrength: 0.82,
    cursorScaleOnClick: false,
    cursorScaleStrength: 0.18,
    cursorBounceSpeed: 0.95,
  },
}

export interface ZoomSegment {
  id: string
  inStartMs: number
  holdStartMs: number
  holdEndMs: number
  outEndMs: number
  points: ClickPoint[]
  /** Optional per-block Zoom Strength override (1.2x – 3.0x). */
  strength?: number
  /** True when explicitly created or manually resized/moved by the user. */
  isManual?: boolean
}

export type ZoomPacingMode = 'cinematic' | 'balanced' | 'snappy'

export const ZOOM_PACING_PRESETS: Record<
  ZoomPacingMode,
  {
    label: string
    anticipationMs: number
    zoomInMs: number
    holdMs: number
    zoomOutMs: number
    mergeGapMs: number
    idleGraceMs: number
    smoothness: number
  }
> = {
  cinematic: {
    label: 'Cinematic',
    anticipationMs: 250,
    zoomInMs: 550,
    holdMs: 3000,
    zoomOutMs: 650,
    mergeGapMs: 3800,
    idleGraceMs: 2200,
    smoothness: 1.3,
  },
  balanced: {
    label: 'Balanced',
    anticipationMs: 200,
    zoomInMs: 480,
    holdMs: 2200,
    zoomOutMs: 560,
    mergeGapMs: 3200,
    idleGraceMs: 1700,
    smoothness: 1.0,
  },
  snappy: {
    label: 'Snappy',
    anticipationMs: 150,
    zoomInMs: 380,
    holdMs: 1400,
    zoomOutMs: 450,
    mergeGapMs: 2400,
    idleGraceMs: 1200,
    smoothness: 0.8,
  },
}

export type CalloutKind = 'arrow' | 'ring' | 'badge'

export interface CanvasCallout {
  id: string
  kind: CalloutKind
  /** Normalized [0..1] source video coordinates of anchor / head. */
  normX: number
  normY: number
  /** Normalized [0..1] source tail point (for arrows). */
  tailNormX?: number
  tailNormY?: number
  /** Optional scale multiplier (default 1.0) adjusted via swipe-to-resize handles. */
  scale?: number
  /** Badge / arrow label text. */
  text?: string
  color: string
  startMs: number
  endMs: number
}

export const CALLOUT_COLOR_PRESETS = [
  '#38bdf8', // Sky Cyan
  '#818cf8', // Indigo Glow
  '#f43f5e', // Neon Rose
  '#34d399', // Emerald
  '#fbbf24', // Amber Gold
]

export const WEBCAM_GLOW_COLOR_PRESETS = [
  '#2580FF', // Apple Cobalt
  '#38BDF8', // Sky Cyan
  '#A855F7', // Electric Purple
  '#30D158', // Emerald Green
  '#FF453A', // Crimson Coral
  '#FFD60A', // Warm Gold
]

export interface CameraState {
  scale: number
  focusX: number
  focusY: number
}

export type AspectRatioMode =
  | 'auto'
  | '16:10'
  | '10:16'
  | '16:9'
  | '3:2'
  | '4:3'
  | '5:4'
  | '1:1'
  | '4:5'
  | '3:4'
  | '2:3'
  | '9:16'
  | 'twitter-tweet'
  | 'twitter-cover'
  | 'yt-banner'
  | 'yt-thumb'
  | 'yt-video'
  | 'ig-post'
  | 'ig-portrait'
  | 'ig-story'
  | 'custom'
export type MobileLayoutPreset =
  | 'clean-studio'
  | 'hook-card'
  | 'stack'
  | 'bubble'
  | 'cinematic'
  | 'breaking-news'
export type MobileScreenFraming = 'smart-follow' | 'full-fit'
export type CaptionStyle = 'pop-highlight' | 'apple-clean' | 'neon-kinetic' | 'subtitle-classic'
export type CaptionPosition = 'bottom' | 'center-low'
export type CaptionDirection = 'auto' | 'ltr' | 'rtl'

export function ensureEvenDimension(value: number, min = 240, max = 4096): number {
  const safe = Number.isFinite(value) ? Math.round(value) : min
  const clamped = Math.max(min, Math.min(max, safe))
  return clamped % 2 === 0 ? clamped : Math.max(min, clamped - 1)
}

export function isMobileAspectRatio(
  mode: AspectRatioMode,
  resolvedDims?: { width: number; height: number } | null
): boolean {
  if (resolvedDims && resolvedDims.width > 0 && resolvedDims.height > 0) {
    return resolvedDims.height > resolvedDims.width
  }
  const dims = ASPECT_RATIO_DIMENSIONS[mode]
  return Boolean(dims && dims.height > dims.width)
}
export type WebcamShape = 'circle' | 'rounded-square'
export type WebcamCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
export type WebcamPositionPreset = WebcamCorner | 'left' | 'right' | 'bottom'
export type WebcamAnchor = WebcamPositionPreset | 'custom'
export type SpotlightShape = 'rounded-box' | 'circle-pill'
export type DeviceFrameKind = 'none' | 'macbook-pro' | 'monitor' | 'studio-glass'
export type DeviceFrameFinish = 'space-black' | 'silver'
export type PerspectiveTiltMode = 'flat' | 'left-hero' | 'right-hero' | 'dynamic'

export interface SpotlightRegion {
  id: string
  normX: number
  normY: number
  normW: number
  normH: number
  startMs: number
  endMs: number
  shape: SpotlightShape
  dimOpacity: number // 0.30..0.85 (default 0.65)
  borderRadius: number // 0..48 (default 14)
  borderGlow: boolean
}
export type CursorStyle =
  | 'classic'
  | 'hollow-pointer'
  | 'white-arrow'
  | 'touch-dot'
  | 'macos-pointer'
  | 'modern-chevron'
  | 'pointing-hand'
  | 'minimal-geo'
  | 'neon-ring'
  | 'laser-spotlight'
  | 'minimal-dot'

export type ClickEffectStyle = 'double-ring' | 'solid-pulse' | 'bullseye' | 'starburst'

export type ClickSoundId =
  | 'mac-trackpad'
  | 'crisp-pop'
  | 'mechanical-switch'
  | 'mouse-micro'
  | 'glass-tap'
  | 'soft-thock'
  | 'bubble-blip'

export type CursorClickAnimStyle = 'spring-press' | 'tap-tilt' | 'pop-pulse'

export type LiveAnnotationTool = 'pen' | 'highlighter' | 'circle' | 'arrow' | 'box' | 'step'

export interface LiveAnnotation {
  id: string
  tool: LiveAnnotationTool
  color: string
  strokeWidth: number // base stroke thickness in 1080p px (e.g. 4..16)
  startTime: number // ms relative to recording start
  endTime: number // ms relative to recording start
  mode: 'fade' | 'hold'
  points?: Array<{ normX: number; normY: number }>
  normX: number
  normY: number
  normW: number
  normH: number
  tailNormX?: number
  tailNormY?: number
  stepNumber?: number
}

export const CLICK_EFFECT_COLOR_PRESETS: Array<{ name: string; hex: string }> = [
  { name: 'Neutral Gray', hex: '#71717A' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Royal Blue', hex: '#2580FF' },
  { name: 'Red', hex: '#FF453A' },
  { name: 'Amber', hex: '#FF9F0A' },
  { name: 'Emerald Green', hex: '#30D158' },
  { name: 'Violet Purple', hex: '#A855F7' },
  { name: 'Hot Pink', hex: '#EC4899' },
  { name: 'Teal', hex: '#14B8A6' },
  { name: 'Deep Orange', hex: '#F97316' },
]

export interface HighlightMarker {
  ts: number
}

export const ASPECT_RATIO_DIMENSIONS: Record<
  AspectRatioMode,
  { width: number; height: number; label: string; subtitle: string }
> = {
  auto:           { width: 1920, height: 1080, label: 'Auto',      subtitle: 'Source Ratio' },
  '16:10':        { width: 1920, height: 1200, label: '16:10',     subtitle: 'Widescreen 16:10' },
  '10:16':        { width: 1200, height: 1920, label: '10:16',     subtitle: 'Vertical 10:16' },
  '16:9':         { width: 1920, height: 1080, label: '16:9',      subtitle: 'Landscape 1080p' },
  '3:2':          { width: 1920, height: 1280, label: '3:2',       subtitle: 'Photo 3:2' },
  '4:3':          { width: 1600, height: 1200, label: '4:3',       subtitle: 'Classic 4:3' },
  '5:4':          { width: 1600, height: 1280, label: '5:4',       subtitle: 'Display 5:4' },
  '1:1':          { width: 1080, height: 1080, label: '1:1',       subtitle: 'Square 1080' },
  '4:5':          { width: 1080, height: 1350, label: '4:5',       subtitle: 'IG Portrait' },
  '3:4':          { width: 1080, height: 1440, label: '3:4',       subtitle: 'Social 3:4' },
  '2:3':          { width: 1080, height: 1620, label: '2:3',       subtitle: 'Vertical 2:3' },
  '9:16':         { width: 1080, height: 1920, label: '9:16',      subtitle: 'Shorts / Reels / TikTok' },
  'twitter-tweet':{ width: 1920, height: 1080, label: 'Tweet',     subtitle: '16:9' },
  'twitter-cover':{ width: 1500, height: 500,  label: 'Cover',     subtitle: '3:1' },
  'yt-banner':    { width: 2560, height: 1440, label: 'Banner',    subtitle: '16:9' },
  'yt-thumb':     { width: 1920, height: 1080, label: 'Thumbnail', subtitle: '16:9' },
  'yt-video':     { width: 1920, height: 1080, label: 'Video',     subtitle: '16:9' },
  'ig-post':      { width: 1080, height: 1080, label: 'Post',      subtitle: '1:1' },
  'ig-portrait':  { width: 1080, height: 1350, label: 'Portrait',  subtitle: '4:5' },
  'ig-story':     { width: 1080, height: 1920, label: 'Story',     subtitle: '9:16' },
  custom:         { width: 1600, height: 900,  label: 'Custom',    subtitle: 'Custom Size' },
}

export function resolveCanvasDimensions(
  mode: AspectRatioMode,
  sourceDims?: { w: number; h: number } | null,
  customW?: number,
  customH?: number
): { width: number; height: number; label: string; subtitle: string } {
  if (mode === 'auto') {
    const sw = sourceDims && sourceDims.w > 100 ? ensureEvenDimension(sourceDims.w) : 1920
    const sh = sourceDims && sourceDims.h > 100 ? ensureEvenDimension(sourceDims.h) : 1080
    return { width: sw, height: sh, label: 'Auto', subtitle: `${sw}×${sh}` }
  }
  if (mode === 'custom') {
    const cw = typeof customW === 'number' && customW > 100 ? ensureEvenDimension(customW) : 1600
    const ch = typeof customH === 'number' && customH > 100 ? ensureEvenDimension(customH) : 900
    return { width: cw, height: ch, label: `${cw}×${ch}`, subtitle: 'Custom' }
  }
  return ASPECT_RATIO_DIMENSIONS[mode] ?? ASPECT_RATIO_DIMENSIONS['16:9']
}

export interface BackgroundPreset {
  id: string
  name: string
  kind: 'gradient' | 'solid'
  colors: string[]
  angle?: number
  cssPreview: string
}

export interface SourceCropInsets {
  top: number
  bottom: number
  left: number
  right: number
}

export const DEFAULT_SOURCE_CROP: SourceCropInsets = {
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
}

export function normalizeSourceCrop(raw?: Partial<SourceCropInsets> | null): SourceCropInsets {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 0.45) : 0)
  let top = num(raw?.top)
  let bottom = num(raw?.bottom)
  let left = num(raw?.left)
  let right = num(raw?.right)

  if (1 - top - bottom < 0.15) {
    const scale = 0.85 / Math.max(0.0001, top + bottom)
    top *= scale
    bottom *= scale
  }
  if (1 - left - right < 0.15) {
    const scale = 0.85 / Math.max(0.0001, left + right)
    left *= scale
    right *= scale
  }

  return { top, bottom, left, right }
}

export function hasActiveSourceCrop(crop?: Partial<SourceCropInsets> | null): boolean {
  if (!crop) return false
  const eps = 0.001
  return (
    (crop.top ?? 0) > eps ||
    (crop.bottom ?? 0) > eps ||
    (crop.left ?? 0) > eps ||
    (crop.right ?? 0) > eps
  )
}

export interface AdvancedEnabledState {
  scene: boolean
  cursor: boolean
  camera: boolean
  mobile: boolean
  audio: boolean
}

export const DEFAULT_ADVANCED_ENABLED: AdvancedEnabledState = {
  scene: false,
  cursor: false,
  camera: false,
  mobile: false,
  audio: false,
}

export function normalizeAdvancedEnabled(raw?: Partial<AdvancedEnabledState> | null): AdvancedEnabledState {
  return {
    scene: Boolean(raw?.scene),
    cursor: Boolean(raw?.cursor),
    camera: Boolean(raw?.camera),
    mobile: Boolean(raw?.mobile),
    audio: Boolean(raw?.audio),
  }
}

export interface EditorSettings {
  advancedEnabled?: AdvancedEnabledState
  aspectRatio: AspectRatioMode
  customWidth?: number
  customHeight?: number
  crop?: SourceCropInsets
  autoZoom: boolean
  autoZoomOnClicks: boolean
  autoZoomOnScroll: boolean
  connectZooms: boolean
  motionPreset: MotionPresetId
  motionEaseStyle: MotionEaseStyle
  cursorSmoothingStrength: number // 0.0 to 1.0 (straight-path + hover jitter dampening)
  zoomStrength: number // 1.4 to 2.8
  zoomSmoothness: number // 0.5 to 2.0
  clickZoomDurationMs: number // 1000 to 3500 ms per click animation
  zoomPacing: ZoomPacingMode
  zoomHoldMs: number // legacy optional compatibility field
  showBackground: boolean
  bgType?: 'image' | 'gradient' | 'color'
  backgroundId: string // preset id or 'custom'
  customImageUrl: string | null
  sceneBlur: number // 0 to 40 px scenic background blur
  padding: number // 0 to 140
  borderRadius: number // 0 to 48
  shadowEnabled: boolean
  shadowIntensity: number // 0 to 100
  // Phase 3: Click Ripples & Spotlight
  ripplesEnabled: boolean
  rippleColor: string
  spotlightEnabled: boolean
  // Phase 3: Webcam & Smart Dodge
  webcamEnabled: boolean
  webcamShape: WebcamShape
  webcamSize: number // 120 to 340
  webcamCorner: WebcamCorner
  webcamAnchor?: WebcamAnchor // active side/corner preset or 'custom'
  camX?: number // normalized 0..1 bubble center X relative to canvas
  camY?: number // normalized 0..1 bubble center Y relative to canvas
  camZoom: number // 1.0 to 2.5 webcam feed zoom
  camPanX: number // -100 to 100 % horizontal webcam feed pan
  camPanY: number // -100 to 100 % vertical webcam feed pan
  smartDodge: boolean
  // Phase 4: Keystroke HUD, Sound FX Library, Watermark
  keystrokeHudEnabled: boolean
  clickSoundEnabled: boolean
  clickSoundId: ClickSoundId
  clickSoundVolume: number // 0 to 100
  swooshSoundEnabled: boolean
  watermarkEnabled: boolean
  watermarkText: string
  watermarkCorner: WebcamCorner
  // Upgrade Part 1 & Cursor Studio: Custom Vector Cursor, Window Frame & Dynamic 3D Tilt
  customCursorEnabled: boolean
  cursorStyle: CursorStyle
  cursorSize: number // 16 to 64
  cursorMotionBlur: boolean
  cursorAutoHide: boolean
  cursorLoop: boolean
  cursorAlwaysDefault: boolean
  clickEffectStyle: ClickEffectStyle
  clickEffectSize: number // 20 to 100
  clickEffectOpacity: number // 10 to 100
  clickEffectDuration: number // 200 to 1400 ms
  cursorScaleOnClick: boolean
  cursorClickAnimStyle: CursorClickAnimStyle
  cursorScaleStrength: number // 0.05 to 0.55
  cursorBounceSpeed: number // 0.5 to 2.5
  windowFrameEnabled: boolean
  windowFrameTitle: string
  dynamicTiltEnabled: boolean
  deviceFrame: DeviceFrameKind
  deviceFinish: DeviceFrameFinish
  perspectiveTiltMode: PerspectiveTiltMode
  perspectiveTiltDepth: number // 0..100 (default 55)
  // Studio Pro Audio & Audio-Reactive Webcam Glow
  voiceEnhancerEnabled: boolean
  webcamAudioGlow: boolean
  webcamGlowColor: string
  frameAudioGlow: boolean
  // Mobile / Vertical Studio Mode & Viral Templates + Animated Captions
  mobileLayoutPreset: MobileLayoutPreset
  mobileTopCamHeightPct: number // 18 to 44 (% of canvas height)
  mobileZoneGap: number // 8 to 48 px
  mobileScreenFraming: MobileScreenFraming
  mobileHookEnabled: boolean
  mobileHookText: string
  mobileHookHighlightColor: string
  mobileHandleTag: string
  mobileTemplateAccentColor: string
  mobileStackHeadline: string
  mobileWebcamZoom: number // 1.0 to 2.2
  mobileBubbleCorner: WebcamCorner
  mobileCinematicKicker: string
  mobileCinematicTitle: string
  mobileCinematicBlur: number // 12 to 44 px
  mobileNewsBadgeText: string
  mobileNewsHeadline: string
  mobileNewsTickerText: string
  mobileNewsSourceText: string
  captionsEnabled: boolean
  captionStyle: CaptionStyle
  captionFontSize: number // 28 to 76 px
  captionWordsPerLine: number // 2 to 6
  captionHighlightColor: string
  captionPosition: CaptionPosition
  captionVerticalOffset: number // 20 to 240 px from bottom edge
  captionDirection: CaptionDirection
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  advancedEnabled: { ...DEFAULT_ADVANCED_ENABLED },
  aspectRatio: '16:9',
  crop: { ...DEFAULT_SOURCE_CROP },
  autoZoom: true,
  autoZoomOnClicks: true,
  autoZoomOnScroll: false,
  connectZooms: false,
  motionPreset: 'cinematic',
  motionEaseStyle: 'quintic',
  cursorSmoothingStrength: 0.82,
  zoomStrength: 1.8,
  zoomSmoothness: 1.15,
  clickZoomDurationMs: 1850,
  zoomPacing: 'cinematic',
  zoomHoldMs: 1850,
  showBackground: true,
  bgType: 'gradient',
  backgroundId: 'aurora-indigo',
  customImageUrl: null,
  sceneBlur: 0,
  padding: 64,
  borderRadius: 20,
  shadowEnabled: false,
  shadowIntensity: 0,
  ripplesEnabled: true,
  rippleColor: '#2580FF',
  spotlightEnabled: false,
  webcamEnabled: true,
  webcamShape: 'circle',
  webcamSize: 220,
  webcamCorner: 'bottom-right',
  webcamAnchor: 'bottom-right',
  camX: 0.921,
  camY: 0.86,
  camZoom: 1.0,
  camPanX: 0,
  camPanY: 0,
  smartDodge: false,
  keystrokeHudEnabled: false,
  clickSoundEnabled: false,
  clickSoundId: 'mac-trackpad',
  clickSoundVolume: 75,
  swooshSoundEnabled: false,
  watermarkEnabled: false,
  watermarkText: APP_HANDLE,
  watermarkCorner: 'bottom-left',
  customCursorEnabled: true,
  cursorStyle: 'classic',
  cursorSize: 31,
  cursorMotionBlur: false,
  cursorAutoHide: false,
  cursorLoop: false,
  cursorAlwaysDefault: false,
  clickEffectStyle: 'double-ring',
  clickEffectSize: 48,
  clickEffectOpacity: 85,
  clickEffectDuration: 600,
  cursorScaleOnClick: false,
  cursorClickAnimStyle: 'spring-press',
  cursorScaleStrength: 0.18,
  cursorBounceSpeed: 0.95,
  windowFrameEnabled: false,
  windowFrameTitle: APP_STUDIO_TITLE,
  dynamicTiltEnabled: false,
  deviceFrame: 'none',
  deviceFinish: 'space-black',
  perspectiveTiltMode: 'flat',
  perspectiveTiltDepth: 0,
  voiceEnhancerEnabled: false,
  webcamAudioGlow: false,
  webcamGlowColor: '#2580FF',
  frameAudioGlow: false,
  mobileLayoutPreset: 'clean-studio',
  mobileTopCamHeightPct: 33,
  mobileZoneGap: 18,
  mobileScreenFraming: 'smart-follow',
  mobileHookEnabled: true,
  mobileHookText: 'Watch how fast *this workflow* really is',
  mobileHookHighlightColor: '#EF4444',
  mobileHandleTag: APP_HANDLE,
  mobileTemplateAccentColor: '#FACC15',
  mobileStackHeadline: 'WAIT FOR THE RESULT',
  mobileWebcamZoom: 1.15,
  mobileBubbleCorner: 'bottom-left',
  mobileCinematicKicker: 'CHAPTER 1 · DEMO',
  mobileCinematicTitle: 'Built For Speed & Clarity',
  mobileCinematicBlur: 28,
  mobileNewsBadgeText: 'BREAKING',
  mobileNewsHeadline: 'NEW SCREEN WORKFLOW CHANGES EVERYTHING',
  mobileNewsTickerText: 'LIVE WALKTHROUGH IN PROGRESS  •  WATCH EVERY STEP  •  ZERO EXTRA SETUP REQUIRED  •  ',
  mobileNewsSourceText: 'SOURCE: STUDIO',
  captionsEnabled: true,
  captionStyle: 'pop-highlight',
  captionFontSize: 48,
  captionWordsPerLine: 4,
  captionHighlightColor: '#FACC15',
  captionPosition: 'bottom',
  captionVerticalOffset: 108,
  captionDirection: 'auto',
}

export const DEFAULT_MOBILE_EDITOR_SETTINGS: EditorSettings = {
  ...DEFAULT_EDITOR_SETTINGS,
  aspectRatio: '9:16',
  crop: { ...DEFAULT_SOURCE_CROP },
  backgroundId: 'aurora-indigo',
  sceneBlur: 0,
  padding: 24,
  borderRadius: 20,
  autoZoom: true,
  autoZoomOnClicks: true,
  zoomStrength: 2.0,
  webcamShape: 'circle',
  webcamSize: 196,
  webcamAnchor: 'bottom-right',
  camX: 0.883,
  camY: 0.934,
  camZoom: 1.0,
  camPanX: 0,
  camPanY: 0,
  keystrokeHudEnabled: false,
  mobileLayoutPreset: 'clean-studio',
  mobileTopCamHeightPct: 33,
  mobileZoneGap: 18,
  mobileScreenFraming: 'smart-follow',
  mobileHookEnabled: true,
  mobileHookText: 'Watch how fast *this workflow* really is',
  mobileHookHighlightColor: '#EF4444',
  mobileHandleTag: APP_HANDLE,
  mobileTemplateAccentColor: '#FACC15',
  mobileStackHeadline: 'WAIT FOR THE RESULT',
  mobileWebcamZoom: 1.15,
  mobileBubbleCorner: 'bottom-left',
  mobileCinematicKicker: 'CHAPTER 1 · DEMO',
  mobileCinematicTitle: 'Built For Speed & Clarity',
  mobileCinematicBlur: 28,
  mobileNewsBadgeText: 'BREAKING',
  mobileNewsHeadline: 'NEW SCREEN WORKFLOW CHANGES EVERYTHING',
  mobileNewsTickerText: 'LIVE WALKTHROUGH IN PROGRESS  •  WATCH EVERY STEP  •  ZERO EXTRA SETUP REQUIRED  •  ',
  mobileNewsSourceText: 'SOURCE: STUDIO',
  captionsEnabled: true,
  captionStyle: 'pop-highlight',
  captionFontSize: 48,
  captionWordsPerLine: 4,
  captionHighlightColor: '#FACC15',
  captionPosition: 'bottom',
  captionVerticalOffset: 108,
  captionDirection: 'auto',
}

const BRAND_PRESET_STORAGE_KEY = 'recstudio_brand_preset_v1'
const LEGACY_BRAND_PRESET_STORAGE_KEY = 'recodely_brand_preset_v1'

export function saveBrandPresetToStorage(settings: EditorSettings): boolean {
  try {
    const payload: Partial<EditorSettings> = {
      advancedEnabled: normalizeAdvancedEnabled(settings.advancedEnabled),
      aspectRatio: settings.aspectRatio,
      crop: normalizeSourceCrop(settings.crop),
      autoZoom: settings.autoZoom,
      autoZoomOnClicks: settings.autoZoomOnClicks,
      autoZoomOnScroll: settings.autoZoomOnScroll,
      connectZooms: settings.connectZooms,
      motionPreset: settings.motionPreset,
      motionEaseStyle: settings.motionEaseStyle,
      cursorSmoothingStrength: settings.cursorSmoothingStrength,
      zoomStrength: settings.zoomStrength,
      zoomSmoothness: settings.zoomSmoothness,
      clickZoomDurationMs: settings.clickZoomDurationMs,
      zoomPacing: settings.zoomPacing,
      zoomHoldMs: settings.zoomHoldMs,
      showBackground: settings.showBackground,
      bgType: settings.bgType,
      backgroundId: settings.backgroundId,
      customImageUrl:
        settings.customImageUrl && settings.customImageUrl.length < 2_500_000
          ? settings.customImageUrl
          : null,
      sceneBlur: settings.sceneBlur,
      padding: settings.padding,
      borderRadius: settings.borderRadius,
      shadowEnabled: settings.shadowEnabled,
      shadowIntensity: settings.shadowIntensity,
      ripplesEnabled: settings.ripplesEnabled,
      rippleColor: settings.rippleColor,
      spotlightEnabled: settings.spotlightEnabled,
      webcamEnabled: settings.webcamEnabled,
      webcamShape: settings.webcamShape,
      webcamSize: settings.webcamSize,
      webcamCorner: settings.webcamCorner,
      webcamAnchor: settings.webcamAnchor ?? settings.webcamCorner,
      camX: settings.camX,
      camY: settings.camY,
      camZoom: settings.camZoom,
      camPanX: settings.camPanX,
      camPanY: settings.camPanY,
      smartDodge: settings.smartDodge,
      keystrokeHudEnabled: settings.keystrokeHudEnabled,
      clickSoundEnabled: settings.clickSoundEnabled,
      clickSoundId: settings.clickSoundId,
      clickSoundVolume: settings.clickSoundVolume,
      swooshSoundEnabled: settings.swooshSoundEnabled,
      watermarkEnabled: settings.watermarkEnabled,
      watermarkText: settings.watermarkText,
      watermarkCorner: settings.watermarkCorner,
      customCursorEnabled: settings.customCursorEnabled,
      cursorStyle: settings.cursorStyle,
      cursorSize: settings.cursorSize,
      cursorMotionBlur: settings.cursorMotionBlur,
      cursorAutoHide: settings.cursorAutoHide,
      cursorLoop: settings.cursorLoop,
      cursorAlwaysDefault: settings.cursorAlwaysDefault,
      clickEffectStyle: settings.clickEffectStyle,
      clickEffectSize: settings.clickEffectSize,
      clickEffectOpacity: settings.clickEffectOpacity,
      clickEffectDuration: settings.clickEffectDuration,
      cursorScaleOnClick: settings.cursorScaleOnClick,
      cursorClickAnimStyle: settings.cursorClickAnimStyle,
      cursorScaleStrength: settings.cursorScaleStrength,
      cursorBounceSpeed: settings.cursorBounceSpeed,
      windowFrameEnabled: settings.windowFrameEnabled,
      windowFrameTitle: settings.windowFrameTitle,
      dynamicTiltEnabled: settings.dynamicTiltEnabled,
      deviceFrame: settings.deviceFrame,
      deviceFinish: settings.deviceFinish,
      perspectiveTiltMode: settings.perspectiveTiltMode,
      perspectiveTiltDepth: settings.perspectiveTiltDepth,
      voiceEnhancerEnabled: settings.voiceEnhancerEnabled,
      webcamAudioGlow: settings.webcamAudioGlow,
      webcamGlowColor: settings.webcamGlowColor,
      frameAudioGlow: settings.frameAudioGlow,
      captionDirection: settings.captionDirection ?? 'auto',
    }
    localStorage.setItem(BRAND_PRESET_STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

export function loadBrandPresetFromStorage(): Partial<EditorSettings> | null {
  try {
    let raw = localStorage.getItem(BRAND_PRESET_STORAGE_KEY)
    if (!raw) {
      raw = localStorage.getItem(LEGACY_BRAND_PRESET_STORAGE_KEY)
      if (raw) {
        try {
          localStorage.setItem(BRAND_PRESET_STORAGE_KEY, raw)
        } catch {
          // ignore migration write failure
        }
      }
    }
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const p = parsed as Record<string, unknown>
    return {
      ...DEFAULT_EDITOR_SETTINGS,
      ...(p.advancedEnabled && typeof p.advancedEnabled === 'object'
        ? { advancedEnabled: normalizeAdvancedEnabled(p.advancedEnabled as Partial<AdvancedEnabledState>) }
        : {}),
      ...(typeof p.aspectRatio === 'string' && p.aspectRatio in ASPECT_RATIO_DIMENSIONS
        ? { aspectRatio: p.aspectRatio as AspectRatioMode }
        : {}),
      ...(typeof p.customWidth === 'number' && Number.isFinite(p.customWidth)
        ? { customWidth: ensureEvenDimension(p.customWidth) }
        : {}),
      ...(typeof p.customHeight === 'number' && Number.isFinite(p.customHeight)
        ? { customHeight: ensureEvenDimension(p.customHeight) }
        : {}),
      ...(p.crop && typeof p.crop === 'object'
        ? { crop: normalizeSourceCrop(p.crop as Partial<SourceCropInsets>) }
        : {}),
      ...(typeof p.autoZoom === 'boolean' ? { autoZoom: p.autoZoom } : {}),
      ...(typeof p.autoZoomOnClicks === 'boolean' ? { autoZoomOnClicks: p.autoZoomOnClicks } : {}),
      ...(typeof p.autoZoomOnScroll === 'boolean' ? { autoZoomOnScroll: p.autoZoomOnScroll } : {}),
      ...(typeof p.connectZooms === 'boolean' ? { connectZooms: p.connectZooms } : {}),
      ...(p.motionPreset === 'focused' || p.motionPreset === 'cinematic'
        ? { motionPreset: p.motionPreset as MotionPresetId }
        : {}),
      ...(p.motionEaseStyle === 'cubic' || p.motionEaseStyle === 'quintic'
        ? { motionEaseStyle: p.motionEaseStyle as MotionEaseStyle }
        : {}),
      ...(typeof p.cursorSmoothingStrength === 'number' && Number.isFinite(p.cursorSmoothingStrength)
        ? { cursorSmoothingStrength: Math.max(0, Math.min(1, p.cursorSmoothingStrength)) }
        : {}),
      ...(typeof p.zoomStrength === 'number' && Number.isFinite(p.zoomStrength)
        ? { zoomStrength: Math.max(1.4, Math.min(2.8, p.zoomStrength)) }
        : {}),
      ...(typeof p.zoomSmoothness === 'number' && Number.isFinite(p.zoomSmoothness)
        ? { zoomSmoothness: Math.max(0.5, Math.min(2.0, p.zoomSmoothness)) }
        : {}),
      ...(typeof p.clickZoomDurationMs === 'number' && Number.isFinite(p.clickZoomDurationMs)
        ? { clickZoomDurationMs: Math.max(1000, Math.min(3500, p.clickZoomDurationMs)) }
        : {}),
      ...(p.zoomPacing === 'cinematic' || p.zoomPacing === 'balanced' || p.zoomPacing === 'snappy'
        ? { zoomPacing: p.zoomPacing as ZoomPacingMode }
        : {}),
      ...(typeof p.zoomHoldMs === 'number' && Number.isFinite(p.zoomHoldMs)
        ? { zoomHoldMs: Math.max(600, Math.min(6000, p.zoomHoldMs)) }
        : {}),
      ...(typeof p.showBackground === 'boolean' ? { showBackground: p.showBackground } : {}),
      ...(p.bgType === 'image' || p.bgType === 'gradient' || p.bgType === 'color'
        ? { bgType: p.bgType as 'image' | 'gradient' | 'color' }
        : {}),
      ...(typeof p.backgroundId === 'string' ? { backgroundId: p.backgroundId } : {}),
      ...(typeof p.customImageUrl === 'string' || p.customImageUrl === null
        ? { customImageUrl: p.customImageUrl as string | null }
        : {}),
      ...(typeof p.sceneBlur === 'number' && Number.isFinite(p.sceneBlur)
        ? { sceneBlur: Math.max(0, Math.min(40, p.sceneBlur)) }
        : {}),
      ...(typeof p.padding === 'number' && Number.isFinite(p.padding)
        ? { padding: Math.max(0, Math.min(140, p.padding)) }
        : {}),
      ...(typeof p.borderRadius === 'number' && Number.isFinite(p.borderRadius)
        ? { borderRadius: Math.max(0, Math.min(48, p.borderRadius)) }
        : {}),
      ...(typeof p.shadowEnabled === 'boolean' ? { shadowEnabled: p.shadowEnabled } : {}),
      ...(typeof p.shadowIntensity === 'number' && Number.isFinite(p.shadowIntensity)
        ? { shadowIntensity: Math.max(0, Math.min(100, p.shadowIntensity)) }
        : {}),
      ...(typeof p.ripplesEnabled === 'boolean' ? { ripplesEnabled: p.ripplesEnabled } : {}),
      ...(typeof p.rippleColor === 'string' ? { rippleColor: p.rippleColor } : {}),
      ...(typeof p.spotlightEnabled === 'boolean' ? { spotlightEnabled: p.spotlightEnabled } : {}),
      ...(typeof p.webcamEnabled === 'boolean' ? { webcamEnabled: p.webcamEnabled } : {}),
      ...(p.webcamShape === 'circle' || p.webcamShape === 'rounded-square'
        ? { webcamShape: p.webcamShape }
        : {}),
      ...(typeof p.webcamSize === 'number' && Number.isFinite(p.webcamSize)
        ? { webcamSize: Math.max(120, Math.min(340, p.webcamSize)) }
        : {}),
      ...(typeof p.webcamCorner === 'string' ? { webcamCorner: p.webcamCorner as WebcamCorner } : {}),
      ...(typeof p.webcamAnchor === 'string' &&
      ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'left', 'right', 'bottom', 'custom'].includes(
        p.webcamAnchor
      )
        ? { webcamAnchor: p.webcamAnchor as WebcamAnchor }
        : typeof p.webcamCorner === 'string'
        ? { webcamAnchor: p.webcamCorner as WebcamCorner }
        : {}),
      ...(typeof p.camX === 'number' && Number.isFinite(p.camX)
        ? { camX: clamp(p.camX, 0, 1) }
        : {}),
      ...(typeof p.camY === 'number' && Number.isFinite(p.camY)
        ? { camY: clamp(p.camY, 0, 1) }
        : {}),
      ...(typeof p.camZoom === 'number' && Number.isFinite(p.camZoom)
        ? { camZoom: clamp(p.camZoom, 1, 2.5) }
        : {}),
      ...(typeof p.camPanX === 'number' && Number.isFinite(p.camPanX)
        ? { camPanX: clamp(p.camPanX, -100, 100) }
        : {}),
      ...(typeof p.camPanY === 'number' && Number.isFinite(p.camPanY)
        ? { camPanY: clamp(p.camPanY, -100, 100) }
        : {}),
      ...(typeof p.smartDodge === 'boolean' ? { smartDodge: p.smartDodge } : {}),
      ...(typeof p.keystrokeHudEnabled === 'boolean'
        ? { keystrokeHudEnabled: p.keystrokeHudEnabled }
        : {}),
      ...(typeof p.clickSoundEnabled === 'boolean'
        ? { clickSoundEnabled: p.clickSoundEnabled }
        : {}),
      ...(typeof p.clickSoundId === 'string' &&
      [
        'mac-trackpad',
        'crisp-pop',
        'mechanical-switch',
        'mouse-micro',
        'glass-tap',
        'soft-thock',
        'bubble-blip',
      ].includes(p.clickSoundId)
        ? { clickSoundId: p.clickSoundId as ClickSoundId }
        : {}),
      ...(typeof p.clickSoundVolume === 'number' && Number.isFinite(p.clickSoundVolume)
        ? { clickSoundVolume: Math.max(0, Math.min(100, p.clickSoundVolume)) }
        : {}),
      ...(typeof p.swooshSoundEnabled === 'boolean'
        ? { swooshSoundEnabled: p.swooshSoundEnabled }
        : {}),
      ...(typeof p.watermarkEnabled === 'boolean' ? { watermarkEnabled: p.watermarkEnabled } : {}),
      ...(typeof p.watermarkText === 'string' ? { watermarkText: p.watermarkText } : {}),
      ...(typeof p.watermarkCorner === 'string'
        ? { watermarkCorner: p.watermarkCorner as WebcamCorner }
        : {}),
      ...(typeof p.customCursorEnabled === 'boolean'
        ? { customCursorEnabled: p.customCursorEnabled }
        : {}),
      ...(typeof p.cursorStyle === 'string' &&
      [
        'classic',
        'hollow-pointer',
        'white-arrow',
        'touch-dot',
        'macos-pointer',
        'modern-chevron',
        'pointing-hand',
        'minimal-geo',
        'neon-ring',
        'laser-spotlight',
        'minimal-dot',
      ].includes(p.cursorStyle)
        ? { cursorStyle: p.cursorStyle as CursorStyle }
        : {}),
      ...(typeof p.cursorSize === 'number' && Number.isFinite(p.cursorSize)
        ? { cursorSize: Math.max(16, Math.min(64, p.cursorSize)) }
        : {}),
      ...(typeof p.cursorMotionBlur === 'boolean'
        ? { cursorMotionBlur: p.cursorMotionBlur }
        : {}),
      ...(typeof p.cursorAutoHide === 'boolean'
        ? { cursorAutoHide: p.cursorAutoHide }
        : {}),
      ...(typeof p.cursorLoop === 'boolean' ? { cursorLoop: p.cursorLoop } : {}),
      ...(typeof p.cursorAlwaysDefault === 'boolean'
        ? { cursorAlwaysDefault: p.cursorAlwaysDefault }
        : {}),
      ...(typeof p.clickEffectStyle === 'string' &&
      ['double-ring', 'solid-pulse', 'bullseye', 'starburst'].includes(p.clickEffectStyle)
        ? { clickEffectStyle: p.clickEffectStyle as ClickEffectStyle }
        : {}),
      ...(typeof p.clickEffectSize === 'number' && Number.isFinite(p.clickEffectSize)
        ? { clickEffectSize: Math.max(20, Math.min(100, p.clickEffectSize)) }
        : {}),
      ...(typeof p.clickEffectOpacity === 'number' && Number.isFinite(p.clickEffectOpacity)
        ? { clickEffectOpacity: Math.max(10, Math.min(100, p.clickEffectOpacity)) }
        : {}),
      ...(typeof p.clickEffectDuration === 'number' && Number.isFinite(p.clickEffectDuration)
        ? { clickEffectDuration: Math.max(200, Math.min(1400, p.clickEffectDuration)) }
        : {}),
      ...(typeof p.cursorScaleOnClick === 'boolean'
        ? { cursorScaleOnClick: p.cursorScaleOnClick }
        : {}),
      ...(typeof p.cursorClickAnimStyle === 'string' &&
      ['spring-press', 'tap-tilt', 'pop-pulse'].includes(p.cursorClickAnimStyle)
        ? { cursorClickAnimStyle: p.cursorClickAnimStyle as CursorClickAnimStyle }
        : {}),
      ...(typeof p.cursorScaleStrength === 'number' && Number.isFinite(p.cursorScaleStrength)
        ? { cursorScaleStrength: Math.max(0.05, Math.min(0.55, p.cursorScaleStrength)) }
        : {}),
      ...(typeof p.cursorBounceSpeed === 'number' && Number.isFinite(p.cursorBounceSpeed)
        ? { cursorBounceSpeed: Math.max(0.5, Math.min(2.5, p.cursorBounceSpeed)) }
        : {}),
      ...(typeof p.windowFrameEnabled === 'boolean'
        ? { windowFrameEnabled: p.windowFrameEnabled }
        : {}),
      ...(typeof p.windowFrameTitle === 'string'
        ? { windowFrameTitle: p.windowFrameTitle }
        : {}),
      ...(typeof p.dynamicTiltEnabled === 'boolean'
        ? { dynamicTiltEnabled: p.dynamicTiltEnabled }
        : {}),
      ...(p.deviceFrame === 'iphone-pro' || p.deviceFrame === 'iphone'
        ? { deviceFrame: 'monitor' as DeviceFrameKind }
        : p.deviceFrame === 'none' ||
          p.deviceFrame === 'macbook-pro' ||
          p.deviceFrame === 'monitor' ||
          p.deviceFrame === 'studio-glass'
        ? { deviceFrame: p.deviceFrame as DeviceFrameKind }
        : {}),
      ...(p.deviceFinish === 'space-black' || p.deviceFinish === 'silver'
        ? { deviceFinish: p.deviceFinish as DeviceFrameFinish }
        : {}),
      ...(p.perspectiveTiltMode === 'flat' ||
      p.perspectiveTiltMode === 'left-hero' ||
      p.perspectiveTiltMode === 'right-hero' ||
      p.perspectiveTiltMode === 'dynamic'
        ? { perspectiveTiltMode: p.perspectiveTiltMode as PerspectiveTiltMode }
        : {}),
      ...(typeof p.perspectiveTiltDepth === 'number' && Number.isFinite(p.perspectiveTiltDepth)
        ? { perspectiveTiltDepth: Math.max(0, Math.min(100, p.perspectiveTiltDepth)) }
        : {}),
      ...(typeof p.voiceEnhancerEnabled === 'boolean'
        ? { voiceEnhancerEnabled: p.voiceEnhancerEnabled }
        : {}),
      ...(typeof p.webcamAudioGlow === 'boolean'
        ? { webcamAudioGlow: p.webcamAudioGlow }
        : {}),
      ...(typeof p.webcamGlowColor === 'string' ? { webcamGlowColor: p.webcamGlowColor } : {}),
      ...(typeof p.frameAudioGlow === 'boolean'
        ? { frameAudioGlow: p.frameAudioGlow }
        : {}),
    }
  } catch {
    return null
  }
}

export function hasSavedBrandPreset(): boolean {
  try {
    return (
      localStorage.getItem(BRAND_PRESET_STORAGE_KEY) !== null ||
      localStorage.getItem(LEGACY_BRAND_PRESET_STORAGE_KEY) !== null
    )
  } catch {
    return false
  }
}

/**
 * Applies a Motion preset ("Focused" or "Cinematic") onto EditorSettings cleanly.
 */
export function applyMotionPresetToSettings(
  settings: EditorSettings,
  presetId: MotionPresetId
): EditorSettings {
  const cfg = MOTION_PRESET_CONFIGS[presetId] ?? MOTION_PRESET_CONFIGS.cinematic
  return {
    ...settings,
    motionPreset: cfg.id,
    motionEaseStyle: cfg.motionEaseStyle,
    clickZoomDurationMs: cfg.clickZoomDurationMs,
    zoomSmoothness: cfg.zoomSmoothness,
    cursorSize: cfg.cursorSize,
    cursorSmoothingStrength: cfg.cursorSmoothingStrength,
    cursorScaleStrength: cfg.cursorScaleStrength,
    cursorBounceSpeed: cfg.cursorBounceSpeed,
  }
}

export interface EffectiveProjectResult {
  settings: EditorSettings
  musicConfig: BackgroundMusicConfig | null
  showMobileSafeZone: boolean
  silenceRemoved: boolean
}

/**
 * Master bypass resolver ensuring per-tab `Advanced` toggles genuinely disable/bypass
 * all advanced effects across Live Preview, Web Audio playback, and MP4 Export while
 * preserving the user's saved advanced values underneath.
 */
export function getEffectiveProjectSettings(
  settings: EditorSettings,
  musicConfig: BackgroundMusicConfig | null = null,
  showMobileSafeZone = false,
  silenceRemoved = false
): EffectiveProjectResult {
  const adv = normalizeAdvancedEnabled(settings.advancedEnabled)
  const next: EditorSettings = { ...settings, advancedEnabled: adv }

  if (!adv.scene) {
    next.sceneBlur = 0
    next.shadowEnabled = false
    next.shadowIntensity = 0
    next.perspectiveTiltMode = 'flat'
    next.perspectiveTiltDepth = 0
    next.dynamicTiltEnabled = false
    next.deviceFinish = 'space-black'
    next.windowFrameEnabled = false
    next.keystrokeHudEnabled = false
    next.watermarkEnabled = false
  }

  if (!adv.cursor) {
    next.cursorLoop = false
    next.cursorAlwaysDefault = false
    next.cursorScaleOnClick = false
    next.clickSoundEnabled = false
    next.swooshSoundEnabled = false
    next.cursorMotionBlur = false
    next.cursorAutoHide = false
    next.clickZoomDurationMs = DEFAULT_EDITOR_SETTINGS.clickZoomDurationMs
    next.cursorSmoothingStrength = DEFAULT_EDITOR_SETTINGS.cursorSmoothingStrength
    next.clickEffectSize = DEFAULT_EDITOR_SETTINGS.clickEffectSize
    next.clickEffectOpacity = DEFAULT_EDITOR_SETTINGS.clickEffectOpacity
    next.clickEffectDuration = DEFAULT_EDITOR_SETTINGS.clickEffectDuration
    next.spotlightEnabled = false
  }

  if (!adv.camera) {
    next.smartDodge = false
    next.webcamAudioGlow = false
    next.frameAudioGlow = false
  }

  if (!adv.mobile) {
    next.mobileScreenFraming = DEFAULT_MOBILE_EDITOR_SETTINGS.mobileScreenFraming
    next.mobileTopCamHeightPct = DEFAULT_MOBILE_EDITOR_SETTINGS.mobileTopCamHeightPct
    next.mobileZoneGap = DEFAULT_MOBILE_EDITOR_SETTINGS.mobileZoneGap
    if (isMobileAspectRatio(next.aspectRatio)) {
      next.padding = DEFAULT_MOBILE_EDITOR_SETTINGS.padding
    }
    next.captionFontSize = DEFAULT_EDITOR_SETTINGS.captionFontSize
    next.captionWordsPerLine = DEFAULT_EDITOR_SETTINGS.captionWordsPerLine
    next.captionHighlightColor = DEFAULT_EDITOR_SETTINGS.captionHighlightColor
    next.captionPosition = DEFAULT_EDITOR_SETTINGS.captionPosition
    next.captionVerticalOffset = DEFAULT_EDITOR_SETTINGS.captionVerticalOffset
  }

  const effectiveMusic =
    !adv.audio && musicConfig
      ? {
          ...musicConfig,
          autoDuck: false,
          fadeInSec: 0,
          fadeOutSec: 0,
          loop: true,
        }
      : musicConfig

  return {
    settings: next,
    musicConfig: effectiveMusic,
    showMobileSafeZone: adv.mobile ? showMobileSafeZone : false,
    silenceRemoved: adv.audio ? silenceRemoved : false,
  }
}

export const RIPPLE_COLOR_PRESETS = [
  '#818cf8', // Indigo
  '#38bdf8', // Sky
  '#34d399', // Emerald
  '#fbbf24', // Amber
  '#fb7185', // Rose
  '#ffffff', // White
]

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'aurora-indigo',
    name: 'Aurora Indigo',
    kind: 'gradient',
    colors: ['#1e1b4b', '#4f46e5', '#7c3aed', '#ec4899'],
    angle: 135,
    cssPreview: 'linear-gradient(135deg, #1e1b4b 0%, #4f46e5 40%, #7c3aed 70%, #ec4899 100%)',
  },
  {
    id: 'sunset-amber',
    name: 'Sunset Glow',
    kind: 'gradient',
    colors: ['#450a0a', '#ea580c', '#f59e0b', '#fde047'],
    angle: 135,
    cssPreview: 'linear-gradient(135deg, #450a0a 0%, #ea580c 42%, #f59e0b 75%, #fde047 100%)',
  },
  {
    id: 'oceanic-teal',
    name: 'Oceanic',
    kind: 'gradient',
    colors: ['#042f2e', '#0d9488', '#0284c7', '#38bdf8'],
    angle: 145,
    cssPreview: 'linear-gradient(145deg, #042f2e 0%, #0d9488 38%, #0284c7 72%, #38bdf8 100%)',
  },
  {
    id: 'midnight-violet',
    name: 'Midnight Mesh',
    kind: 'gradient',
    colors: ['#09090b', '#312e81', '#581c87', '#1e1b4b'],
    angle: 125,
    cssPreview: 'linear-gradient(125deg, #09090b 0%, #312e81 40%, #581c87 72%, #1e1b4b 100%)',
  },
  {
    id: 'emerald-forest',
    name: 'Emerald Mist',
    kind: 'gradient',
    colors: ['#052e16', '#059669', '#10b981', '#34d399'],
    angle: 135,
    cssPreview: 'linear-gradient(135deg, #052e16 0%, #059669 45%, #10b981 75%, #34d399 100%)',
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    kind: 'gradient',
    colors: ['#1f122b', '#9d174d', '#e11d48', '#fb7185'],
    angle: 140,
    cssPreview: 'linear-gradient(140deg, #1f122b 0%, #9d174d 40%, #e11d48 75%, #fb7185 100%)',
  },
  {
    id: 'solid-obsidian',
    name: 'Obsidian',
    kind: 'solid',
    colors: ['#111118'],
    cssPreview: '#111118',
  },
  {
    id: 'solid-chalk',
    name: 'Warm Slate',
    kind: 'solid',
    colors: ['#e2e8f0'],
    cssPreview: '#e2e8f0',
  },
]

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val))

/**
 * Evaluates a CSS-style cubic-bezier(p1x, p1y, p2x, p2y) curve at progress t in [0, 1].
 */
export function cubicBezier(t: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  const xTarget = clamp(t, 0, 1)
  if (xTarget === 0 || xTarget === 1) return xTarget

  const sampleX = (u: number) =>
    3 * (1 - u) * (1 - u) * u * p1x + 3 * (1 - u) * u * u * p2x + u * u * u
  const sampleY = (u: number) =>
    3 * (1 - u) * (1 - u) * u * p1y + 3 * (1 - u) * u * u * p2y + u * u * u

  let lo = 0
  let hi = 1
  let u = xTarget
  for (let i = 0; i < 12; i++) {
    const x = sampleX(u)
    if (Math.abs(x - xTarget) < 1e-5) break
    if (x < xTarget) lo = u
    else hi = u
    u = (lo + hi) * 0.5
  }
  return sampleY(u)
}

/**
 * True C2-continuous Perlin Smootherstep / Quintic S-curve (6t^5 - 15t^4 + 10t^3):
 * zero acceleration snap at start, zero harsh bounce at peak, feather-soft landing.
 */
export function easeInOutQuint(t: number): number {
  const x = clamp(t, 0, 1)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

const easeCubic = (t: number) => cubicBezier(t, 0.25, 0.9, 0.25, 1.0)
const easePan = easeInOutQuint

export function evaluateEaseByStyle(t: number, style: MotionEaseStyle = 'quintic'): number {
  return style === 'cubic' ? easeCubic(t) : easeInOutQuint(t)
}

/**
 * Extracts normalized [0..1] click points from raw telemetry.
 */
export function extractClickPoints(
  telemetry: SessionTelemetry | null | undefined,
  fallbackWidth = 1920,
  fallbackHeight = 1080
): ClickPoint[] {
  const events = Array.isArray(telemetry?.events) ? telemetry.events : []
  if (events.length === 0) return []

  const refW =
    telemetry?.screenWidth && Number.isFinite(telemetry.screenWidth) && telemetry.screenWidth > 0
      ? telemetry.screenWidth
      : fallbackWidth
  const refH =
    telemetry?.screenHeight && Number.isFinite(telemetry.screenHeight) && telemetry.screenHeight > 0
      ? telemetry.screenHeight
      : fallbackHeight

  const clicks = events
    .filter(
      (ev) =>
        ev?.type === 'click' &&
        typeof ev.x === 'number' &&
        Number.isFinite(ev.x) &&
        typeof ev.y === 'number' &&
        Number.isFinite(ev.y) &&
        typeof ev.ts === 'number' &&
        Number.isFinite(ev.ts)
    )
    .sort((a, b) => a.ts - b.ts)

  const deduped: ClickPoint[] = []
  for (const c of clicks) {
    const prev = deduped[deduped.length - 1]
    if (prev && c.ts - prev.ts < 180) continue
    const nx =
      typeof (c as TelemetryEvent & { normX?: number }).normX === 'number' &&
      Number.isFinite((c as TelemetryEvent & { normX?: number }).normX)
        ? clamp((c as TelemetryEvent & { normX?: number }).normX!, 0, 1)
        : clamp((c.x ?? 0) / refW, 0, 1)
    const ny =
      typeof (c as TelemetryEvent & { normY?: number }).normY === 'number' &&
      Number.isFinite((c as TelemetryEvent & { normY?: number }).normY)
        ? clamp((c as TelemetryEvent & { normY?: number }).normY!, 0, 1)
        : clamp((c.y ?? 0) / refH, 0, 1)
    deduped.push({
      ts: Math.max(0, c.ts),
      normX: nx,
      normY: ny,
    })
  }
  return deduped
}

/**
 * Extracts shortcut/special keystroke events from telemetry.
 */
export function extractKeystrokeEvents(telemetry: SessionTelemetry | null | undefined): KeystrokeEvent[] {
  const events = Array.isArray(telemetry?.events) ? telemetry.events : []
  if (events.length === 0) return []
  return events
    .filter(
      (ev) =>
        ev?.type === 'key' &&
        typeof ev.keys === 'string' &&
        ev.keys.trim().length > 0 &&
        typeof ev.ts === 'number' &&
        Number.isFinite(ev.ts)
    )
    .sort((a, b) => a.ts - b.ts)
    .map((ev) => ({
      ts: Math.max(0, ev.ts),
      keys: ev.keys!.trim(),
    }))
}

/**
 * Extracts scroll / wheel and page navigation events from telemetry.
 */
export function extractScrollNavEvents(
  telemetry: SessionTelemetry | null | undefined,
  fallbackWidth = 1920,
  fallbackHeight = 1080
): ScrollNavEvent[] {
  const events = Array.isArray(telemetry?.events) ? telemetry.events : []
  if (events.length === 0) return []

  const refW =
    telemetry?.screenWidth && Number.isFinite(telemetry.screenWidth) && telemetry.screenWidth > 0
      ? telemetry.screenWidth
      : fallbackWidth
  const refH =
    telemetry?.screenHeight && Number.isFinite(telemetry.screenHeight) && telemetry.screenHeight > 0
      ? telemetry.screenHeight
      : fallbackHeight

  const raw = events
    .filter(
      (ev) =>
        (ev?.type === 'scroll' || ev?.type === 'nav') &&
        typeof ev.ts === 'number' &&
        Number.isFinite(ev.ts)
    )
    .sort((a, b) => a.ts - b.ts)

  // Group rapid scroll wheel ticks within 450ms so heavy scrolling forms clean bursts
  const out: ScrollNavEvent[] = []
  for (const ev of raw) {
    const ext = ev as TelemetryEvent & {
      normX?: number
      normY?: number
      delta?: number
      action?: string
    }
    const nx =
      typeof ext.normX === 'number' && Number.isFinite(ext.normX)
        ? clamp(ext.normX, 0, 1)
        : clamp((typeof ext.x === 'number' ? ext.x : refW * 0.5) / refW, 0, 1)
    const ny =
      typeof ext.normY === 'number' && Number.isFinite(ext.normY)
        ? clamp(ext.normY, 0, 1)
        : clamp((typeof ext.y === 'number' ? ext.y : refH * 0.5) / refH, 0, 1)
    const prev = out[out.length - 1]
    if (ev.type === 'scroll' && prev && prev.kind === 'scroll' && ev.ts - prev.ts < 420) {
      prev.delta = (prev.delta ?? 0) + (ext.delta ?? 120)
      prev.normX = nx
      prev.normY = ny
      continue
    }
    out.push({
      ts: Math.max(0, ev.ts),
      kind: ev.type === 'nav' ? 'nav' : 'scroll',
      normX: nx,
      normY: ny,
      delta: ext.delta,
      action: ext.action,
    })
  }
  return out
}

/**
 * Extracts dropped highlight markers (M) from telemetry.
 */
export function extractHighlightMarkers(
  telemetry: SessionTelemetry | null | undefined
): HighlightMarker[] {
  const events = Array.isArray(telemetry?.events) ? telemetry.events : []
  if (events.length === 0) return []
  return events
    .filter((ev) => ev?.type === 'marker' && typeof ev.ts === 'number' && Number.isFinite(ev.ts))
    .sort((a, b) => a.ts - b.ts)
    .map((ev) => ({ ts: Math.max(0, ev.ts) }))
}

/**
 * Computes cursor position, normalized velocity, and idle duration for motion blur + auto-hide + loop cursor.
 */
export function evaluateCursorWithActivity(
  timeMs: number,
  samples: CursorSample[],
  clicks: ClickPoint[],
  options?: { loopCursor?: boolean; durationMs?: number }
): {
  normX: number
  normY: number
  vxPerSec: number
  vyPerSec: number
  idleMs: number
  hasData: boolean
} {
  if (samples.length === 0) {
    return { normX: 0.5, normY: 0.5, vxPerSec: 0, vyPerSec: 0, idleMs: 99999, hasData: false }
  }

  const cur = evaluateCursorAtTime(timeMs, samples, options)
  const dtLookbackMs = 40
  const prev = evaluateCursorAtTime(Math.max(0, timeMs - dtLookbackMs), samples, options)
  const vxPerSec = (cur.normX - prev.normX) / (dtLookbackMs / 1000)
  const vyPerSec = (cur.normY - prev.normY) / (dtLookbackMs / 1000)

  // Find latest movement (> 0.0022 normalized delta) or click before timeMs
  let lastActiveTs = samples[0].ts
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]
    if (s.ts > timeMs) continue
    if (Math.hypot(s.normX - cur.normX, s.normY - cur.normY) > 0.0022) {
      lastActiveTs = s.ts
      break
    }
    lastActiveTs = s.ts
  }

  for (const c of clicks) {
    if (c.ts <= timeMs && c.ts > lastActiveTs) {
      lastActiveTs = c.ts
    }
  }

  // Keep cursor visible during loop-return glide
  const dur = options?.durationMs ?? 0
  const inLoopGlide = Boolean(options?.loopCursor && dur > 1200 && timeMs >= dur - 600)

  return {
    normX: cur.normX,
    normY: cur.normY,
    vxPerSec,
    vyPerSec,
    idleMs: inLoopGlide ? 0 : Math.max(0, timeMs - lastActiveTs),
    hasData: true,
  }
}

/**
 * Extracts normalized [0..1] cursor move/click samples sorted by timestamp,
 * applying adaptive path smoothing & hover micro-jitter suppression driven by smoothingStrength [0..1].
 */
export function extractCursorSamples(
  telemetry: SessionTelemetry | null | undefined,
  fallbackWidth = 1920,
  fallbackHeight = 1080,
  smoothingStrength = 0.78
): CursorSample[] {
  const events = Array.isArray(telemetry?.events) ? telemetry.events : []
  if (events.length === 0) return []

  const refW =
    telemetry?.screenWidth && Number.isFinite(telemetry.screenWidth) && telemetry.screenWidth > 0
      ? telemetry.screenWidth
      : fallbackWidth
  const refH =
    telemetry?.screenHeight && Number.isFinite(telemetry.screenHeight) && telemetry.screenHeight > 0
      ? telemetry.screenHeight
      : fallbackHeight

  const raw: Array<CursorSample & { isClick: boolean }> = events
    .filter(
      (ev) =>
        (ev?.type === 'move' || ev?.type === 'click') &&
        typeof ev.x === 'number' &&
        Number.isFinite(ev.x) &&
        typeof ev.y === 'number' &&
        Number.isFinite(ev.y) &&
        typeof ev.ts === 'number' &&
        Number.isFinite(ev.ts)
    )
    .sort((a, b) => a.ts - b.ts)
    .map((ev) => {
      const ext = ev as TelemetryEvent & { normX?: number; normY?: number }
      const nx =
        typeof ext.normX === 'number' && Number.isFinite(ext.normX)
          ? clamp(ext.normX, 0, 1)
          : clamp((ev.x ?? 0) / refW, 0, 1)
      const ny =
        typeof ext.normY === 'number' && Number.isFinite(ext.normY)
          ? clamp(ext.normY, 0, 1)
          : clamp((ev.y ?? 0) / refH, 0, 1)
      return {
        ts: Math.max(0, ev.ts),
        normX: nx,
        normY: ny,
        isClick: ev.type === 'click',
      }
    })

  if (raw.length < 3) {
    return raw.map(({ ts, normX, normY }) => ({ ts, normX, normY }))
  }

  const strength = clamp(smoothingStrength, 0, 1)
  const clickTimestamps = raw.filter((r) => r.isClick).map((r) => r.ts)

  // Suppress tiny brief hover twitches in higher smoothing presets ("Cinematic") without delaying clicks
  const filtered = raw.map((r) => ({ ...r }))
  if (strength >= 0.55) {
    const hoverThresh = 0.002 + strength * 0.0045
    let anchor = filtered[0]
    for (let i = 1; i < filtered.length - 1; i++) {
      const cur = filtered[i]
      const nearClick =
        cur.isClick || clickTimestamps.some((cts) => Math.abs(cts - cur.ts) <= 36)
      if (nearClick) {
        anchor = cur
        continue
      }
      const moved = Math.hypot(cur.normX - anchor.normX, cur.normY - anchor.normY)
      if (moved < hoverThresh && cur.ts - anchor.ts < 140) {
        cur.normX = anchor.normX
        cur.normY = anchor.normY
      } else {
        anchor = cur
      }
    }
  }

  // Adaptive 5-tap straight-path Gaussian smoothing (Cinematic) vs responsive 3-tap (Focused)
  const smoothed: CursorSample[] = new Array(filtered.length)
  const useFiveTap = strength >= 0.6 && filtered.length >= 5
  for (let i = 0; i < filtered.length; i++) {
    const cur = filtered[i]
    const nearClick =
      cur.isClick || clickTimestamps.some((cts) => Math.abs(cts - cur.ts) <= 24)
    if (nearClick || i === 0 || i === filtered.length - 1) {
      smoothed[i] = { ts: cur.ts, normX: cur.normX, normY: cur.normY }
      continue
    }
    const prev = filtered[i - 1]
    const next = filtered[i + 1]
    if (Math.abs(cur.ts - prev.ts) > 40 || Math.abs(next.ts - cur.ts) > 40) {
      smoothed[i] = { ts: cur.ts, normX: cur.normX, normY: cur.normY }
      continue
    }
    if (useFiveTap && i >= 2 && i <= filtered.length - 3) {
      const p2 = filtered[i - 2]
      const n2 = filtered[i + 2]
      if (Math.abs(cur.ts - p2.ts) <= 85 && Math.abs(n2.ts - cur.ts) <= 85) {
        smoothed[i] = {
          ts: cur.ts,
          normX: clamp(
            p2.normX * 0.12 + prev.normX * 0.22 + cur.normX * 0.32 + next.normX * 0.22 + n2.normX * 0.12,
            0,
            1
          ),
          normY: clamp(
            p2.normY * 0.12 + prev.normY * 0.22 + cur.normY * 0.32 + next.normY * 0.22 + n2.normY * 0.12,
            0,
            1
          ),
        }
        continue
      }
    }
    const edgeW = 0.12 + strength * 0.14
    const centerW = 1 - edgeW * 2
    smoothed[i] = {
      ts: cur.ts,
      normX: clamp(prev.normX * edgeW + cur.normX * centerW + next.normX * edgeW, 0, 1),
      normY: clamp(prev.normY * edgeW + cur.normY * centerW + next.normY * edgeW, 0, 1),
    }
  }
  return smoothed
}

function catmullRomValue(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  const val =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  const minBound = Math.min(p1, p2)
  const maxBound = Math.max(p1, p2)
  return clamp(val, Math.max(0, minBound), Math.min(1, maxBound))
}

/**
 * Deterministic Catmull-Rom spline cursor evaluator driven strictly by `timeMs`.
 * Supports smooth Loop-Cursor return glide during final 600ms of the video.
 */
export function evaluateCursorAtTime(
  timeMs: number,
  samples: CursorSample[],
  options?: { loopCursor?: boolean; durationMs?: number }
): { normX: number; normY: number } {
  if (samples.length === 0) return { normX: 0.5, normY: 0.5 }
  const first = samples[0]
  const last = samples[samples.length - 1]

  let normX = first.normX
  let normY = first.normY

  if (timeMs <= first.ts) {
    normX = first.normX
    normY = first.normY
  } else if (timeMs >= last.ts) {
    normX = last.normX
    normY = last.normY
  } else {
    let lo = 0
    let hi = samples.length - 1
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (samples[mid].ts <= timeMs) lo = mid
      else hi = mid
    }
    const a = samples[lo]
    const b = samples[hi]
    const span = b.ts - a.ts
    if (span <= 0) {
      normX = b.normX
      normY = b.normY
    } else if (span > 600) {
      // Hold near previous point until smooth glide before jumping across long gaps
      const t = clamp((timeMs - a.ts) / span, 0, 1)
      normX = a.normX + (b.normX - a.normX) * t
      normY = a.normY + (b.normY - a.normY) * t
    } else {
      const p0 = samples[Math.max(0, lo - 1)]
      const p3 = samples[Math.min(samples.length - 1, hi + 1)]
      const t = clamp((timeMs - a.ts) / span, 0, 1)
      normX = catmullRomValue(p0.normX, a.normX, b.normX, p3.normX, t)
      normY = catmullRomValue(p0.normY, a.normY, b.normY, p3.normY, t)
    }
  }

  // Loop cursor: glide cleanly back to starting coordinate over final 600ms
  const dur = options?.durationMs ?? 0
  if (options?.loopCursor && dur > 1200) {
    const loopStart = dur - 600
    if (timeMs >= loopStart) {
      const rawP = clamp((timeMs - loopStart) / 600, 0, 1)
      const glide = easePan(rawP)
      normX = normX + (first.normX - normX) * glide
      normY = normY + (first.normY - normY) * glide
    }
  }

  return { normX: clamp(normX, 0, 1), normY: clamp(normY, 0, 1) }
}

/**
 * Strict 1-Click = 1-Zoom Generator with Windows Double-Click Collapse:
 * - Triggers ONLY from actual mouse clicks (zero mouse-move, scroll, nav, or keystroke zooms).
 * - Collapses Windows folder double-clicks / accidental triple-clicks (<= 580ms AND Euclidean dist <= 0.06)
 *   AND micro-clicks that would create unusable sliver pills (< 0.65s) into clean single blocks.
 * - Uses silky cinematic default cycle (1.85s: ~34% in / ~28% hold / ~38% out) with >= 0.12s separation.
 */
export function generateAutoZoomBlocks(
  clicks: ClickPoint[],
  _scrollNavEvents: ScrollNavEvent[] = [],
  totalDurationMs?: number,
  options?: {
    zoomOnClicks?: boolean
    zoomOnScrollNav?: boolean
    clickStrength?: number
    clickZoomDurationMs?: number
    pacing?: ZoomPacingMode
    holdDurationMs?: number
    keystrokes?: KeystrokeEvent[]
    cursorSamples?: CursorSample[]
  }
): ZoomSegment[] {
  if (options?.zoomOnClicks === false || clicks.length === 0) return []

  const sorted = [...clicks]
    .filter((c) => Number.isFinite(c.ts) && Number.isFinite(c.normX) && Number.isFinite(c.normY))
    .sort((a, b) => a.ts - b.ts)

  // Collapse Windows double-clicks & accidental multi-clicks on the same icon/button (<= 580ms, dist <= 0.06)
  const cleanClicks: ClickPoint[] = []
  let prevRaw: ClickPoint | null = null
  for (const c of sorted) {
    if (
      prevRaw &&
      c.ts - prevRaw.ts <= 580 &&
      Math.hypot(c.normX - prevRaw.normX, c.normY - prevRaw.normY) <= 0.06
    ) {
      prevRaw = c
      continue
    }
    cleanClicks.push(c)
    prevRaw = c
  }
  if (cleanClicks.length === 0) return []

  const PRE_CLICK_ANTICIPATION_MS = 80
  const baseDurMs = clamp(
    typeof options?.clickZoomDurationMs === 'number' && Number.isFinite(options.clickZoomDurationMs)
      ? options.clickZoomDurationMs
      : 1850,
    1000,
    3500
  )

  const rawSegments: ZoomSegment[] = []
  for (let i = 0; i < cleanClicks.length; i++) {
    const c = cleanClicks[i]
    const inStartMs = Math.max(0, c.ts - PRE_CLICK_ANTICIPATION_MS)

    // Skip rapid follow-up clicks that fall before previous kept block can maintain >= 0.65s + 0.12s gap
    const prevKept = rawSegments[rawSegments.length - 1]
    if (prevKept && inStartMs < prevKept.inStartMs + ZOOM_MIN_DURATION_MS + ZOOM_MIN_GAP_MS) {
      continue
    }

    let outEndMs = inStartMs + baseDurMs
    if (totalDurationMs && totalDurationMs > 0) {
      outEndMs = Math.min(totalDurationMs, outEndMs)
    }

    if (outEndMs - inStartMs < ZOOM_MIN_DURATION_MS) continue

    const span = outEndMs - inStartMs
    const holdStartMs = inStartMs + span * 0.34
    const holdEndMs = inStartMs + span * 0.62

    rawSegments.push({
      id: `zoom-${rawSegments.length}`,
      inStartMs,
      holdStartMs,
      holdEndMs,
      outEndMs,
      points: [
        {
          ts: c.ts,
          normX: clamp(c.normX, 0, 1),
          normY: clamp(c.normY, 0, 1),
        },
      ],
      ...(typeof options?.clickStrength === 'number' ? { strength: options.clickStrength } : {}),
    })
  }

  return sanitizeZoomBlocks(rawSegments, totalDurationMs, ZOOM_MIN_GAP_MS, ZOOM_MIN_DURATION_MS)
}

function rebalanceZoomSegmentHolds(seg: ZoomSegment): ZoomSegment {
  const span = seg.outEndMs - seg.inStartMs
  const minPhase = Math.min(140, span * 0.25)
  const validHold =
    Number.isFinite(seg.holdStartMs) &&
    Number.isFinite(seg.holdEndMs) &&
    seg.holdStartMs >= seg.inStartMs + minPhase &&
    seg.holdEndMs <= seg.outEndMs - minPhase &&
    seg.holdEndMs >= seg.holdStartMs + 80
  if (validHold) return seg
  return {
    ...seg,
    holdStartMs: seg.inStartMs + span * 0.34,
    holdEndMs: seg.inStartMs + span * 0.62,
  }
}

/**
 * Chronologically sorts zoom blocks and guarantees strict non-overlap (`MIN_GAP_MS = 120ms`)
 * and no tiny unusable sliver pills (`MIN_DURATION_MS = 650ms`).
 */
export function sanitizeZoomBlocks(
  blocks: ZoomSegment[],
  videoDurationMs?: number,
  minGapMs = ZOOM_MIN_GAP_MS,
  minDurationMs = ZOOM_MIN_DURATION_MS
): ZoomSegment[] {
  if (!Array.isArray(blocks) || blocks.length === 0) return []
  const gap = Math.max(0, minGapMs)
  const minDur = Math.max(120, minDurationMs)
  const maxEnd =
    typeof videoDurationMs === 'number' && Number.isFinite(videoDurationMs) && videoDurationMs > 0
      ? videoDurationMs
      : Number.POSITIVE_INFINITY

  const ordered = blocks
    .filter(
      (b): b is ZoomSegment =>
        Boolean(b) &&
        Number.isFinite(b.inStartMs) &&
        Number.isFinite(b.outEndMs) &&
        Array.isArray(b.points)
    )
    .map((b) => {
      const inStartMs = Math.max(0, b.inStartMs)
      const outEndMs = Math.min(maxEnd, b.outEndMs)
      return {
        ...b,
        inStartMs,
        outEndMs,
        points: b.points.map((p) => ({ ...p })),
      }
    })
    .filter((b) => b.outEndMs - b.inStartMs >= minDur)
    .sort((a, b) => a.inStartMs - b.inStartMs || a.outEndMs - b.outEndMs)

  const result: ZoomSegment[] = []
  for (const rawCur of ordered) {
    let cur = rebalanceZoomSegmentHolds(rawCur)
    const prev = result[result.length - 1]
    if (prev && cur.inStartMs < prev.outEndMs + gap) {
      const trimmedPrevEnd = cur.inStartMs - gap
      if (trimmedPrevEnd - prev.inStartMs >= minDur) {
        prev.outEndMs = trimmedPrevEnd
        const rebalancedPrev = rebalanceZoomSegmentHolds(prev)
        prev.holdStartMs = rebalancedPrev.holdStartMs
        prev.holdEndMs = rebalancedPrev.holdEndMs
      } else {
        // Cannot trim previous block below minDuration; push current past prev + gap or drop sliver
        const shiftedStart = prev.outEndMs + gap
        if (cur.outEndMs - shiftedStart < minDur) {
          continue
        }
        cur = rebalanceZoomSegmentHolds({
          ...cur,
          inStartMs: shiftedStart,
        })
      }
    }
    if (cur.outEndMs - cur.inStartMs >= minDur) {
      result.push(cur)
    }
  }
  return result
}

/**
 * Ensures adjacent zoom blocks never overlap (`block[i].outEndMs <= block[i + 1].inStartMs - minGapMs`)
 * and eliminates unusable sub-0.65s slivers.
 */
export function clampNonOverlappingZoomSegments(
  segments: ZoomSegment[],
  minGapMs = ZOOM_MIN_GAP_MS,
  videoDurationMs?: number
): ZoomSegment[] {
  return sanitizeZoomBlocks(segments, videoDurationMs, minGapMs, ZOOM_MIN_DURATION_MS)
}

export function buildZoomSegments(clicks: ClickPoint[], totalDurationMs?: number): ZoomSegment[] {
  return generateAutoZoomBlocks(clicks, [], totalDurationMs)
}

/**
 * Creates a standalone interactive zoom block centered around `centerMs`, tagged manual.
 */
export function createManualZoomSegment(
  centerMs: number,
  totalDurationMs: number,
  focusX = 0.5,
  focusY = 0.5,
  strength?: number,
  clickZoomDurationMs = 1850
): ZoomSegment {
  const safeDur = Number.isFinite(totalDurationMs) && totalDurationMs > 200 ? totalDurationMs : 10000
  const span = clamp(clickZoomDurationMs, 1000, 3500)
  const inStartMs = clamp(centerMs - span * 0.36, 0, Math.max(0, safeDur - span))
  const outEndMs = Math.min(safeDur, inStartMs + span)
  const actualSpan = Math.max(160, outEndMs - inStartMs)
  const holdStartMs = inStartMs + actualSpan * 0.34
  const holdEndMs = inStartMs + actualSpan * 0.62

  return {
    id: `zoom-manual-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    inStartMs,
    holdStartMs,
    holdEndMs,
    outEndMs,
    points: [
      {
        ts: (holdStartMs + holdEndMs) * 0.5,
        normX: clamp(focusX, 0.05, 0.95),
        normY: clamp(focusY, 0.05, 0.95),
      },
    ],
    strength,
    isManual: true,
  }
}

/**
 * Computes source crop rectangle in normalized [0..1] video coordinates,
 * supporting 16:9, 9:16 vertical, and 1:1 square framing without out-of-bounds edges.
 */
export function computeSourceCropNorm(
  videoW: number,
  videoH: number,
  frameAspect: number,
  camera: CameraState,
  userCrop?: Partial<SourceCropInsets> | null
): { normSx: number; normSy: number; normSw: number; normSh: number } {
  const vw = Math.max(1, videoW)
  const vh = Math.max(1, videoH)
  const scale = Math.max(1, camera.scale)
  const insets = normalizeSourceCrop(userCrop)
  const boxLeft = insets.left
  const boxTop = insets.top
  const boxW = Math.max(0.15, 1 - insets.left - insets.right)
  const boxH = Math.max(0.15, 1 - insets.top - insets.bottom)

  const effW = vw * boxW
  const effH = vh * boxH

  // Match effective cropped height first, derive width from target frameAspect
  let sh = effH / scale
  let sw = sh * frameAspect
  if (sw > effW) {
    sw = effW / scale
    sh = sw / frameAspect
  }

  const normSw = clamp(sw / vw, 0.05, boxW)
  const normSh = clamp(sh / vh, 0.05, boxH)

  const halfW = normSw * 0.5
  const halfH = normSh * 0.5

  const cx = clamp(camera.focusX, boxLeft + halfW, boxLeft + boxW - halfW)
  const cy = clamp(camera.focusY, boxTop + halfH, boxTop + boxH - halfH)

  return {
    normSx: cx - halfW,
    normSy: cy - halfH,
    normSw,
    normSh,
  }
}

export function clampFocusToScale(focusX: number, focusY: number, scale: number): { x: number; y: number } {
  if (scale <= 1) return { x: 0.5, y: 0.5 }
  const half = 0.5 / scale
  return {
    x: clamp(focusX, half, 1 - half),
    y: clamp(focusY, half, 1 - half),
  }
}

function getSegmentPeakTarget(
  seg: ZoomSegment,
  defaultStrength: number
): { scale: number; x: number; y: number } {
  const effectiveStrength =
    typeof seg.strength === 'number' && Number.isFinite(seg.strength)
      ? clamp(seg.strength, 1.0, 3.0)
      : defaultStrength
  const pt0 = seg.points[0] ?? { ts: seg.holdStartMs, normX: 0.5, normY: 0.5 }
  return {
    scale: Math.max(1, effectiveStrength),
    x: clamp(pt0.normX, 0, 1),
    y: clamp(pt0.normY, 0, 1),
  }
}

function evaluateSingleSegmentCamera(
  seg: ZoomSegment,
  timeMs: number,
  defaultStrength: number,
  easeStyle: MotionEaseStyle = 'quintic'
): { cam: CameraState; inProgress: number } {
  const peak = getSegmentPeakTarget(seg, defaultStrength)
  if (peak.scale <= 1) {
    return { cam: { scale: 1, focusX: 0.5, focusY: 0.5 }, inProgress: 0 }
  }

  const span = Math.max(120, seg.outEndMs - seg.inStartMs)
  const rawInDur = Math.max(1, seg.holdStartMs - seg.inStartMs)
  const rawOutDur = Math.max(1, seg.outEndMs - seg.holdEndMs)
  const effInEnd =
    rawInDur + rawOutDur > span * 0.9 ? seg.inStartMs + span * 0.34 : seg.holdStartMs
  const effOutStart =
    rawInDur + rawOutDur > span * 0.9 ? seg.outEndMs - span * 0.38 : seg.holdEndMs

  let zoomProgress = 1
  let inProgress = 1
  if (timeMs < effInEnd) {
    const dur = Math.max(1, effInEnd - seg.inStartMs)
    inProgress = evaluateEaseByStyle((timeMs - seg.inStartMs) / dur, easeStyle)
    zoomProgress = inProgress
  } else if (timeMs > effOutStart) {
    const dur = Math.max(1, seg.outEndMs - effOutStart)
    zoomProgress = 1 - evaluateEaseByStyle((timeMs - effOutStart) / dur, easeStyle)
  }

  const scale = 1 + (peak.scale - 1) * clamp(zoomProgress, 0, 1)
  const focusX = 0.5 + (peak.x - 0.5) * zoomProgress
  const focusY = 0.5 + (peak.y - 0.5) * zoomProgress
  return { cam: { scale, focusX, focusY }, inProgress }
}

/**
 * Evaluates target camera (scale + focus point) at a given playback time in ms.
 * - When `connectZooms` is OFF: each click zoom returns smoothly to 1.0x centered (0.5, 0.5).
 * - When `connectZooms` is ON: consecutive segments with short gap <= 750ms (0.75s) glide smoothly
 *   from Block A's held scale & focus to Block B's held scale & focus, while larger pauses return to 1.0x!
 */
export function evaluateCameraAtTime(
  timeMs: number,
  segments: ZoomSegment[],
  zoomStrength: number,
  autoZoomEnabled: boolean,
  _aspectRatio: AspectRatioMode = '16:9',
  _cursorSamples: CursorSample[] = [],
  connectZooms = false,
  easeStyle: MotionEaseStyle = 'quintic'
): CameraState {
  if (!autoZoomEnabled || segments.length === 0) {
    return { scale: 1, focusX: 0.5, focusY: 0.5 }
  }

  // Smooth continuous bridge mode ("Connect Zooms")
  if (connectZooms) {
    const ordered = [...segments].sort((a, b) => a.inStartMs - b.inStartMs)
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i]
      const b = ordered[i + 1]
      if (b.inStartMs - a.outEndMs <= CONNECT_ZOOMS_MAX_GAP_MS) {
        const bridgeStart = a.holdEndMs
        const bridgeEnd = Math.max(bridgeStart + 40, b.holdStartMs)
        if (timeMs >= bridgeStart && timeMs <= bridgeEnd) {
          const peakA = getSegmentPeakTarget(a, zoomStrength)
          const peakB = getSegmentPeakTarget(b, zoomStrength)
          const p = evaluateEaseByStyle(
            (timeMs - bridgeStart) / Math.max(1, bridgeEnd - bridgeStart),
            easeStyle
          )
          return {
            scale: peakA.scale + (peakB.scale - peakA.scale) * p,
            focusX: peakA.x + (peakB.x - peakA.x) * p,
            focusY: peakA.y + (peakB.y - peakA.y) * p,
          }
        }
      }
    }
  }

  const active: ZoomSegment[] = []
  for (const seg of segments) {
    if (timeMs >= seg.inStartMs && timeMs <= seg.outEndMs) {
      active.push(seg)
    }
  }
  if (active.length === 0) {
    return { scale: 1, focusX: 0.5, focusY: 0.5 }
  }

  if (active.length === 1) {
    return evaluateSingleSegmentCamera(active[0], timeMs, zoomStrength, easeStyle).cam
  }

  // Smooth blend when a subsequent block starts while previous block is easing out
  const prevSeg = active[active.length - 2]
  const nextSeg = active[active.length - 1]
  const prevEval = evaluateSingleSegmentCamera(prevSeg, timeMs, zoomStrength, easeStyle).cam
  const nextEval = evaluateSingleSegmentCamera(nextSeg, timeMs, zoomStrength, easeStyle)
  const w = clamp(nextEval.inProgress, 0, 1)
  return {
    scale: prevEval.scale + (nextEval.cam.scale - prevEval.scale) * w,
    focusX: prevEval.focusX + (nextEval.cam.focusX - prevEval.focusX) * w,
    focusY: prevEval.focusY + (nextEval.cam.focusY - prevEval.focusY) * w,
  }
}

export function stepSpringCamera(
  current: CameraState,
  target: CameraState,
  dtSeconds: number,
  smoothness = 1.0
): CameraState {
  const dt = clamp(dtSeconds, 0.001, 0.1)
  const mult = clamp(smoothness, 0.5, 2.0)
  // Smooth sub-pixel floating-point spring damping without snap thresholds
  const factor = 1 - Math.exp((-22 / mult) * dt)

  return {
    scale: current.scale + (target.scale - current.scale) * factor,
    focusX: current.focusX + (target.focusX - current.focusX) * factor,
    focusY: current.focusY + (target.focusY - current.focusY) * factor,
  }
}

const CORNER_ANCHORS: Record<WebcamCorner, { x: number; y: number }> = {
  'bottom-right': { x: 1, y: 1 },
  'bottom-left':  { x: 0, y: 1 },
  'top-right':    { x: 1, y: 0 },
  'top-left':     { x: 0, y: 0 },
}

/**
 * Picks an unobstructed corner when the cursor or active zoom region enters the webcam's quadrant.
 */
export function resolveSmartWebcamCorner(
  defaultCorner: WebcamCorner,
  cursorViewX: number,
  cursorViewY: number,
  isZoomed: boolean,
  smartDodge: boolean,
  previousCorner: WebcamCorner
): WebcamCorner {
  if (!smartDodge) return defaultCorner

  const isThreatened = (corner: WebcamCorner, margin: number) => {
    const anchor = CORNER_ANCHORS[corner]
    const inHoriz = anchor.x === 1 ? cursorViewX > 1 - margin : cursorViewX < margin
    const inVert = anchor.y === 1 ? cursorViewY > 1 - margin : cursorViewY < margin
    // When zoomed in, dodge a slightly wider quadrant so bubble never crowds the focal zone
    return inHoriz && inVert
  }

  const triggerMargin = isZoomed ? 0.52 : 0.44
  const releaseMargin = isZoomed ? 0.58 : 0.50

  if (!isThreatened(defaultCorner, previousCorner === defaultCorner ? triggerMargin : releaseMargin)) {
    return defaultCorner
  }

  // Prefer horizontal flip first (keeps bottom/top feel), then vertical flip, then diagonal
  const horizFlip: Record<WebcamCorner, WebcamCorner> = {
    'bottom-right': 'bottom-left',
    'bottom-left':  'bottom-right',
    'top-right':    'top-left',
    'top-left':     'top-right',
  }
  const vertFlip: Record<WebcamCorner, WebcamCorner> = {
    'bottom-right': 'top-right',
    'bottom-left':  'top-left',
    'top-right':    'bottom-right',
    'top-left':     'bottom-left',
  }
  const diagFlip: Record<WebcamCorner, WebcamCorner> = {
    'bottom-right': 'top-left',
    'bottom-left':  'top-right',
    'top-right':    'bottom-left',
    'top-left':     'bottom-right',
  }

  const candidates = [
    horizFlip[defaultCorner],
    vertFlip[defaultCorner],
    diagFlip[defaultCorner],
  ]

  // If currently in an already-safe non-default candidate, keep it to prevent corner oscillation
  if (previousCorner !== defaultCorner && !isThreatened(previousCorner, releaseMargin)) {
    return previousCorner
  }

  for (const c of candidates) {
    if (!isThreatened(c, triggerMargin)) return c
  }

  // Fallback: pick corner farthest from cursor
  let bestCorner = candidates[0]
  let bestDist = -1
  for (const c of candidates) {
    const a = CORNER_ANCHORS[c]
    const d = Math.hypot(a.x - cursorViewX, a.y - cursorViewY)
    if (d > bestDist) {
      bestDist = d
      bestCorner = c
    }
  }
  return bestCorner
}

export function isWebcamCornerPreset(anchor: string | undefined | null): anchor is WebcamCorner {
  return (
    anchor === 'top-left' ||
    anchor === 'top-right' ||
    anchor === 'bottom-left' ||
    anchor === 'bottom-right'
  )
}

export function resolveEffectiveWebcamAnchor(settings: Pick<EditorSettings, 'webcamAnchor' | 'webcamCorner'>): WebcamAnchor {
  const a = settings.webcamAnchor
  if (
    a === 'custom' ||
    a === 'top-left' ||
    a === 'top-right' ||
    a === 'bottom-left' ||
    a === 'bottom-right' ||
    a === 'left' ||
    a === 'right' ||
    a === 'bottom'
  ) {
    return a
  }
  return settings.webcamCorner ?? 'bottom-right'
}

export function clampWebcamCenterPixels(
  cx: number,
  cy: number,
  canvasW: number,
  canvasH: number,
  size: number,
  safeEdge = 8
): { x: number; y: number } {
  const half = size / 2
  const minX = half + safeEdge
  const maxX = canvasW - half - safeEdge
  const minY = half + safeEdge
  const maxY = canvasH - half - safeEdge
  return {
    x: minX <= maxX ? clamp(cx, minX, maxX) : canvasW / 2,
    y: minY <= maxY ? clamp(cy, minY, maxY) : canvasH / 2,
  }
}

export function getWebcamPresetCenterPixels(
  preset: WebcamPositionPreset,
  canvasW: number,
  canvasH: number,
  size: number,
  margin: number
): { x: number; y: number } {
  const half = size / 2
  const leftX = margin + half
  const rightX = canvasW - margin - half
  const topY = margin + half
  const bottomY = canvasH - margin - half
  const midX = canvasW / 2
  const midY = canvasH / 2

  let raw: { x: number; y: number }
  switch (preset) {
    case 'top-left':
      raw = { x: leftX, y: topY }
      break
    case 'top-right':
      raw = { x: rightX, y: topY }
      break
    case 'bottom-left':
      raw = { x: leftX, y: bottomY }
      break
    case 'left':
      raw = { x: leftX, y: midY }
      break
    case 'right':
      raw = { x: rightX, y: midY }
      break
    case 'bottom':
      raw = { x: midX, y: bottomY }
      break
    case 'bottom-right':
    default:
      raw = { x: rightX, y: bottomY }
      break
  }
  return clampWebcamCenterPixels(raw.x, raw.y, canvasW, canvasH, size, 8)
}

export function getWebcamPresetNorm(
  preset: WebcamPositionPreset,
  canvasW: number,
  canvasH: number,
  size: number,
  margin: number
): { camX: number; camY: number } {
  const px = getWebcamPresetCenterPixels(preset, canvasW, canvasH, size, margin)
  return {
    camX: clamp(px.x / Math.max(1, canvasW), 0, 1),
    camY: clamp(px.y / Math.max(1, canvasH), 0, 1),
  }
}

export interface FullCamSegment {
  id: string
  startTime: number
  endTime: number
}

export function computeWebcamCoverCrop(
  cw: number,
  ch: number,
  targetAspect: number,
  camZoom = 1,
  camPanX = 0,
  camPanY = 0
): { sx: number; sy: number; sw: number; sh: number } {
  const safeCw = Math.max(1, cw)
  const safeCh = Math.max(1, ch)
  const safeAspect = Math.max(0.05, Number.isFinite(targetAspect) ? targetAspect : 1)
  const camAspect = safeCw / safeCh
  let baseW = safeCw
  let baseH = safeCh
  if (camAspect > safeAspect) {
    baseW = safeCh * safeAspect
  } else {
    baseH = safeCw / safeAspect
  }
  const zoom = clamp(Number.isFinite(camZoom) ? camZoom : 1, 1, 2.5)
  const sw = baseW / zoom
  const sh = baseH / zoom
  const maxShiftX = Math.max(0, (safeCw - sw) / 2)
  const maxShiftY = Math.max(0, (safeCh - sh) / 2)
  const panXNorm = clamp(Number.isFinite(camPanX) ? camPanX : 0, -100, 100) / 100
  const panYNorm = clamp(Number.isFinite(camPanY) ? camPanY : 0, -100, 100) / 100
  const sx = clamp((safeCw - sw) / 2 + panXNorm * maxShiftX, 0, Math.max(0, safeCw - sw))
  const sy = clamp((safeCh - sh) / 2 + panYNorm * maxShiftY, 0, Math.max(0, safeCh - sh))
  return { sx, sy, sw, sh }
}

export function computeWebcamSourceCrop(
  cw: number,
  ch: number,
  camZoom = 1,
  camPanX = 0,
  camPanY = 0
): { sx: number; sy: number; side: number } {
  const { sx, sy, sw } = computeWebcamCoverCrop(cw, ch, 1, camZoom, camPanX, camPanY)
  return { sx, sy, side: sw }
}

export function computeFullCamBlend(
  timeMs: number,
  segments: FullCamSegment[] = [],
  transitionMs = 350
): number {
  if (!Array.isArray(segments) || segments.length === 0) return 0
  const easeInOut = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
  let maxBlend = 0
  for (const seg of segments) {
    if (!seg || !Number.isFinite(seg.startTime) || !Number.isFinite(seg.endTime)) continue
    if (seg.endTime <= seg.startTime || timeMs < seg.startTime || timeMs > seg.endTime) continue
    const dur = seg.endTime - seg.startTime
    const effTrans = Math.min(Math.max(1, transitionMs), dur * 0.5)
    let raw = 1
    if (timeMs < seg.startTime + effTrans) {
      raw = (timeMs - seg.startTime) / effTrans
    } else if (timeMs > seg.endTime - effTrans) {
      raw = (seg.endTime - timeMs) / effTrans
    }
    maxBlend = Math.max(maxBlend, easeInOut(clamp(raw, 0, 1)))
  }
  return maxBlend
}

export function getCornerCenterPixels(
  corner: WebcamCorner,
  canvasW: number,
  canvasH: number,
  size: number,
  margin: number
): { x: number; y: number } {
  return getWebcamPresetCenterPixels(corner, canvasW, canvasH, size, margin)
}

export function stepWebcamPosition(
  current: { x: number; y: number },
  target: { x: number; y: number },
  dtSeconds: number
): { x: number; y: number } {
  const dt = clamp(dtSeconds, 0.001, 0.1)
  const factor = 1 - Math.exp(-11 * dt)
  return {
    x: current.x + (target.x - current.x) * factor,
    y: current.y + (target.y - current.y) * factor,
  }
}
