import {
  ASPECT_RATIO_DIMENSIONS,
  BACKGROUND_PRESETS,
  BlurRegion,
  CameraState,
  CanvasCallout,
  ClickPoint,
  CursorClickAnimStyle,
  CursorSample,
  CursorStyle,
  DeviceFrameKind,
  EditorSettings,
  FullCamSegment,
  KeystrokeEvent,
  LiveAnnotation,
  MobileLayoutPreset,
  SpotlightRegion,
  clampWebcamCenterPixels,
  computeFullCamBlend,
  computeSourceCropNorm,
  computeWebcamCoverCrop,
  easeInOutQuint,
  evaluateCursorWithActivity,
  evaluateEaseByStyle,
  isMobileAspectRatio,
  normalizeSourceCrop,
  resolveEffectiveWebcamAnchor,
} from './autoZoom'
import { CaptionSegment, CaptionWord, detectTextDirection } from './captions'
import { APP_STUDIO_TITLE } from '../constants/brand'

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function drawPerCornerRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tl: number,
  tr: number,
  br: number,
  bl: number
) {
  const maxR = Math.min(w / 2, h / 2)
  const rTL = Math.max(0, Math.min(tl, maxR))
  const rTR = Math.max(0, Math.min(tr, maxR))
  const rBR = Math.max(0, Math.min(br, maxR))
  const rBL = Math.max(0, Math.min(bl, maxR))
  ctx.beginPath()
  ctx.moveTo(x + rTL, y)
  ctx.lineTo(x + w - rTR, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rTR)
  ctx.lineTo(x + w, y + h - rBR)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rBR, y + h)
  ctx.lineTo(x + rBL, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rBL)
  ctx.lineTo(x, y + rTL)
  ctx.quadraticCurveTo(x, y, x + rTL, y)
  ctx.closePath()
}

let cachedBgCanvas: HTMLCanvasElement | null = null
let cachedBgKey = ''

let lastValidFrameCanvas: HTMLCanvasElement | null = null
let lastValidFrameSrc = ''
let lastValidCamFrameCanvas: HTMLCanvasElement | null = null
let lastValidCamFrameSrc = ''

export function resetLastValidFrameCache() {
  lastValidFrameSrc = ''
  lastValidCamFrameSrc = ''
  if (lastValidFrameCanvas) {
    lastValidFrameCanvas.width = 0
    lastValidFrameCanvas.height = 0
  }
  if (lastValidCamFrameCanvas) {
    lastValidCamFrameCanvas.width = 0
    lastValidCamFrameCanvas.height = 0
  }
}

interface ResolvedVideoSource {
  source: CanvasImageSource
  width: number
  height: number
  isLive: boolean
}

function resolveVideoFrameSource(
  video: HTMLVideoElement | null | undefined,
  kind: 'main' | 'cam'
): ResolvedVideoSource | null {
  if (!video) return null
  const vSrc = video.currentSrc || video.src || ''
  const isLive = video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0

  if (kind === 'main') {
    if (isLive && !video.seeking) {
      if (!lastValidFrameCanvas) {
        lastValidFrameCanvas = document.createElement('canvas')
      }
      if (
        lastValidFrameCanvas.width !== video.videoWidth ||
        lastValidFrameCanvas.height !== video.videoHeight
      ) {
        lastValidFrameCanvas.width = video.videoWidth
        lastValidFrameCanvas.height = video.videoHeight
      }
      const lCtx = lastValidFrameCanvas.getContext('2d')
      if (lCtx) {
        lCtx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight)
        lastValidFrameSrc = vSrc
      }
      return { source: video, width: video.videoWidth, height: video.videoHeight, isLive: true }
    }
    if (
      lastValidFrameCanvas &&
      lastValidFrameSrc === vSrc &&
      lastValidFrameCanvas.width > 0 &&
      lastValidFrameCanvas.height > 0
    ) {
      return {
        source: lastValidFrameCanvas,
        width: lastValidFrameCanvas.width,
        height: lastValidFrameCanvas.height,
        isLive: false,
      }
    }
    if (isLive) {
      return { source: video, width: video.videoWidth, height: video.videoHeight, isLive: true }
    }
    return null
  }

  if (isLive && !video.seeking) {
    if (!lastValidCamFrameCanvas) {
      lastValidCamFrameCanvas = document.createElement('canvas')
    }
    if (
      lastValidCamFrameCanvas.width !== video.videoWidth ||
      lastValidCamFrameCanvas.height !== video.videoHeight
    ) {
      lastValidCamFrameCanvas.width = video.videoWidth
      lastValidCamFrameCanvas.height = video.videoHeight
    }
    const cCtx = lastValidCamFrameCanvas.getContext('2d')
    if (cCtx) {
      cCtx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight)
      lastValidCamFrameSrc = vSrc
    }
    return { source: video, width: video.videoWidth, height: video.videoHeight, isLive: true }
  }
  if (
    lastValidCamFrameCanvas &&
    lastValidCamFrameSrc === vSrc &&
    lastValidCamFrameCanvas.width > 0 &&
    lastValidCamFrameCanvas.height > 0
  ) {
    return {
      source: lastValidCamFrameCanvas,
      width: lastValidCamFrameCanvas.width,
      height: lastValidCamFrameCanvas.height,
      isLive: false,
    }
  }
  if (isLive) {
    return { source: video, width: video.videoWidth, height: video.videoHeight, isLive: true }
  }
  return null
}

function hashStringFNV1a(str: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

function isImageBgActive(settings: EditorSettings): boolean {
  return settings.bgType === 'image' || settings.backgroundId === 'custom'
}

function drawCachedBackground(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  settings: EditorSettings,
  customImage: HTMLImageElement | null,
  uiScale = 1
) {
  const imgActive =
    isImageBgActive(settings) &&
    customImage &&
    customImage.complete &&
    customImage.naturalWidth > 0
  const imgKey = imgActive
    ? `${hashStringFNV1a(customImage.src)}:${customImage.src.length}:${customImage.naturalWidth}x${customImage.naturalHeight}`
    : ''
  const nextKey = `${canvasW}x${canvasH}|${settings.bgType ?? ''}|${settings.backgroundId}|${(settings.sceneBlur ?? 0).toFixed(1)}|${uiScale.toFixed(3)}|${imgKey}`

  if (!cachedBgCanvas || cachedBgCanvas.width !== canvasW || cachedBgCanvas.height !== canvasH || cachedBgKey !== nextKey) {
    if (!cachedBgCanvas) {
      cachedBgCanvas = document.createElement('canvas')
    }
    if (cachedBgCanvas.width !== canvasW) cachedBgCanvas.width = canvasW
    if (cachedBgCanvas.height !== canvasH) cachedBgCanvas.height = canvasH
    const bgCtx = cachedBgCanvas.getContext('2d')
    if (bgCtx) {
      bgCtx.clearRect(0, 0, canvasW, canvasH)
      drawBackground(bgCtx, canvasW, canvasH, settings, customImage, uiScale)
      cachedBgKey = nextKey
    } else {
      drawBackground(ctx, canvasW, canvasH, settings, customImage, uiScale)
      return
    }
  }

  ctx.drawImage(cachedBgCanvas, 0, 0)
}

let cachedDevShellCanvas: HTMLCanvasElement | null = null
let cachedDevShellKey = ''
let cachedDevShellMargin = 0

function drawCachedDeviceMockupShell(
  ctx: CanvasRenderingContext2D,
  kind: DeviceFrameKind,
  finish: 'space-black' | 'silver',
  outerX: number,
  outerY: number,
  outerW: number,
  outerH: number,
  screenRadius: number,
  uiScale: number,
  shadowEnabled: boolean,
  shadowIntensity: number
) {
  if (kind === 'none') return
  const margin = Math.ceil(128 * uiScale)
  const bufW = Math.max(4, Math.ceil(outerW + margin * 2))
  const bufH = Math.max(4, Math.ceil(outerH + margin * 2))
  const key = `${kind}|${finish}|${outerW.toFixed(1)}x${outerH.toFixed(1)}|${screenRadius.toFixed(1)}|${uiScale.toFixed(3)}|${shadowEnabled ? 1 : 0}|${shadowIntensity}`

  if (!cachedDevShellCanvas || cachedDevShellCanvas.width !== bufW || cachedDevShellCanvas.height !== bufH || cachedDevShellKey !== key) {
    if (!cachedDevShellCanvas) {
      cachedDevShellCanvas = document.createElement('canvas')
    }
    if (cachedDevShellCanvas.width !== bufW) cachedDevShellCanvas.width = bufW
    if (cachedDevShellCanvas.height !== bufH) cachedDevShellCanvas.height = bufH
    const sCtx = cachedDevShellCanvas.getContext('2d')
    if (sCtx) {
      sCtx.clearRect(0, 0, bufW, bufH)
      drawDeviceMockupShell(
        sCtx,
        kind,
        finish,
        margin,
        margin,
        outerW,
        outerH,
        screenRadius,
        uiScale,
        shadowEnabled,
        shadowIntensity
      )
      cachedDevShellKey = key
      cachedDevShellMargin = margin
    } else {
      drawDeviceMockupShell(
        ctx,
        kind,
        finish,
        outerX,
        outerY,
        outerW,
        outerH,
        screenRadius,
        uiScale,
        shadowEnabled,
        shadowIntensity
      )
      return
    }
  }

  ctx.drawImage(cachedDevShellCanvas, outerX - cachedDevShellMargin, outerY - cachedDevShellMargin)
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  settings: EditorSettings,
  customImage: HTMLImageElement | null,
  uiScale = 1
) {
  const blurPx = Math.max(0, (settings.sceneBlur ?? 0) * uiScale)
  const useBlur = blurPx > 0.5
  const blurPad = useBlur ? Math.ceil(blurPx * 2.4) : 0

  ctx.save()
  if (useBlur) {
    ctx.filter = `blur(${blurPx.toFixed(1)}px)`
  }

  if (
    isImageBgActive(settings) &&
    customImage &&
    customImage.complete &&
    customImage.naturalWidth > 0
  ) {
    const imgRatio = customImage.naturalWidth / customImage.naturalHeight
    const canvasRatio = canvasW / canvasH
    let drawW = canvasW
    let drawH = canvasH
    let drawX = 0
    let drawY = 0
    if (imgRatio > canvasRatio) {
      drawW = canvasH * imgRatio
      drawX = (canvasW - drawW) / 2
    } else {
      drawH = canvasW / imgRatio
      drawY = (canvasH - drawH) / 2
    }
    ctx.drawImage(
      customImage,
      drawX - blurPad,
      drawY - blurPad,
      drawW + blurPad * 2,
      drawH + blurPad * 2
    )
    ctx.restore()
    return
  }

  if (settings.backgroundId.startsWith('#')) {
    ctx.fillStyle = settings.backgroundId
    ctx.fillRect(-blurPad, -blurPad, canvasW + blurPad * 2, canvasH + blurPad * 2)
    ctx.restore()
    return
  }

  const preset =
    BACKGROUND_PRESETS.find((b) => b.id === settings.backgroundId) ?? BACKGROUND_PRESETS[0]

  if (preset.kind === 'solid') {
    ctx.fillStyle = preset.colors[0]
    ctx.fillRect(-blurPad, -blurPad, canvasW + blurPad * 2, canvasH + blurPad * 2)
    ctx.restore()
    return
  }

  const angleRad = ((preset.angle ?? 135) * Math.PI) / 180
  const cx = canvasW / 2
  const cy = canvasH / 2
  const halfDiag = Math.hypot(canvasW, canvasH) / 2
  const dx = Math.sin(angleRad) * halfDiag
  const dy = -Math.cos(angleRad) * halfDiag

  const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
  const stops = preset.colors.length
  preset.colors.forEach((col, i) => {
    grad.addColorStop(stops === 1 ? 0 : i / (stops - 1), col)
  })
  ctx.fillStyle = grad
  ctx.fillRect(-blurPad, -blurPad, canvasW + blurPad * 2, canvasH + blurPad * 2)
  ctx.restore()
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const num = parseInt(full, 16)
  if (Number.isNaN(num)) return `rgba(129, 140, 248, ${alpha})`
  const r = (num >> 16) & 255
  const g = (num >> 8) & 255
  const b = num & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export const WINDOW_HEADER_HEIGHT = 44

export interface MobileZoneInfo {
  isMobile: boolean
  preset: MobileLayoutPreset
  topCamRect: { x: number; y: number; w: number; h: number; radius: number } | null
  topHookRect: { x: number; y: number; w: number; h: number } | null
  middleBridgeRect: { x: number; y: number; w: number; h: number } | null
  tickerRect: { x: number; y: number; w: number; h: number } | null
  screenRadius: number
  isFullBleed: boolean
  captionCenterY: number
}

export interface FrameLayoutContext {
  hasActiveWebcam?: boolean
  hasCaptions?: boolean
}

export interface FrameLayoutInfo {
  canvasW: number
  canvasH: number
  outerX: number
  outerY: number
  outerW: number
  outerH: number
  frameX: number
  frameY: number
  frameW: number
  frameH: number
  headerH: number
  sx: number
  sy: number
  sw: number
  sh: number
  vw: number
  vh: number
  mobileZones?: MobileZoneInfo
}

export function computeFrameLayout(
  settings: EditorSettings,
  videoW: number,
  videoH: number,
  camera: CameraState,
  outputDims?: { width: number; height: number },
  context?: FrameLayoutContext
): FrameLayoutInfo {
  const baseDims = ASPECT_RATIO_DIMENSIONS[settings.aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['16:9']
  const canvasW = outputDims?.width ?? baseDims.width
  const canvasH = outputDims?.height ?? baseDims.height
  const refWidth =
    settings.aspectRatio === 'auto' || settings.aspectRatio === 'custom'
      ? canvasH > canvasW
        ? 1080
        : 1920
      : baseDims.width
  const uiScale = Math.max(0.55, canvasW / Math.max(1, refWidth))
  const vw = videoW || 1920
  const vh = videoH || 1080
  const userCrop = normalizeSourceCrop(settings.crop)
  const croppedVw = vw * Math.max(0.15, 1 - userCrop.left - userCrop.right)
  const croppedVh = vh * Math.max(0.15, 1 - userCrop.top - userCrop.bottom)
  const bgEnabled = settings.showBackground !== false
  const headerH = settings.windowFrameEnabled ? WINDOW_HEADER_HEIGHT * uiScale : 0

  if (isMobileAspectRatio(settings.aspectRatio, { width: canvasW, height: canvasH })) {
    const rawPreset = settings.mobileLayoutPreset as string
    const preset: MobileLayoutPreset =
      rawPreset === 'clean-studio' ||
      rawPreset === 'hook-card' ||
      rawPreset === 'stack' ||
      rawPreset === 'bubble' ||
      rawPreset === 'cinematic' ||
      rawPreset === 'breaking-news'
        ? rawPreset
        : 'clean-studio'

    const hasCam = Boolean(context?.hasActiveWebcam && settings.webcamEnabled)
    const videoAspect = croppedVw / Math.max(1, croppedVh)

    // Template 1 (Default): CLEAN STUDIO — Centered 16:9 card over blurred wallpaper that expands smoothly on click-zoom
    if (preset === 'clean-studio') {
      const targetZ = Math.max(1.2, settings.zoomStrength || 2.0)
      const rawT = Math.max(
        0,
        Math.min(1, (camera.scale - 1.0) / Math.max(0.25, targetZ - 1.0))
      )
      const expandT = evaluateEaseByStyle(rawT, settings.motionEaseStyle ?? 'quintic')

      const basePadX = bgEnabled
        ? Math.max(0, Math.min((settings.padding ?? 24) * uiScale, canvasW * 0.16))
        : 0
      const baseW = Math.max(120, canvasW - basePadX * 2)
      const baseH = Math.max(100, baseW / videoAspect)

      const expPadX = bgEnabled ? Math.min(basePadX, 14 * uiScale) : 0
      const expW = Math.max(baseW, canvasW - expPadX * 2)
      const expH = Math.max(baseH, canvasH * 0.65 - headerH)

      const frameW = baseW + (expW - baseW) * expandT
      const frameH = baseH + (expH - baseH) * expandT
      const outerW = frameW
      const outerH = frameH + headerH
      const outerX = (canvasW - outerW) / 2
      const outerY = (canvasH - outerH) / 2
      const frameX = outerX
      const frameY = outerY + headerH
      const frameAspect = frameW / Math.max(1, frameH)
      const crop = computeSourceCropNorm(vw, vh, frameAspect, camera, userCrop)

      const lowerSpaceMid = outerY + outerH + (canvasH - (outerY + outerH)) * 0.48
      const captionCenterY = Math.min(
        canvasH - Math.max(76 * uiScale, (settings.captionVerticalOffset ?? 108) * 0.72 * uiScale),
        Math.max(outerY + outerH + 74 * uiScale, lowerSpaceMid)
      )

      return {
        canvasW,
        canvasH,
        outerX,
        outerY,
        outerW,
        outerH,
        frameX,
        frameY,
        frameW,
        frameH,
        headerH,
        sx: crop.normSx * vw,
        sy: crop.normSy * vh,
        sw: crop.normSw * vw,
        sh: crop.normSh * vh,
        vw,
        vh,
        mobileZones: {
          isMobile: true,
          preset: 'clean-studio',
          topCamRect: null,
          topHookRect: null,
          middleBridgeRect: null,
          tickerRect: null,
          screenRadius: bgEnabled ? settings.borderRadius * uiScale : 0,
          isFullBleed: false,
          captionCenterY,
        },
      }
    }

    // Template 3: BUBBLE — Full 100% Vertical Screen with horizontal cursor-follow Auto-Zoom
    if (preset === 'bubble') {
      const outerW = canvasW
      const outerH = canvasH
      const outerX = 0
      const outerY = 0
      const frameX = 0
      const frameY = headerH
      const frameW = outerW
      const frameH = Math.max(120, outerH - headerH)
      const frameAspect = frameW / Math.max(1, frameH)
      const crop = computeSourceCropNorm(vw, vh, frameAspect, camera, userCrop)
      const captionAnchorY = Math.max(
        canvasH * 0.65,
        canvasH - Math.max(180 * uiScale, (settings.captionVerticalOffset ?? 108) * uiScale + 120 * uiScale)
      )
      return {
        canvasW,
        canvasH,
        outerX,
        outerY,
        outerW,
        outerH,
        frameX,
        frameY,
        frameW,
        frameH,
        headerH,
        sx: crop.normSx * vw,
        sy: crop.normSy * vh,
        sw: crop.normSw * vw,
        sh: crop.normSh * vh,
        vw,
        vh,
        mobileZones: {
          isMobile: true,
          preset,
          topCamRect: null,
          topHookRect: null,
          middleBridgeRect: null,
          tickerRect: null,
          screenRadius: 0,
          isFullBleed: true,
          captionCenterY: captionAnchorY,
        },
      }
    }

    const padX = bgEnabled
      ? Math.max(12 * uiScale, Math.min((settings.padding ?? 20) * uiScale, canvasW * 0.1))
      : 0
    const availW = canvasW - padX * 2
    const tightGap = Math.max(10 * uiScale, Math.min(36 * uiScale, (settings.mobileZoneGap ?? 18) * uiScale))

    // Template 2: STACK — Top Webcam Card + Zero-Gap Tilted Ribbon Bridge + Bottom Screen
    if (preset === 'stack') {
      const bridgeH = Math.round(126 * uiScale)
      const maxScreenH = Math.round(canvasH * 0.44)
      let frameW = availW
      let frameH =
        settings.mobileScreenFraming === 'full-fit'
          ? Math.min(maxScreenH - headerH, Math.round(availW / videoAspect))
          : Math.min(maxScreenH - headerH, Math.max(Math.round(availW / videoAspect), Math.round(canvasH * 0.36)))
      const outerW = frameW
      const outerH = frameH + headerH

      const camPct = Math.max(22, Math.min(40, settings.mobileTopCamHeightPct || 33))
      const camH = hasCam ? Math.round(canvasH * (camPct / 100)) : 0
      const captionSpace = Math.round(118 * uiScale)
      const totalGroupH = camH + (hasCam ? bridgeH - 22 * uiScale : bridgeH) + outerH
      const groupTop = Math.max(
        42 * uiScale,
        Math.round((canvasH - captionSpace - totalGroupH) * 0.5)
      )

      const topCamRect = hasCam
        ? { x: padX, y: groupTop, w: availW, h: camH, radius: 18 * uiScale }
        : null
      const bridgeY = hasCam ? groupTop + camH - 8 * uiScale : groupTop
      const middleBridgeRect = { x: 0, y: bridgeY, w: canvasW, h: bridgeH }
      const outerX = (canvasW - outerW) / 2
      const outerY = bridgeY + bridgeH - 12 * uiScale
      const frameX = outerX
      const frameY = outerY + headerH

      const frameAspect = frameW / Math.max(1, frameH)
      const crop = computeSourceCropNorm(vw, vh, frameAspect, camera, userCrop)
      const captionCenterY = Math.min(canvasH - 84 * uiScale, outerY + outerH + 74 * uiScale)

      return {
        canvasW,
        canvasH,
        outerX,
        outerY,
        outerW,
        outerH,
        frameX,
        frameY,
        frameW,
        frameH,
        headerH,
        sx: crop.normSx * vw,
        sy: crop.normSy * vh,
        sw: crop.normSw * vw,
        sh: crop.normSh * vh,
        vw,
        vh,
        mobileZones: {
          isMobile: true,
          preset,
          topCamRect,
          topHookRect: null,
          middleBridgeRect,
          tickerRect: null,
          screenRadius: bgEnabled ? Math.min(18 * uiScale, settings.borderRadius * uiScale) : 0,
          isFullBleed: false,
          captionCenterY,
        },
      }
    }

    // Templates 1, 4, 5 (Hook Card, Cinematic, Breaking News) — Tightly Anchored Around Screen Clip
    const targetScreenMaxH =
      preset === 'hook-card'
        ? Math.round(canvasH * 0.49)
        : preset === 'cinematic'
        ? Math.round(canvasH * 0.47)
        : Math.round(canvasH * 0.45)

    let frameW = preset === 'cinematic' || preset === 'breaking-news' ? canvasW - 24 * uiScale : availW
    let frameH =
      settings.mobileScreenFraming === 'smart-follow'
        ? Math.min(targetScreenMaxH - headerH, Math.max(Math.round(frameW / videoAspect), Math.round(canvasH * 0.37)))
        : Math.min(targetScreenMaxH - headerH, Math.round(frameW / videoAspect))

    const outerW = frameW
    const outerH = frameH + headerH
    const outerX = (canvasW - outerW) / 2

    const topAreaH =
      preset === 'hook-card'
        ? Math.round(230 * uiScale)
        : preset === 'breaking-news'
        ? Math.round(215 * uiScale)
        : Math.round(170 * uiScale)

    const tickerH = preset === 'breaking-news' ? Math.round(50 * uiScale) : 0
    const bottomCapH = Math.round(175 * uiScale)
    const combinedH = topAreaH + tightGap + outerH + tickerH + tightGap + bottomCapH
    const startY = Math.max(46 * uiScale, Math.round((canvasH - combinedH) * 0.48))

    const topHookRect = {
      x: outerX,
      y: startY,
      w: outerW,
      h: topAreaH,
    }
    const outerY = startY + topAreaH + tightGap
    const frameX = outerX
    const frameY = outerY + headerH
    const tickerRect =
      preset === 'breaking-news'
        ? { x: outerX, y: outerY + outerH, w: outerW, h: tickerH }
        : null

    const captionCenterY = Math.min(
      canvasH - Math.max(90 * uiScale, (settings.captionVerticalOffset ?? 108) * 0.85 * uiScale),
      outerY + outerH + tickerH + tightGap + Math.round(78 * uiScale)
    )

    const frameAspect = frameW / Math.max(1, frameH)
    const crop = computeSourceCropNorm(vw, vh, frameAspect, camera)

    return {
      canvasW,
      canvasH,
      outerX,
      outerY,
      outerW,
      outerH,
      frameX,
      frameY,
      frameW,
      frameH,
      headerH,
      sx: crop.normSx * vw,
      sy: crop.normSy * vh,
      sw: crop.normSw * vw,
      sh: crop.normSh * vh,
      vw,
      vh,
      mobileZones: {
        isMobile: true,
        preset,
        topCamRect: null,
        topHookRect,
        middleBridgeRect: null,
        tickerRect,
        screenRadius: !bgEnabled
          ? 0
          : preset === 'breaking-news'
          ? 6 * uiScale
          : Math.min(18 * uiScale, settings.borderRadius * uiScale),
        isFullBleed: false,
        captionCenterY,
      },
    }
  }

  const pad = bgEnabled
    ? Math.max(0, Math.min(settings.padding * uiScale, Math.min(canvasW, canvasH) * 0.25))
    : 0
  const rawDevFrame = settings.deviceFrame as string | undefined
  const devFrame: DeviceFrameKind =
    rawDevFrame === 'iphone-pro' || rawDevFrame === 'iphone'
      ? 'monitor'
      : ((rawDevFrame as DeviceFrameKind | undefined) ?? 'none')
  const devTopReserve =
    devFrame === 'macbook-pro'
      ? 22 * uiScale
      : devFrame === 'monitor'
      ? 16 * uiScale
      : devFrame === 'studio-glass'
      ? 14 * uiScale
      : 0
  const devBotReserve =
    devFrame === 'macbook-pro'
      ? 44 * uiScale
      : devFrame === 'monitor'
      ? 86 * uiScale
      : devFrame === 'studio-glass'
      ? 14 * uiScale
      : 0
  const devSideReserve =
    devFrame === 'macbook-pro'
      ? Math.max(24 * uiScale, pad * 0.45)
      : devFrame === 'monitor'
      ? Math.max(16 * uiScale, pad * 0.25)
      : devFrame === 'studio-glass'
      ? 14 * uiScale
      : 0

  const availW = Math.max(120, canvasW - pad * 2 - devSideReserve * 2)
  const availH = Math.max(120, canvasH - pad * 2 - devTopReserve - devBotReserve)

  let frameW = availW
  let frameH = Math.max(100, availH - headerH)

  if (
    settings.aspectRatio === '16:9' ||
    settings.aspectRatio === 'auto' ||
    settings.aspectRatio === 'yt-banner' ||
    settings.aspectRatio === 'yt-thumb' ||
    settings.aspectRatio === 'yt-video' ||
    settings.aspectRatio === 'twitter-tweet' ||
    (!bgEnabled && settings.aspectRatio === 'custom')
  ) {
    const videoAspect = croppedVw / Math.max(1, croppedVh)
    const maxVideoH = Math.max(100, availH - headerH)
    const availAspect = availW / maxVideoH
    if (videoAspect > availAspect) {
      frameW = availW
      frameH = availW / videoAspect
    } else {
      frameH = maxVideoH
      frameW = maxVideoH * videoAspect
    }
  }

  const outerW = frameW
  const outerH = frameH + headerH
  const outerX = (canvasW - outerW) / 2
  const outerY =
    devFrame === 'none'
      ? (canvasH - outerH) / 2
      : Math.max(
          pad + devTopReserve,
          (canvasH - (outerH + devTopReserve + devBotReserve)) / 2 + devTopReserve
        )
  const frameX = outerX
  const frameY = outerY + headerH

  const frameAspect = frameW / Math.max(1, frameH)
  const crop = computeSourceCropNorm(vw, vh, frameAspect, camera, userCrop)

  return {
    canvasW,
    canvasH,
    outerX,
    outerY,
    outerW,
    outerH,
    frameX,
    frameY,
    frameW,
    frameH,
    headerH,
    sx: crop.normSx * vw,
    sy: crop.normSy * vh,
    sw: crop.normSw * vw,
    sh: crop.normSh * vh,
    vw,
    vh,
  }
}

function getCursorHotspotOffset(style: CursorStyle, size: number): { hx: number; hy: number } {
  const s = size / 24
  switch (style) {
    case 'touch-dot':
    case 'minimal-dot':
    case 'neon-ring':
    case 'laser-spotlight':
      return { hx: 0, hy: 0 }
    case 'pointing-hand':
      // Exact top center pixel of index fingertip
      return { hx: 0.1 * s, hy: 0.4 * s }
    default:
      // Exact sharp tip vertex for all pointer arrows
      return { hx: 0.5 * s, hy: 0.5 * s }
  }
}

function drawVectorCursorGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  style: CursorStyle,
  alpha: number,
  accentColor: string,
  clickScale = 1,
  tiltRad = 0
) {
  if (alpha <= 0.01) return
  const { hx, hy } = getCursorHotspotOffset(style, size)
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.translate(x, y)
  if (Math.abs(tiltRad) > 0.0005) {
    ctx.rotate(tiltRad)
  }
  ctx.scale(clickScale, clickScale)
  ctx.translate(-hx, -hy)

  const s = size / 24

  switch (style) {
    case 'hollow-pointer': {
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
      ctx.shadowBlur = 7
      ctx.shadowOffsetX = 1
      ctx.shadowOffsetY = 2.5

      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, 20.5)
      ctx.lineTo(5.6, 15.6)
      ctx.lineTo(14.5, 14.5)
      ctx.closePath()

      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2.0
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }

    case 'white-arrow': {
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
      ctx.shadowBlur = 8
      ctx.shadowOffsetX = 1
      ctx.shadowOffsetY = 2.5

      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, 21)
      ctx.lineTo(5.2, 16)
      ctx.lineTo(9.2, 23.5)
      ctx.lineTo(12.2, 22)
      ctx.lineTo(8.2, 14.6)
      ctx.lineTo(15.2, 14.0)
      ctx.closePath()

      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#09090b'
      ctx.lineWidth = 1.9
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }

    case 'touch-dot':
    case 'minimal-dot': {
      const r = size * 0.42
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)'
      ctx.shadowBlur = 12
      ctx.shadowOffsetY = 3
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = 'rgba(9, 9, 11, 0.7)'
      ctx.lineWidth = Math.max(1.8, size * 0.08)
      ctx.stroke()
      break
    }

    case 'macos-pointer': {
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
      ctx.shadowBlur = 9
      ctx.shadowOffsetX = 1.5
      ctx.shadowOffsetY = 3

      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, 21.5)
      ctx.lineTo(5.5, 16.5)
      ctx.lineTo(9.8, 24.5)
      ctx.lineTo(13.8, 22.7)
      ctx.lineTo(9.4, 14.8)
      ctx.lineTo(16.6, 14.4)
      ctx.closePath()

      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#000000'
      ctx.lineWidth = 2.6
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }

    case 'modern-chevron': {
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.48)'
      ctx.shadowBlur = 8
      ctx.shadowOffsetX = 1
      ctx.shadowOffsetY = 3

      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(6.2, 22)
      ctx.lineTo(9.6, 14.2)
      ctx.lineTo(17.8, 12.6)
      ctx.closePath()

      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#0f172a'
      ctx.lineWidth = 1.8
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }

    case 'pointing-hand': {
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.48)'
      ctx.shadowBlur = 8
      ctx.shadowOffsetX = 1
      ctx.shadowOffsetY = 3

      // Clean white pointer glove anchored at fingertip (0, 0)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(2.4, -0.2, 2.8, 2.2)
      ctx.lineTo(2.8, 8.6)
      ctx.quadraticCurveTo(4.2, 7.6, 5.8, 8.8)
      ctx.lineTo(6.2, 9.6)
      ctx.quadraticCurveTo(7.8, 8.6, 9.4, 9.8)
      ctx.lineTo(9.8, 10.8)
      ctx.quadraticCurveTo(11.4, 10.0, 12.6, 11.4)
      ctx.lineTo(12.6, 17.5)
      ctx.quadraticCurveTo(12.4, 22.0, 7.6, 22.6)
      ctx.lineTo(3.2, 22.6)
      ctx.quadraticCurveTo(-0.8, 22.2, -3.2, 18.2)
      ctx.lineTo(-5.8, 13.6)
      ctx.quadraticCurveTo(-6.6, 11.8, -4.8, 11.2)
      ctx.quadraticCurveTo(-3.4, 10.8, -2.4, 12.6)
      ctx.lineTo(-2.4, 2.2)
      ctx.quadraticCurveTo(-2.2, 0, 0, 0)
      ctx.closePath()

      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#09090b'
      ctx.lineWidth = 1.7
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }

    case 'minimal-geo': {
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
      ctx.shadowBlur = 7
      ctx.shadowOffsetX = 1
      ctx.shadowOffsetY = 2.5

      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(2.8, 19.6)
      ctx.lineTo(7.4, 13.4)
      ctx.lineTo(15.2, 10.8)
      ctx.closePath()

      ctx.fillStyle = '#18181b'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.9
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }

    case 'neon-ring': {
      const r = size * 0.48
      ctx.shadowColor = accentColor
      ctx.shadowBlur = 18
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.strokeStyle = accentColor
      ctx.lineWidth = Math.max(2.5, size * 0.11)
      ctx.stroke()

      ctx.shadowBlur = 0
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      break
    }

    case 'laser-spotlight': {
      const outer = size * 0.95
      const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, outer)
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
      grad.addColorStop(0.28, hexToRgba('#fb7185', 0.8))
      grad.addColorStop(0.6, hexToRgba('#f43f5e', 0.25))
      grad.addColorStop(1, 'rgba(244, 63, 94, 0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(0, 0, outer, 0, Math.PI * 2)
      ctx.fill()
      break
    }

    case 'classic':
    default: {
      // Classic Black Arrow with crisp white outline anchored at tip (0, 0)
      ctx.scale(s, s)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.48)'
      ctx.shadowBlur = 8
      ctx.shadowOffsetX = 1.5
      ctx.shadowOffsetY = 3

      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, 21)
      ctx.lineTo(5.4, 16.2)
      ctx.lineTo(9.4, 24)
      ctx.lineTo(12.6, 22.4)
      ctx.lineTo(8.6, 14.8)
      ctx.lineTo(15.2, 14.2)
      ctx.closePath()

      ctx.fillStyle = '#09090b'
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2.1
      ctx.lineJoin = 'round'
      ctx.stroke()
      break
    }
  }

  ctx.restore()
}

function drawCustomCursorLayer(
  ctx: CanvasRenderingContext2D,
  layout: FrameLayoutInfo,
  settings: EditorSettings,
  cursorSamples: CursorSample[],
  clicks: ClickPoint[],
  timeMs: number,
  durationMs?: number
) {
  if (!settings.customCursorEnabled || cursorSamples.length === 0) return

  const activity = evaluateCursorWithActivity(timeMs, cursorSamples, clicks, {
    loopCursor: settings.cursorLoop,
    durationMs,
  })
  if (!activity.hasData) return

  // Auto-hide smoothly after 2 seconds stationary
  let autoHideAlpha = 1
  if (settings.cursorAutoHide && activity.idleMs > 2000) {
    autoHideAlpha = Math.max(0, 1 - (activity.idleMs - 2000) / 360)
  }
  if (autoHideAlpha <= 0.01) return

  const { frameX, frameY, frameW, frameH, sx, sy, sw, sh, vw, vh } = layout
  const cx = frameX + ((activity.normX * vw - sx) / sw) * frameW
  const cy = frameY + ((activity.normY * vh - sy) / sh) * frameH

  if (cx < frameX - 40 || cx > frameX + frameW + 40 || cy < frameY - 40 || cy > frameY + frameH + 40) {
    return
  }

  // Tactile Cursor Click Animations (Spring Press, Tap Tilt, Pop Pulse)
  let clickScale = 1
  let clickTiltRad = 0
  let clickFlashAlpha = 0
  if (settings.cursorScaleOnClick) {
    const bounceSpeed = Math.max(0.5, Math.min(2.5, settings.cursorBounceSpeed || 1.2))
    const bounceStrength = Math.max(0.05, Math.min(0.55, settings.cursorScaleStrength || 0.25))
    const animStyle: CursorClickAnimStyle = settings.cursorClickAnimStyle || 'spring-press'
    const bounceDurMs = 300 / bounceSpeed

    for (let i = clicks.length - 1; i >= 0; i--) {
      const age = timeMs - clicks[i].ts
      if (age >= 0 && age <= bounceDurMs) {
        const u = age / bounceDurMs
        if (animStyle === 'tap-tilt') {
          // Physical forward tap tilt (-8 to -12 deg scaled by bounceStrength) around cursor hotspot
          const maxKickRad = -((9.5 * (bounceStrength / 0.25) * Math.PI) / 180)
          if (u < 0.22) {
            const p = u / 0.22
            const eased = Math.sin(p * Math.PI * 0.5)
            clickScale = 1 - bounceStrength * 0.65 * eased
            clickTiltRad = maxKickRad * eased
          } else {
            const relU = (u - 0.22) / 0.78
            const damped = Math.exp(-4.0 * relU) * Math.cos(relU * Math.PI * 1.75)
            clickScale = 1 - bounceStrength * 0.65 * damped
            clickTiltRad = maxKickRad * damped
          }
        } else if (animStyle === 'pop-pulse') {
          // Quick press followed by buoyant elastic overshoot pop & tip highlight gleam
          if (u < 0.18) {
            const p = u / 0.18
            clickScale = 1 - bounceStrength * 0.7 * Math.sin(p * Math.PI * 0.5)
            clickFlashAlpha = p * 0.85
          } else {
            const relU = (u - 0.18) / 0.82
            const overshoot =
              Math.exp(-4.2 * relU) * Math.sin(relU * Math.PI * 1.6) * bounceStrength * 0.85
            clickScale = 1 + overshoot
            clickFlashAlpha = Math.max(0, 1 - relU * 1.45) * 0.85
          }
        } else {
          // 'spring-press' (default): inward squish + crisp underdamped spring overshoot + mild -4deg kick
          const maxKickRad = -((4.5 * Math.PI) / 180)
          if (u < 0.22) {
            const pressT = u / 0.22
            const eased = Math.sin(pressT * Math.PI * 0.5)
            clickScale = 1 - bounceStrength * eased
            clickTiltRad = maxKickRad * eased
          } else {
            const relU = (u - 0.22) / 0.78
            const damped = Math.exp(-4.1 * relU) * Math.cos(relU * Math.PI * 1.9)
            clickScale = 1 - bounceStrength * damped
            clickTiltRad = maxKickRad * damped
          }
        }
        break
      }
    }
  }

  const activeStyle: CursorStyle = settings.cursorAlwaysDefault ? 'classic' : settings.cursorStyle

  // Motion blur trail + subtle ±4° dynamic horizontal sweep tilt + tactile click tilt
  const vxPx = ((activity.vxPerSec * vw) / sw) * frameW
  const vyPx = ((activity.vyPerSec * vh) / sh) * frameH
  const speedPx = Math.hypot(vxPx, vyPx)
  const maxTiltRad = (4 * Math.PI) / 180
  const moveTiltRad =
    speedPx > 90 ? Math.max(-1, Math.min(1, vxPx / 2600)) * maxTiltRad : 0
  const tiltRad = moveTiltRad + clickTiltRad

  if (clickFlashAlpha > 0.02) {
    ctx.save()
    const gleamR = settings.cursorSize * 0.55
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, gleamR)
    grad.addColorStop(0, hexToRgba(settings.rippleColor || '#38BDF8', clickFlashAlpha * 0.75))
    grad.addColorStop(1, hexToRgba(settings.rippleColor || '#38BDF8', 0))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(cx, cy, gleamR, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  if (settings.cursorMotionBlur && speedPx > 140) {
    const trailDist = Math.min(48, speedPx * 0.028)
    const ux = vxPx / speedPx
    const uy = vyPx / speedPx
    const steps = 5
    for (let i = steps; i >= 1; i--) {
      const frac = i / steps
      const gx = cx - ux * trailDist * frac
      const gy = cy - uy * trailDist * frac
      const ghostAlpha = autoHideAlpha * 0.16 * (1 - frac * 0.75)
      drawVectorCursorGlyph(
        ctx,
        gx,
        gy,
        settings.cursorSize,
        activeStyle,
        ghostAlpha,
        settings.rippleColor,
        clickScale,
        tiltRad
      )
    }
  }

  drawVectorCursorGlyph(
    ctx,
    cx,
    cy,
    settings.cursorSize,
    activeStyle,
    autoHideAlpha,
    settings.rippleColor,
    clickScale,
    tiltRad
  )
}

function drawKeystrokeHud(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  keystrokes: KeystrokeEvent[],
  timeMs: number
) {
  const HUD_LIFETIME_MS = 1400
  let active: KeystrokeEvent | null = null
  for (let i = keystrokes.length - 1; i >= 0; i--) {
    const k = keystrokes[i]
    if (k.ts <= timeMs && timeMs - k.ts <= HUD_LIFETIME_MS) {
      active = k
      break
    }
  }
  if (!active) return

  const age = timeMs - active.ts
  let alpha = 1
  let slideY = 0
  if (age < 120) {
    const p = age / 120
    alpha = p
    slideY = (1 - p) * 10
  } else if (age > 1050) {
    const p = (age - 1050) / (HUD_LIFETIME_MS - 1050)
    alpha = Math.max(0, 1 - p)
    slideY = p * 6
  }

  const parts = active.keys.split(' + ').filter(Boolean)
  if (parts.length === 0) return

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.font = '600 26px Inter, system-ui, sans-serif'
  ctx.textBaseline = 'middle'

  const chipPadX = 18
  const chipH = 46
  const plusW = 24
  const widths = parts.map((p) => ctx.measureText(p).width + chipPadX * 2)
  const totalChipsW =
    widths.reduce((acc, w) => acc + w, 0) + Math.max(0, parts.length - 1) * plusW
  const outerPadX = 16
  const outerPadY = 12
  const pillW = totalChipsW + outerPadX * 2
  const pillH = chipH + outerPadY * 2
  const pillX = (canvasW - pillW) / 2
  const pillY = canvasH - pillH - 46 + slideY

  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
  ctx.shadowBlur = 28
  ctx.shadowOffsetY = 10
  ctx.fillStyle = 'rgba(13, 13, 20, 0.88)'
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 18)
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = 2
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 18)
  ctx.stroke()

  let curX = pillX + outerPadX
  const centerY = pillY + pillH / 2

  parts.forEach((label, idx) => {
    const w = widths[idx]
    const chipY = pillY + outerPadY

    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
    drawRoundedRectPath(ctx, curX, chipY, w, chipH, 11)
    ctx.fill()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.lineWidth = 1.5
    drawRoundedRectPath(ctx, curX, chipY, w, chipH, 11)
    ctx.stroke()

    ctx.fillStyle = '#f8fafc'
    ctx.textAlign = 'center'
    ctx.fillText(label, curX + w / 2, centerY + 1)

    curX += w
    if (idx < parts.length - 1) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)'
      ctx.textAlign = 'center'
      ctx.fillText('+', curX + plusW / 2, centerY + 1)
      curX += plusW
    }
  })

  ctx.restore()
}

function drawSpeedBadge(
  ctx: CanvasRenderingContext2D,
  frameX: number,
  frameY: number,
  frameW: number,
  speed: number
) {
  if (speed <= 1) return
  const label = `${speed}x >>`

  ctx.save()
  ctx.font = '700 22px "JetBrains Mono", monospace'
  const textW = ctx.measureText(label).width
  const padX = 18
  const pillW = textW + padX * 2
  const pillH = 42
  const x = frameX + frameW - pillW - 22
  const y = frameY + 22

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 18
  ctx.fillStyle = 'rgba(13, 13, 20, 0.84)'
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 21)
  ctx.fill()

  ctx.shadowBlur = 0
  ctx.strokeStyle = 'rgba(129, 140, 248, 0.55)'
  ctx.lineWidth = 2
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 21)
  ctx.stroke()

  ctx.fillStyle = '#a5b4fc'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x + pillW / 2, y + pillH / 2 + 1)
  ctx.restore()
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  settings: EditorSettings
) {
  const text = settings.watermarkText.trim()
  if (!settings.watermarkEnabled || !text) return

  ctx.save()
  ctx.font = '600 22px Inter, system-ui, sans-serif'
  const textW = ctx.measureText(text).width
  const padX = 16
  const pillW = textW + padX * 2
  const pillH = 38
  const margin = 28

  let x = margin
  let y = margin
  switch (settings.watermarkCorner) {
    case 'top-right':
      x = canvasW - pillW - margin
      y = margin
      break
    case 'bottom-left':
      x = margin
      y = canvasH - pillH - margin
      break
    case 'bottom-right':
      x = canvasW - pillW - margin
      y = canvasH - pillH - margin
      break
    case 'top-left':
    default:
      x = margin
      y = margin
      break
  }

  ctx.fillStyle = 'rgba(13, 13, 20, 0.68)'
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 12)
  ctx.fill()

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
  ctx.lineWidth = 1.5
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 12)
  ctx.stroke()

  ctx.fillStyle = 'rgba(248, 250, 252, 0.88)'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + pillW / 2, y + pillH / 2 + 1)
  ctx.restore()
}

export type SelectedOverlayRef =
  | { kind: 'blur' | 'spotlight' | 'callout' | 'live' | 'fullcam'; id: string }
  | null
export type OverlayDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'tail' | 'tip'

export interface OverlayCanvasBox {
  left: number
  top: number
  right: number
  bottom: number
  cx: number
  cy: number
  isArrow?: boolean
  tailX?: number
  tailY?: number
  tipX?: number
  tipY?: number
}

function normPtToCanvas(
  normX: number,
  normY: number,
  layout: FrameLayoutInfo
): { x: number; y: number } {
  const { frameX, frameY, frameW, frameH, sx, sy, sw, sh, vw, vh } = layout
  return {
    x: frameX + ((normX * vw - sx) / sw) * frameW,
    y: frameY + ((normY * vh - sy) / sh) * frameH,
  }
}

export function getOverlayCanvasBox(
  kind: 'blur' | 'spotlight' | 'callout' | 'live',
  item: BlurRegion | SpotlightRegion | CanvasCallout | LiveAnnotation,
  layout: FrameLayoutInfo,
  uiScale: number
): OverlayCanvasBox {
  const { frameX, frameY, frameW, frameH, sx, sy, sw, sh, vw, vh } = layout
  if (kind === 'blur' || kind === 'spotlight') {
    const b = item as BlurRegion | SpotlightRegion
    const left = frameX + ((b.normX * vw - sx) / sw) * frameW
    const top = frameY + ((b.normY * vh - sy) / sh) * frameH
    const w = ((b.normW * vw) / sw) * frameW
    const h = ((b.normH * vh) / sh) * frameH
    return {
      left,
      top,
      right: left + w,
      bottom: top + h,
      cx: left + w / 2,
      cy: top + h / 2,
    }
  }

  if (kind === 'callout') {
    const c = item as CanvasCallout
    const scaleMul = Math.max(0.45, Math.min(2.8, c.scale ?? 1))
    const tip = normPtToCanvas(c.normX, c.normY, layout)
    if (c.kind === 'arrow') {
      const tail = normPtToCanvas(
        c.tailNormX ?? Math.max(0.04, c.normX - 0.1),
        c.tailNormY ?? Math.max(0.04, c.normY - 0.1),
        layout
      )
      const pad = 16 * uiScale
      const left = Math.min(tail.x, tip.x) - pad
      const top = Math.min(tail.y, tip.y) - pad
      const right = Math.max(tail.x, tip.x) + pad
      const bottom = Math.max(tail.y, tip.y) + pad
      return {
        left,
        top,
        right,
        bottom,
        cx: (left + right) / 2,
        cy: (top + bottom) / 2,
        isArrow: true,
        tailX: tail.x,
        tailY: tail.y,
        tipX: tip.x,
        tipY: tip.y,
      }
    }
    if (c.kind === 'ring') {
      const r = 42 * uiScale * scaleMul
      return {
        left: tip.x - r,
        top: tip.y - r,
        right: tip.x + r,
        bottom: tip.y + r,
        cx: tip.x,
        cy: tip.y,
      }
    }
    // badge
    const labelLen = Math.max(4, (c.text || 'Highlight').length)
    const halfW = Math.max(52, labelLen * 6.8 + 20) * uiScale * scaleMul
    const halfH = 26 * uiScale * scaleMul
    return {
      left: tip.x - halfW,
      top: tip.y - 24 * uiScale * scaleMul - halfH,
      right: tip.x + halfW,
      bottom: tip.y + 12 * uiScale * scaleMul,
      cx: tip.x,
      cy: tip.y,
    }
  }

  const a = item as LiveAnnotation
  if (a.tool === 'arrow') {
    const tip = normPtToCanvas(a.normX, a.normY, layout)
    const tail = normPtToCanvas(
      a.tailNormX ?? Math.max(0.04, a.normX - 0.1),
      a.tailNormY ?? Math.max(0.04, a.normY - 0.1),
      layout
    )
    const pad = 16 * uiScale
    const left = Math.min(tail.x, tip.x) - pad
    const top = Math.min(tail.y, tip.y) - pad
    const right = Math.max(tail.x, tip.x) + pad
    const bottom = Math.max(tail.y, tip.y) + pad
    return {
      left,
      top,
      right,
      bottom,
      cx: (left + right) / 2,
      cy: (top + bottom) / 2,
      isArrow: true,
      tailX: tail.x,
      tailY: tail.y,
      tipX: tip.x,
      tipY: tip.y,
    }
  }
  if (a.tool === 'step') {
    const center = normPtToCanvas(a.normX, a.normY, layout)
    const r = Math.max(18, a.strokeWidth * 2.5) * uiScale * (frameW / 1280)
    const boxR = Math.max(22 * uiScale, r * 1.4)
    return {
      left: center.x - boxR,
      top: center.y - boxR,
      right: center.x + boxR,
      bottom: center.y + boxR,
      cx: center.x,
      cy: center.y,
    }
  }
  const center = normPtToCanvas(a.normX, a.normY, layout)
  const w = Math.max(28 * uiScale, ((a.normW * vw) / sw) * frameW)
  const h = Math.max(28 * uiScale, ((a.normH * vh) / sh) * frameH)
  return {
    left: center.x - w / 2,
    top: center.y - h / 2,
    right: center.x + w / 2,
    bottom: center.y + h / 2,
    cx: center.x,
    cy: center.y,
  }
}

export function hitTestOverlaysInCanvas(
  canvasX: number,
  canvasY: number,
  timeMs: number,
  durationMs: number,
  layout: FrameLayoutInfo,
  blurRegions: BlurRegion[],
  callouts: CanvasCallout[],
  liveAnnotations: LiveAnnotation[],
  selectedOverlay: SelectedOverlayRef,
  uiScale = 1,
  spotlightRegions: SpotlightRegion[] = []
): { ref: NonNullable<SelectedOverlayRef>; mode: OverlayDragMode } | null {

  // Check selected overlay resize / arrow endpoint handles first
  if (selectedOverlay && selectedOverlay.kind !== 'fullcam') {
    let selItem: BlurRegion | SpotlightRegion | CanvasCallout | LiveAnnotation | undefined
    if (selectedOverlay.kind === 'blur') {
      selItem = blurRegions.find((b) => b.id === selectedOverlay.id && timeMs >= b.startMs && timeMs <= b.endMs)
    } else if (selectedOverlay.kind === 'spotlight') {
      selItem = spotlightRegions.find(
        (s) => s.id === selectedOverlay.id && timeMs >= s.startMs && timeMs <= s.endMs
      )
    } else if (selectedOverlay.kind === 'callout') {
      selItem = callouts.find((c) => c.id === selectedOverlay.id && timeMs >= c.startMs && timeMs <= c.endMs)
    } else {
      selItem = liveAnnotations.find((a) => {
        const end = a.endTime ?? Math.max(durationMs, a.startTime + 3000)
        return a.id === selectedOverlay.id && timeMs >= a.startTime && timeMs <= end
      })
    }
    if (selItem) {
      const box = getOverlayCanvasBox(selectedOverlay.kind, selItem, layout, uiScale)
      const hitR = 14
      if (box.isArrow && box.tailX !== undefined && box.tailY !== undefined && box.tipX !== undefined && box.tipY !== undefined) {
        if (Math.hypot(canvasX - box.tipX, canvasY - box.tipY) <= hitR) {
          return { ref: selectedOverlay, mode: 'tip' }
        }
        if (Math.hypot(canvasX - box.tailX, canvasY - box.tailY) <= hitR) {
          return { ref: selectedOverlay, mode: 'tail' }
        }
      } else {
        const corners: Array<{ mode: OverlayDragMode; x: number; y: number }> = [
          { mode: 'nw', x: box.left, y: box.top },
          { mode: 'ne', x: box.right, y: box.top },
          { mode: 'sw', x: box.left, y: box.bottom },
          { mode: 'se', x: box.right, y: box.bottom },
        ]
        for (const c of corners) {
          if (Math.hypot(canvasX - c.x, canvasY - c.y) <= hitR) {
            return { ref: selectedOverlay, mode: c.mode }
          }
        }
      }
    }
  }

  // Hit-test topmost active overlays first: live -> callouts -> spotlight -> blur
  for (let i = liveAnnotations.length - 1; i >= 0; i--) {
    const a = liveAnnotations[i]
    const end = a.endTime ?? Math.max(durationMs, a.startTime + 3000)
    if (timeMs < a.startTime || timeMs > end) continue
    const box = getOverlayCanvasBox('live', a, layout, uiScale)
    if (
      canvasX >= box.left - 8 &&
      canvasX <= box.right + 8 &&
      canvasY >= box.top - 8 &&
      canvasY <= box.bottom + 8
    ) {
      return { ref: { kind: 'live', id: a.id }, mode: 'move' }
    }
  }

  for (let i = callouts.length - 1; i >= 0; i--) {
    const c = callouts[i]
    if (timeMs < c.startMs || timeMs > c.endMs) continue
    const box = getOverlayCanvasBox('callout', c, layout, uiScale)
    if (
      canvasX >= box.left - 8 &&
      canvasX <= box.right + 8 &&
      canvasY >= box.top - 8 &&
      canvasY <= box.bottom + 8
    ) {
      return { ref: { kind: 'callout', id: c.id }, mode: 'move' }
    }
  }

  for (let i = spotlightRegions.length - 1; i >= 0; i--) {
    const sp = spotlightRegions[i]
    if (timeMs < sp.startMs || timeMs > sp.endMs) continue
    const box = getOverlayCanvasBox('spotlight', sp, layout, uiScale)
    if (
      canvasX >= box.left - 6 &&
      canvasX <= box.right + 6 &&
      canvasY >= box.top - 6 &&
      canvasY <= box.bottom + 6
    ) {
      return { ref: { kind: 'spotlight', id: sp.id }, mode: 'move' }
    }
  }

  for (let i = blurRegions.length - 1; i >= 0; i--) {
    const b = blurRegions[i]
    if (timeMs < b.startMs || timeMs > b.endMs) continue
    const box = getOverlayCanvasBox('blur', b, layout, uiScale)
    if (
      canvasX >= box.left - 6 &&
      canvasX <= box.right + 6 &&
      canvasY >= box.top - 6 &&
      canvasY <= box.bottom + 6
    ) {
      return { ref: { kind: 'blur', id: b.id }, mode: 'move' }
    }
  }

  return null
}

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D
  video: HTMLVideoElement
  camVideo: HTMLVideoElement | null
  camera: CameraState
  settings: EditorSettings
  customBgImage: HTMLImageElement | null
  timeMs: number
  overlayTimeMs?: number
  clicks: ClickPoint[]
  cursorSamples?: CursorSample[]
  keystrokes?: KeystrokeEvent[]
  blurRegions?: BlurRegion[]
  draftBlurRect?: { normX: number; normY: number; normW: number; normH: number } | null
  showBlurGuides?: boolean
  spotlightRegions?: SpotlightRegion[]
  draftSpotlightRect?: { normX: number; normY: number; normW: number; normH: number } | null
  callouts?: CanvasCallout[]
  draftCallout?: Omit<CanvasCallout, 'id' | 'startMs' | 'endMs'> | null
  liveAnnotations?: LiveAnnotation[]
  selectedOverlay?: SelectedOverlayRef
  captions?: CaptionSegment[]
  showMobileSafeZone?: boolean
  playbackSpeed?: number
  tilt?: { pitch: number; yaw: number }
  webcamCenterPx: { x: number; y: number }
  webcamCenterNorm?: { x: number; y: number }
  fullCamSegments?: FullCamSegment[]
  outputDims?: { width: number; height: number }
  audioEnergy?: number
  durationMs?: number
}

function drawSingleCallout(
  ctx: CanvasRenderingContext2D,
  callout: Omit<CanvasCallout, 'id' | 'startMs' | 'endMs'>,
  layout: FrameLayoutInfo,
  uiScale: number,
  alpha: number,
  popScale: number,
  timeMs: number
) {
  if (alpha <= 0.01) return
  const { frameX, frameY, frameW, frameH, sx, sy, sw, sh, vw, vh } = layout
  const cx = frameX + ((callout.normX * vw - sx) / sw) * frameW
  const cy = frameY + ((callout.normY * vh - sy) / sh) * frameH
  const color = callout.color || '#38bdf8'
  const scaleMul = Math.max(0.45, Math.min(2.8, callout.scale ?? 1))

  ctx.save()
  ctx.globalAlpha = alpha

  if (callout.kind === 'ring') {
    const pulse = 1 + 0.08 * Math.sin(timeMs * 0.008)
    const r = 34 * uiScale * scaleMul * popScale * pulse

    // Soft ambient glow halo
    ctx.save()
    ctx.shadowColor = color
    ctx.shadowBlur = 24 * uiScale
    ctx.strokeStyle = color
    ctx.lineWidth = 4 * uiScale * Math.pow(scaleMul, 0.45)
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)'
    ctx.lineWidth = 1.6 * uiScale * Math.pow(scaleMul, 0.45)
    ctx.beginPath()
    ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2)
    ctx.stroke()

    if (callout.text?.trim()) {
      drawCalloutTextPill(
        ctx,
        cx,
        cy + r + 24 * uiScale,
        callout.text.trim(),
        color,
        uiScale * Math.max(0.75, Math.min(1.5, scaleMul))
      )
    }
  } else if (callout.kind === 'arrow') {
    const tailNormX = callout.tailNormX ?? Math.max(0.04, callout.normX - 0.1)
    const tailNormY = callout.tailNormY ?? Math.max(0.04, callout.normY - 0.1)
    const rawTx = frameX + ((tailNormX * vw - sx) / sw) * frameW
    const rawTy = frameY + ((tailNormY * vh - sy) / sh) * frameH

    // Smoothly grow arrow from tail to tip on entry
    const dx = cx - rawTx
    const dy = cy - rawTy
    const len = Math.hypot(dx, dy)
    if (len >= 6 * uiScale) {
      const tipX = rawTx + dx * popScale
      const tipY = rawTy + dy * popScale
      const angle = Math.atan2(dy, dx)
      const headLen = Math.min(26 * uiScale * scaleMul, len * 0.38)

      ctx.save()
      ctx.shadowColor = color
      ctx.shadowBlur = 20 * uiScale
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = 5 * uiScale * scaleMul
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'

      const shaftEndX = tipX - Math.cos(angle) * (headLen * 0.65)
      const shaftEndY = tipY - Math.sin(angle) * (headLen * 0.65)
      ctx.beginPath()
      ctx.moveTo(rawTx, rawTy)
      ctx.lineTo(shaftEndX, shaftEndY)
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(
        tipX - headLen * Math.cos(angle - Math.PI / 6),
        tipY - headLen * Math.sin(angle - Math.PI / 6)
      )
      ctx.lineTo(
        tipX - headLen * Math.cos(angle + Math.PI / 6),
        tipY - headLen * Math.sin(angle + Math.PI / 6)
      )
      ctx.closePath()
      ctx.fill()
      ctx.restore()

      if (callout.text?.trim()) {
        drawCalloutTextPill(
          ctx,
          rawTx,
          rawTy - 22 * uiScale,
          callout.text.trim(),
          color,
          uiScale * Math.max(0.75, Math.min(1.5, scaleMul))
        )
      }
    }
  } else {
    // Glowing Text Badge anchored cleanly at (cx, cy)
    const label = callout.text?.trim() || 'Highlight'
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(popScale, popScale)
    drawCalloutTextPill(ctx, 0, -24 * uiScale * scaleMul, label, color, uiScale * scaleMul)

    // Anchor beacon dot
    ctx.shadowColor = color
    ctx.shadowBlur = 14 * uiScale
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(0, 0, 5.5 * uiScale * Math.pow(scaleMul, 0.5), 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2 * uiScale
    ctx.stroke()
    ctx.restore()
  }

  ctx.restore()
}

function drawSingleLiveAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: LiveAnnotation,
  layout: FrameLayoutInfo,
  uiScale: number,
  alpha: number
) {
  if (alpha <= 0.01) return
  const { frameX, frameY, frameW, frameH, sx, sy, sw, sh, vw, vh } = layout
  const zoomScale = vw / Math.max(1, sw)
  const strokePx = Math.max(2, ann.strokeWidth * uiScale * (frameW / 1280) * Math.min(1.6, Math.sqrt(zoomScale)))

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (ann.tool === 'pen' || ann.tool === 'highlighter') {
    const pts = ann.points ?? []
    if (pts.length === 0) {
      ctx.restore()
      return
    }
    const mapped = pts.map((p) => normPtToCanvas(p.normX, p.normY, layout))
    const buildPath = () => {
      ctx.beginPath()
      if (mapped.length === 1) {
        ctx.arc(mapped[0].x, mapped[0].y, strokePx * 0.45, 0, Math.PI * 2)
        return
      }
      ctx.moveTo(mapped[0].x, mapped[0].y)
      for (let i = 1; i < mapped.length - 1; i++) {
        const mx = (mapped[i].x + mapped[i + 1].x) * 0.5
        const my = (mapped[i].y + mapped[i + 1].y) * 0.5
        ctx.quadraticCurveTo(mapped[i].x, mapped[i].y, mx, my)
      }
      const last = mapped[mapped.length - 1]
      ctx.lineTo(last.x, last.y)
    }

    if (ann.tool === 'highlighter') {
      ctx.globalAlpha = alpha * 0.42
      buildPath()
      ctx.strokeStyle = ann.color
      ctx.lineWidth = strokePx * 3.1
      ctx.stroke()
    } else {
      buildPath()
      ctx.shadowColor = ann.color
      ctx.shadowBlur = 16 * uiScale
      ctx.strokeStyle = ann.color
      ctx.lineWidth = strokePx
      ctx.stroke()

      buildPath()
      ctx.shadowBlur = 5 * uiScale
      ctx.strokeStyle = '#FFFFFF'
      ctx.lineWidth = Math.max(1.6, strokePx * 0.34)
      ctx.stroke()
    }
  } else if (ann.tool === 'circle') {
    const c = normPtToCanvas(ann.normX, ann.normY, layout)
    const rx = Math.max(10, ((ann.normW * vw) / sw) * frameW * 0.5)
    const ry = Math.max(10, ((ann.normH * vh) / sh) * frameH * 0.5)
    ctx.shadowColor = ann.color
    ctx.shadowBlur = 16 * uiScale
    ctx.strokeStyle = ann.color
    ctx.lineWidth = strokePx
    ctx.beginPath()
    ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2)
    ctx.stroke()
  } else if (ann.tool === 'box') {
    const c = normPtToCanvas(ann.normX, ann.normY, layout)
    const w = Math.max(18, ((ann.normW * vw) / sw) * frameW)
    const h = Math.max(18, ((ann.normH * vh) / sh) * frameH)
    ctx.shadowColor = ann.color
    ctx.shadowBlur = 14 * uiScale
    ctx.fillStyle = `${ann.color}18`
    drawRoundedRectPath(ctx, c.x - w / 2, c.y - h / 2, w, h, 10 * uiScale)
    ctx.fill()
    ctx.strokeStyle = ann.color
    ctx.lineWidth = strokePx
    ctx.stroke()
  } else if (ann.tool === 'arrow') {
    const tail = normPtToCanvas(
      ann.tailNormX ?? Math.max(0.04, ann.normX - 0.1),
      ann.tailNormY ?? Math.max(0.04, ann.normY - 0.1),
      layout
    )
    const tip = normPtToCanvas(ann.normX, ann.normY, layout)
    const dx = tip.x - tail.x
    const dy = tip.y - tail.y
    const len = Math.hypot(dx, dy)
    if (len >= 6 * uiScale) {
      const angle = Math.atan2(dy, dx)
      const headLen = Math.min(28 * uiScale, Math.max(14 * uiScale, len * 0.28))
      ctx.shadowColor = ann.color
      ctx.shadowBlur = 16 * uiScale
      ctx.strokeStyle = ann.color
      ctx.fillStyle = ann.color
      ctx.lineWidth = strokePx
      ctx.beginPath()
      ctx.moveTo(tail.x, tail.y)
      ctx.lineTo(
        tip.x - Math.cos(angle) * headLen * 0.65,
        tip.y - Math.sin(angle) * headLen * 0.65
      )
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(tip.x, tip.y)
      ctx.lineTo(
        tip.x - headLen * Math.cos(angle - Math.PI / 6),
        tip.y - headLen * Math.sin(angle - Math.PI / 6)
      )
      ctx.lineTo(
        tip.x - headLen * Math.cos(angle + Math.PI / 6),
        tip.y - headLen * Math.sin(angle + Math.PI / 6)
      )
      ctx.closePath()
      ctx.fill()
    }
  } else if (ann.tool === 'step') {
    const c = normPtToCanvas(ann.normX, ann.normY, layout)
    const r = Math.max(15 * uiScale, ann.strokeWidth * 2.3 * uiScale * (frameW / 1280))
    ctx.shadowColor = ann.color
    ctx.shadowBlur = 16 * uiScale
    ctx.fillStyle = ann.color
    ctx.beginPath()
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#0D0D0F'
    ctx.lineWidth = 2.4 * uiScale
    ctx.stroke()
    ctx.fillStyle =
      ann.color.toUpperCase() === '#FFFFFF' || ann.color.toUpperCase() === '#FFD60A'
        ? '#0D0D0F'
        : '#FFFFFF'
    ctx.font = `700 ${Math.round(r * 1.05)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(ann.stepNumber ?? 1), c.x, c.y + 0.5)
  }

  ctx.restore()
}

function drawEditorSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  selectedOverlay: NonNullable<SelectedOverlayRef>,
  layout: FrameLayoutInfo,
  uiScale: number,
  timeMs: number,
  durationMs: number,
  blurRegions: BlurRegion[],
  callouts: CanvasCallout[],
  liveAnnotations: LiveAnnotation[],
  spotlightRegions: SpotlightRegion[] = []
) {
  if (selectedOverlay.kind === 'fullcam') return
  let item: BlurRegion | SpotlightRegion | CanvasCallout | LiveAnnotation | undefined
  if (selectedOverlay.kind === 'blur') {
    item = blurRegions.find(
      (b) => b.id === selectedOverlay.id && timeMs >= b.startMs && timeMs <= b.endMs
    )
  } else if (selectedOverlay.kind === 'spotlight') {
    item = spotlightRegions.find(
      (s) => s.id === selectedOverlay.id && timeMs >= s.startMs && timeMs <= s.endMs
    )
  } else if (selectedOverlay.kind === 'callout') {
    item = callouts.find(
      (c) => c.id === selectedOverlay.id && timeMs >= c.startMs && timeMs <= c.endMs
    )
  } else {
    item = liveAnnotations.find((a) => {
      const end = a.endTime ?? Math.max(durationMs, a.startTime + 3000)
      return a.id === selectedOverlay.id && timeMs >= a.startTime && timeMs <= end
    })
  }
  if (!item) return

  const box = getOverlayCanvasBox(selectedOverlay.kind, item, layout, uiScale)
  const handleR = 6 * uiScale

  ctx.save()
  ctx.strokeStyle = '#2580FF'
  ctx.lineWidth = 2 * uiScale
  ctx.setLineDash([6 * uiScale, 4 * uiScale])
  ctx.strokeRect(box.left, box.top, Math.max(8, box.right - box.left), Math.max(8, box.bottom - box.top))
  ctx.setLineDash([])

  const drawHandle = (hx: number, hy: number, accent = '#FFFFFF') => {
    ctx.fillStyle = accent
    ctx.strokeStyle = '#2580FF'
    ctx.lineWidth = 2.2 * uiScale
    ctx.beginPath()
    ctx.arc(hx, hy, handleR, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  if (
    box.isArrow &&
    box.tailX !== undefined &&
    box.tailY !== undefined &&
    box.tipX !== undefined &&
    box.tipY !== undefined
  ) {
    drawHandle(box.tailX, box.tailY, '#FFFFFF')
    drawHandle(box.tipX, box.tipY, '#2580FF')
  } else {
    drawHandle(box.left, box.top)
    drawHandle(box.right, box.top)
    drawHandle(box.left, box.bottom)
    drawHandle(box.right, box.bottom)
  }

  ctx.restore()
}

function drawCalloutTextPill(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  text: string,
  accentColor: string,
  uiScale: number
) {
  ctx.save()
  ctx.font = `600 ${Math.round(20 * uiScale)}px Inter, system-ui, sans-serif`
  const padX = 16 * uiScale
  const pillH = 38 * uiScale
  const pillW = Math.max(70 * uiScale, ctx.measureText(text).width + padX * 2)
  const x = centerX - pillW / 2
  const y = centerY - pillH / 2

  ctx.shadowColor = accentColor
  ctx.shadowBlur = 18 * uiScale
  ctx.fillStyle = 'rgba(11, 13, 24, 0.92)'
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 12 * uiScale)
  ctx.fill()

  ctx.shadowBlur = 0
  ctx.strokeStyle = accentColor
  ctx.lineWidth = 2 * uiScale
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 12 * uiScale)
  ctx.stroke()

  ctx.fillStyle = '#f8fafc'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, centerX, centerY + 1 * uiScale)
  ctx.restore()
}

function drawMobileHookStoryHeader(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  text: string,
  highlightHex: string,
  uiScale: number
) {
  const raw = text.trim() || 'Watch how fast *this workflow* really is'
  // Parse *emphasis* spans into styled tokens
  const tokens: Array<{ word: string; highlighted: boolean }> = []
  let inStar = false
  for (const part of raw.split(/(\*)/)) {
    if (part === '*') {
      inStar = !inStar
      continue
    }
    for (const w of part.split(/\s+/).filter(Boolean)) {
      tokens.push({ word: w, highlighted: inStar })
    }
  }
  if (tokens.length === 0) return

  ctx.save()
  const fontSize = Math.round(48 * uiScale)
  ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const maxLineW = rect.w * 0.94
  const spaceW = Math.max(10 * uiScale, fontSize * 0.28)
  const lines: Array<Array<{ word: string; highlighted: boolean; width: number }>> = [[]]
  let curW = 0

  for (const tok of tokens) {
    const ww = ctx.measureText(tok.word).width
    const addW = lines[lines.length - 1].length === 0 ? ww : spaceW + ww
    if (lines[lines.length - 1].length > 0 && curW + addW > maxLineW) {
      lines.push([{ ...tok, width: ww }])
      curW = ww
    } else {
      lines[lines.length - 1].push({ ...tok, width: ww })
      curW += addW
    }
  }

  const lineH = fontSize * 1.24
  const totalH = lines.length * lineH
  // Anchor snugly right above bottom of topHookRect so it sits right above the video
  const firstLineY = rect.y + rect.h - totalH + lineH * 0.5 - 6 * uiScale

  lines.forEach((ln, li) => {
    const rowW = ln.reduce((a, b) => a + b.width, 0) + Math.max(0, ln.length - 1) * spaceW
    let cx = rect.x + (rect.w - rowW) / 2
    const cy = Math.max(rect.y + lineH * 0.5, firstLineY + li * lineH)
    for (const item of ln) {
      ctx.fillStyle = item.highlighted ? highlightHex || '#EF4444' : '#FFFFFF'
      ctx.shadowColor = 'rgba(0, 0, 0, 0.7)'
      ctx.shadowBlur = 10 * uiScale
      ctx.fillText(item.word, cx, cy)
      cx += item.width + spaceW
    }
  })
  ctx.restore()
}

function drawMobileStackBridge(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  headline: string,
  accentColor: string,
  uiScale: number
) {
  const clean = (headline.trim() || 'WAIT FOR THE RESULT').toUpperCase()
  const accent = accentColor || '#FACC15'

  ctx.save()
  const midY = rect.y + rect.h * 0.5

  // Full-width vibrant accent line running cleanly behind the middle ribbon
  ctx.fillStyle = accent
  ctx.fillRect(rect.x, midY - 4 * uiScale, rect.w, 8 * uiScale)

  // Split headline into up to 2 bold stacked white ribbon strips
  const words = clean.split(/\s+/).filter(Boolean)
  const midIdx = words.length >= 4 ? Math.ceil(words.length / 2) : words.length
  const strips =
    words.length >= 4
      ? [words.slice(0, midIdx).join(' '), words.slice(midIdx).join(' ')]
      : [words.join(' ')]

  const fontSize = Math.round(40 * uiScale)
  ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.translate(rect.x + rect.w * 0.5, midY)
  ctx.rotate((-2 * Math.PI) / 180)

  const stripH = 54 * uiScale
  const stripGap = 6 * uiScale
  const totalH = strips.length * stripH + (strips.length - 1) * stripGap

  strips.forEach((line, i) => {
    const tw = ctx.measureText(line).width
    const boxW = Math.min(rect.w * 0.9, tw + 42 * uiScale)
    const by = -totalH / 2 + i * (stripH + stripGap)
    const bx = -boxW / 2

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
    ctx.shadowBlur = 16 * uiScale
    ctx.fillStyle = '#FFFFFF'
    drawRoundedRectPath(ctx, bx, by, boxW, stripH, 8 * uiScale)
    ctx.fill()

    ctx.shadowBlur = 0
    ctx.fillStyle = '#09090B'
    ctx.fillText(line, 0, by + stripH * 0.52, boxW - 20 * uiScale)
  })

  ctx.restore()
}

function drawMobileCinematicBackdrop(
  ctx: CanvasRenderingContext2D,
  videoSource: CanvasImageSource | null,
  vw: number,
  vh: number,
  canvasW: number,
  canvasH: number,
  blurPx: number
) {
  ctx.save()
  ctx.fillStyle = '#060608'
  ctx.fillRect(0, 0, canvasW, canvasH)
  if (videoSource && vw > 0 && vh > 0) {
    const scale = Math.max(canvasW / vw, canvasH / vh) * 1.08
    const dw = vw * scale
    const dh = vh * scale
    const dx = (canvasW - dw) / 2
    const dy = (canvasH - dh) / 2
    ctx.filter = `blur(${Math.max(8, blurPx)}px) brightness(0.45) saturate(1.15)`
    ctx.drawImage(videoSource, dx, dy, dw, dh)
    ctx.filter = 'none'
  }
  const vig = ctx.createLinearGradient(0, 0, 0, canvasH)
  vig.addColorStop(0, 'rgba(5, 5, 8, 0.72)')
  vig.addColorStop(0.28, 'rgba(5, 5, 8, 0.18)')
  vig.addColorStop(0.72, 'rgba(5, 5, 8, 0.22)')
  vig.addColorStop(1, 'rgba(5, 5, 8, 0.85)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, canvasW, canvasH)
  ctx.restore()
}

function drawMobileCinematicHeader(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  kicker: string,
  title: string,
  uiScale: number
) {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const cleanKicker = (kicker.trim() || 'CHAPTER 1 · DEMO').toUpperCase()
  const cleanTitle = title.trim() || 'Built For Speed & Clarity'

  const bottomY = rect.y + rect.h
  const titleY = bottomY - 34 * uiScale
  const kickerY = titleY - 52 * uiScale

  // Tracked uppercase kicker
  const kickerFont = Math.round(20 * uiScale)
  ctx.font = `600 ${kickerFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.64)'
  const spaced = cleanKicker.split('').join(' ')
  ctx.fillText(spaced, rect.x + rect.w / 2, kickerY, rect.w * 0.92)

  // Clean centered white title
  const titleFont = Math.round(44 * uiScale)
  ctx.font = `700 ${titleFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillStyle = '#FFFFFF'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)'
  ctx.shadowBlur = 14 * uiScale
  ctx.fillText(cleanTitle, rect.x + rect.w / 2, titleY, rect.w * 0.94)
  ctx.restore()
}

function drawMobileBreakingNewsHeader(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  badgeText: string,
  headline: string,
  uiScale: number
) {
  const badge = (badgeText.trim() || 'BREAKING').toUpperCase()
  const title = (headline.trim() || 'NEW WORKFLOW LAUNCHED TODAY').toUpperCase()

  ctx.save()
  const leftX = rect.x + 6 * uiScale
  const headlineFont = Math.round(42 * uiScale)
  ctx.font = `900 ${headlineFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  // Wrap headline to max 2 lines cleanly
  const maxW = rect.w - 16 * uiScale
  const words = title.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (line && ctx.measureText(test).width > maxW) {
      lines.push(line)
      line = w
    } else {
      line = test
    }
  }
  if (line) lines.push(line)
  const clampedLines = lines.slice(0, 2)
  const lineH = headlineFont * 1.15
  const headlineStartY = rect.y + rect.h - clampedLines.length * lineH + lineH * 0.5 - 4 * uiScale

  // Red BREAKING pill + LIVE indicator directly above headline
  const badgeY = headlineStartY - lineH * 0.5 - 42 * uiScale
  const badgeFont = Math.round(20 * uiScale)
  ctx.font = `900 ${badgeFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  const badgeW = Math.max(120 * uiScale, ctx.measureText(badge).width + 32 * uiScale)
  const badgeH = 34 * uiScale

  ctx.fillStyle = '#EF4444'
  drawRoundedRectPath(ctx, leftX, badgeY, badgeW, badgeH, 6 * uiScale)
  ctx.fill()

  ctx.fillStyle = '#FFFFFF'
  ctx.textAlign = 'center'
  ctx.fillText(badge, leftX + badgeW / 2, badgeY + badgeH / 2 + 1 * uiScale)

  // Subtle LIVE dot + label
  const liveX = leftX + badgeW + 18 * uiScale
  ctx.fillStyle = '#EF4444'
  ctx.beginPath()
  ctx.arc(liveX, badgeY + badgeH / 2, 5.5 * uiScale, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
  ctx.textAlign = 'left'
  ctx.font = `700 ${Math.round(18 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillText('LIVE', liveX + 14 * uiScale, badgeY + badgeH / 2 + 0.5 * uiScale)

  // Left-aligned uppercase headline
  ctx.font = `900 ${headlineFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`
  ctx.fillStyle = '#FFFFFF'
  clampedLines.forEach((ln, idx) => {
    ctx.fillText(ln, leftX, headlineStartY + idx * lineH, maxW)
  })
  ctx.restore()
}

function drawMobileBreakingNewsTicker(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  tickerText: string,
  timeMs: number,
  uiScale: number
) {
  const clean = (
    tickerText.trim() || 'LIVE DEMO IN PROGRESS  •  WATCH EVERY STEP  •  ZERO EXTRA SETUP  •  '
  ).toUpperCase()
  const unitText = clean.endsWith('•') ? `${clean}   ` : `${clean}  •  `

  ctx.save()
  ctx.fillStyle = '#111116'
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)

  // Crisp red top accent line
  ctx.fillStyle = '#EF4444'
  ctx.fillRect(rect.x, rect.y, rect.w, 4 * uiScale)

  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.w, rect.h)
  ctx.clip()

  ctx.font = `800 ${Math.round(21 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillStyle = '#F8FAFC'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const unitW = Math.max(120, ctx.measureText(unitText).width)
  const scrollOffset = ((timeMs / 1000) * 140 * uiScale) % unitW
  let drawX = rect.x - scrollOffset
  const cy = rect.y + rect.h * 0.53
  while (drawX < rect.x + rect.w + unitW) {
    ctx.fillText(unitText, drawX, cy)
    drawX += unitW
  }
  ctx.restore()
}

function drawMobileHandlePill(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  handleText: string,
  position: 'top-right' | 'bottom-center',
  uiScale: number
) {
  const clean = handleText.trim()
  if (!clean) return
  ctx.save()
  ctx.font = `600 ${Math.round(22 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.textBaseline = 'middle'
  if (position === 'top-right') {
    const pw = ctx.measureText(clean).width + 30 * uiScale
    const ph = 42 * uiScale
    const px = canvasW - pw - 28 * uiScale
    const py = 54 * uiScale
    ctx.fillStyle = 'rgba(12, 12, 16, 0.72)'
    drawRoundedRectPath(ctx, px, py, pw, ph, ph / 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)'
    ctx.lineWidth = 1.5 * uiScale
    ctx.stroke()
    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'center'
    ctx.fillText(clean, px + pw / 2, py + ph / 2)
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
    ctx.textAlign = 'center'
    ctx.fillText(clean, canvasW / 2, canvasH - 42 * uiScale)
  }
  ctx.restore()
}

function drawMobileTopWebcamZone(
  ctx: CanvasRenderingContext2D,
  camSource: CanvasImageSource,
  cw: number,
  ch: number,
  rect: { x: number; y: number; w: number; h: number; radius: number },
  settings: EditorSettings,
  audioEnergy: number,
  uiScale: number
) {
  try {
    ctx.save()
    if (settings.shadowEnabled && settings.shadowIntensity > 0) {
      const strength = settings.shadowIntensity / 100
      ctx.shadowColor = `rgba(0, 0, 0, ${(0.28 + 0.45 * strength).toFixed(2)})`
      ctx.shadowBlur = (16 + 52 * strength) * uiScale
      ctx.shadowOffsetY = (8 + 20 * strength) * uiScale
    }
    ctx.fillStyle = '#09090D'
    drawRoundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.fill()
    ctx.restore()

    ctx.save()
    try {
      drawRoundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius)
      ctx.clip()

      const baseZoom = Math.max(1, Math.min(2.2, settings.mobileWebcamZoom || 1.15))
      const userZoom = Math.max(1, Math.min(2.5, settings.camZoom ?? 1))
      const zoom = Math.max(1, Math.min(3.0, baseZoom * userZoom))
      const targetAspect = rect.w / Math.max(1, rect.h)
      const camAspect = cw / Math.max(1, ch)
      let sw = cw
      let sh = ch
      if (camAspect > targetAspect) {
        sw = ch * targetAspect
      } else {
        sh = cw / targetAspect
      }
      sw /= zoom
      sh /= zoom
      const maxShiftX = Math.max(0, (cw - sw) / 2)
      const maxShiftY = Math.max(0, (ch - sh) / 2)
      const panXNorm = Math.max(-1, Math.min(1, (settings.camPanX ?? 0) / 100))
      const panYNorm = Math.max(-1, Math.min(1, (settings.camPanY ?? 0) / 100))
      const baseSy = Math.max(0, (ch - sh) * 0.35)
      const sx = Math.max(0, Math.min(Math.max(0, cw - sw), (cw - sw) / 2 + panXNorm * maxShiftX))
      const sy = Math.max(0, Math.min(Math.max(0, ch - sh), baseSy + panYNorm * maxShiftY))

      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(camSource, sx, sy, sw, sh, rect.x, rect.y, rect.w, rect.h)
    } finally {
      ctx.restore()
    }

    ctx.save()
    if (settings.webcamAudioGlow && audioEnergy > 0.06) {
      const glowAmt = Math.min(1, audioEnergy)
      const glowHex = settings.webcamGlowColor || '#2580FF'
      ctx.shadowColor = hexToRgba(glowHex, 0.48 + 0.42 * glowAmt)
      ctx.shadowBlur = (14 + 26 * glowAmt) * uiScale
      ctx.strokeStyle = hexToRgba(glowHex, 0.48 + 0.48 * glowAmt)
      ctx.lineWidth = (2.5 + 2.5 * glowAmt) * uiScale
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
      ctx.lineWidth = 2.2 * uiScale
    }
    drawRoundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rect.radius)
    ctx.stroke()
    ctx.restore()
  } catch {
    // skip unreadable webcam frame cleanly
  }
}

function drawCaptionsLayer(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  captions: CaptionSegment[],
  settings: EditorSettings,
  timeMs: number,
  uiScale: number,
  anchorY: number
) {
  if (!settings.captionsEnabled || captions.length === 0) return
  const seg = captions.find((c) => timeMs >= c.startTime && timeMs <= c.endTime)
  if (!seg) return

  const wordsPerChunk = Math.max(2, Math.min(6, Math.round(settings.captionWordsPerLine || 4)))
  const allWords: CaptionWord[] =
    Array.isArray(seg.words) && seg.words.length > 0
      ? seg.words
      : seg.text
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((word) => ({ word, start: seg.startTime, end: seg.endTime }))
  if (allWords.length === 0) return

  let activeIdx = allWords.findIndex((w) => timeMs >= w.start && timeMs <= w.end)
  if (activeIdx === -1) {
    activeIdx = 0
    for (let i = 0; i < allWords.length; i++) {
      if (timeMs >= allWords[i].start) activeIdx = i
    }
  }

  const chunkIdx = Math.floor(activeIdx / wordsPerChunk)
  const chunkWords = allWords.slice(chunkIdx * wordsPerChunk, (chunkIdx + 1) * wordsPerChunk)
  const localActiveIdx = activeIdx - chunkIdx * wordsPerChunk

  const style = settings.captionStyle || 'pop-highlight'
  const highlightHex = settings.captionHighlightColor || '#FFD60A'
  const fontSize = Math.round(
    Math.max(24, Math.min(82, settings.captionFontSize || 48)) * uiScale
  )
  const fontWeight = style === 'pop-highlight' || style === 'neon-kinetic' ? 800 : 700
  const captionDirMode = settings.captionDirection ?? 'auto'
  const sampleLineText = chunkWords.map((w) => w.word).join(' ')
  const dir: 'rtl' | 'ltr' =
    captionDirMode === 'rtl' || captionDirMode === 'ltr'
      ? captionDirMode
      : detectTextDirection(sampleLineText || seg.text || '')

  ctx.save()
  ctx.direction = dir
  ctx.font = `${fontWeight} ${fontSize}px "Segoe UI", "Tahoma", "Arial", -apple-system, BlinkMacSystemFont, Inter, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'

  const maxLineW = canvasW * 0.86
  const spaceW = Math.max(8 * uiScale, fontSize * 0.3)

  // Wrap chunkWords into 1 or 2 crisp lines preserving logical spoken reading order
  const lines: Array<Array<{ word: string; isActive: boolean; width: number }>> = [[]]
  let curLineW = 0
  chunkWords.forEach((w, idx) => {
    const ww = ctx.measureText(w.word).width
    const addW = lines[lines.length - 1].length === 0 ? ww : spaceW + ww
    if (lines[lines.length - 1].length > 0 && curLineW + addW > maxLineW) {
      lines.push([{ word: w.word, isActive: idx === localActiveIdx, width: ww }])
      curLineW = ww
    } else {
      lines[lines.length - 1].push({ word: w.word, isActive: idx === localActiveIdx, width: ww })
      curLineW += addW
    }
  })

  const lineHeight = fontSize * 1.32
  const totalBlockH = lines.length * lineHeight
  const startY = Math.max(fontSize, Math.min(canvasH - totalBlockH * 0.5 - 16 * uiScale, anchorY - totalBlockH / 2 + lineHeight / 2))

  // Optional container backdrop for apple-clean or subtitle-classic
  if (style === 'apple-clean' || style === 'subtitle-classic') {
    let maxRowW = 0
    for (const ln of lines) {
      const rw = ln.reduce((a, b) => a + b.width, 0) + Math.max(0, ln.length - 1) * spaceW
      if (rw > maxRowW) maxRowW = rw
    }
    const padX = 24 * uiScale
    const padY = 14 * uiScale
    const bgW = Math.min(canvasW * 0.92, maxRowW + padX * 2)
    const bgH = totalBlockH + padY * 1.4
    const bgX = (canvasW - bgW) / 2
    const bgY = startY - lineHeight / 2 - padY * 0.7

    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
    ctx.shadowBlur = 20 * uiScale
    ctx.fillStyle = style === 'apple-clean' ? 'rgba(18, 18, 22, 0.84)' : 'rgba(0, 0, 0, 0.72)'
    drawRoundedRectPath(ctx, bgX, bgY, bgW, bgH, style === 'apple-clean' ? 20 * uiScale : 12 * uiScale)
    ctx.fill()
    if (style === 'apple-clean') {
      ctx.shadowBlur = 0
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.lineWidth = 1.6 * uiScale
      ctx.stroke()
    }
    ctx.restore()
  }

  lines.forEach((ln, li) => {
    const rowW = ln.reduce((a, b) => a + b.width, 0) + Math.max(0, ln.length - 1) * spaceW
    const rowLeft = (canvasW - rowW) / 2
    const rowRight = rowLeft + rowW
    let curLeft = rowLeft
    let curRight = rowRight
    const cy = startY + li * lineHeight

    for (const item of ln) {
      const boxLeft = dir === 'rtl' ? curRight - item.width : curLeft
      const cx = boxLeft + item.width / 2
      ctx.save()
      ctx.direction = dir
      ctx.textAlign = 'center'
      if (item.isActive) {
        if (style === 'pop-highlight') {
          ctx.translate(cx, cy - 2 * uiScale)
          ctx.scale(1.16, 1.16)
          ctx.translate(-cx, -cy)
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)'
          ctx.shadowBlur = 12 * uiScale
          ctx.lineJoin = 'round'
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'
          ctx.lineWidth = Math.max(4, fontSize * 0.14)
          ctx.strokeText(item.word, cx, cy)
          ctx.fillStyle = highlightHex
          ctx.fillText(item.word, cx, cy)
        } else if (style === 'neon-kinetic') {
          ctx.translate(cx, cy - 3 * uiScale)
          ctx.scale(1.08, 1.08)
          ctx.translate(-cx, -cy)
          const padW = 10 * uiScale
          const padH = 6 * uiScale
          ctx.shadowColor = highlightHex
          ctx.shadowBlur = 18 * uiScale
          ctx.fillStyle = hexToRgba(highlightHex, 0.92)
          drawRoundedRectPath(
            ctx,
            boxLeft - padW,
            cy - fontSize * 0.56 - padH * 0.3,
            item.width + padW * 2,
            fontSize * 1.12 + padH * 0.6,
            12 * uiScale
          )
          ctx.fill()
          ctx.shadowBlur = 0
          ctx.fillStyle =
            highlightHex.toUpperCase() === '#FFD60A' || highlightHex.toUpperCase() === '#FFFFFF'
              ? '#09090B'
              : '#FFFFFF'
          ctx.fillText(item.word, cx, cy)
        } else {
          ctx.fillStyle = highlightHex
          ctx.fillText(item.word, cx, cy)
        }
      } else {
        if (style === 'pop-highlight' || style === 'neon-kinetic') {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.82)'
          ctx.shadowBlur = 10 * uiScale
          ctx.lineJoin = 'round'
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)'
          ctx.lineWidth = Math.max(3.5, fontSize * 0.12)
          ctx.strokeText(item.word, cx, cy)
        }
        ctx.fillStyle = style === 'neon-kinetic' ? 'rgba(255,255,255,0.88)' : '#FFFFFF'
        ctx.fillText(item.word, cx, cy)
      }
      ctx.restore()
      if (dir === 'rtl') {
        curRight -= item.width + spaceW
      } else {
        curLeft += item.width + spaceW
      }
    }
  })

  ctx.restore()
  ctx.direction = 'ltr'
}

function drawMobileSafeZoneGuides(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  uiScale: number
) {
  ctx.save()
  ctx.setLineDash([8 * uiScale, 6 * uiScale])
  ctx.lineWidth = 2 * uiScale

  // Right-side TikTok / Reels / Shorts button stack zone
  const btnZoneW = canvasW * 0.14
  const btnZoneH = canvasH * 0.36
  const btnZoneX = canvasW - btnZoneW - 14 * uiScale
  const btnZoneY = canvasH * 0.45
  ctx.fillStyle = 'rgba(255, 69, 58, 0.10)'
  ctx.strokeStyle = 'rgba(255, 69, 58, 0.65)'
  drawRoundedRectPath(ctx, btnZoneX, btnZoneY, btnZoneW, btnZoneH, 16 * uiScale)
  ctx.fill()
  ctx.stroke()

  // Bottom platform caption/title exclusion line
  const bottomY = canvasH * 0.84
  ctx.fillStyle = 'rgba(255, 159, 10, 0.09)'
  ctx.fillRect(0, bottomY, canvasW, canvasH - bottomY)
  ctx.strokeStyle = 'rgba(255, 159, 10, 0.7)'
  ctx.beginPath()
  ctx.moveTo(0, bottomY)
  ctx.lineTo(canvasW, bottomY)
  ctx.stroke()

  // Top status bar safe boundary
  const topY = canvasH * 0.055
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)'
  ctx.beginPath()
  ctx.moveTo(0, topY)
  ctx.lineTo(canvasW, topY)
  ctx.stroke()

  ctx.setLineDash([])
  ctx.font = `600 ${Math.round(18 * uiScale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText('Safe Zone Bottom Limit (Reels / TikTok / Shorts)', 24 * uiScale, bottomY - 18 * uiScale)

  ctx.textAlign = 'center'
  ctx.fillStyle = 'rgba(255, 120, 110, 0.92)'
  ctx.fillText('UI Icons', btnZoneX + btnZoneW / 2, btnZoneY + btnZoneH / 2)
  ctx.restore()
}

export interface FloatingWebcamBubbleBox {
  wx: number
  wy: number
  cx: number
  cy: number
  size: number
  camRadius: number
  isMobileBubble: boolean
  isCleanStudioCam: boolean
}

export function getFloatingWebcamBubbleBox(
  layout: FrameLayoutInfo,
  settings: EditorSettings,
  webcamCenterPx: { x: number; y: number },
  webcamCenterNorm?: { x: number; y: number }
): FloatingWebcamBubbleBox | null {
  if (!settings.webcamEnabled) return null
  const { canvasW, canvasH, outerY, mobileZones } = layout
  if (
    mobileZones?.isMobile &&
    mobileZones.preset !== 'bubble' &&
    mobileZones.preset !== 'clean-studio'
  ) {
    return null
  }
  const baseDims = ASPECT_RATIO_DIMENSIONS[settings.aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['16:9']
  const refWidth =
    settings.aspectRatio === 'auto' || settings.aspectRatio === 'custom'
      ? canvasH > canvasW
        ? 1080
        : 1920
      : baseDims.width
  const uiScale = Math.max(0.55, canvasW / Math.max(1, refWidth))
  const isMobileBubble = Boolean(mobileZones?.isMobile && mobileZones.preset === 'bubble')
  const isCleanStudioCam = Boolean(mobileZones?.isMobile && mobileZones.preset === 'clean-studio')
  const scaledWebcamSize = settings.webcamSize * uiScale
  const size = isCleanStudioCam
    ? Math.min(scaledWebcamSize, canvasW * 0.21)
    : scaledWebcamSize
  const half = size / 2
  const anchor = resolveEffectiveWebcamAnchor(settings)
  const useFreeOrSidePlacement =
    anchor === 'custom' || anchor === 'left' || anchor === 'right' || anchor === 'bottom'

  let wx: number
  let wy: number
  if (isMobileBubble && !useFreeOrSidePlacement) {
    const bubbleCorner = settings.mobileBubbleCorner || 'bottom-left'
    const edgePad = 36 * uiScale
    const topSafe = 120 * uiScale
    const botSafe = 290 * uiScale
    wx =
      bubbleCorner === 'bottom-right' || bubbleCorner === 'top-right'
        ? canvasW - edgePad - size
        : edgePad
    wy =
      bubbleCorner === 'top-left' || bubbleCorner === 'top-right'
        ? topSafe
        : canvasH - botSafe - size
  } else if (isCleanStudioCam && !useFreeOrSidePlacement) {
    const corner = settings.mobileBubbleCorner || settings.webcamCorner || 'top-right'
    const edgePad = 32 * uiScale
    wx =
      corner === 'top-right' || corner === 'bottom-right'
        ? canvasW - edgePad - size
        : edgePad
    wy =
      outerY >= size + 44 * uiScale
        ? Math.max(36 * uiScale, outerY - size - 24 * uiScale)
        : 36 * uiScale
  } else {
    const rawCx = webcamCenterNorm ? webcamCenterNorm.x * canvasW : webcamCenterPx.x * uiScale
    const rawCy = webcamCenterNorm ? webcamCenterNorm.y * canvasH : webcamCenterPx.y * uiScale
    const clamped = clampWebcamCenterPixels(rawCx, rawCy, canvasW, canvasH, size, 8 * uiScale)
    wx = clamped.x - half
    wy = clamped.y - half
  }

  const camRadius =
    isMobileBubble || settings.webcamShape === 'circle'
      ? half
      : Math.min(36 * uiScale, size * 0.18)

  return {
    wx,
    wy,
    cx: wx + half,
    cy: wy + half,
    size,
    camRadius,
    isMobileBubble,
    isCleanStudioCam,
  }
}

/**
 * Renders one flagship composition frame with optional Dynamic 3D Tilt, macOS Glass Window Frame,
 * Auto-Zoom, Privacy Blur, Glowing Callouts, Spotlight, Click Ripples, Custom Vector Cursor + Motion Blur,
 * Keystroke HUD, Speed Pill, Watermark, and Smart-Dodging Webcam Bubble.
 */
export function renderEditorFrame({
  ctx,
  video,
  camVideo,
  camera,
  settings,
  customBgImage,
  timeMs,
  overlayTimeMs,
  clicks,
  cursorSamples = [],
  keystrokes = [],
  blurRegions = [],
  draftBlurRect = null,
  showBlurGuides = false,
  spotlightRegions = [],
  draftSpotlightRect = null,
  callouts = [],
  draftCallout = null,
  liveAnnotations = [],
  selectedOverlay = null,
  captions = [],
  showMobileSafeZone = false,
  playbackSpeed = 1,
  tilt = { pitch: 0, yaw: 0 },
  webcamCenterPx,
  webcamCenterNorm,
  fullCamSegments = [],
  outputDims,
  audioEnergy = 0,
  durationMs,
}: RenderFrameParams) {
  const effOverlayMs = overlayTimeMs ?? timeMs
  const fullCamBlend = computeFullCamBlend(effOverlayMs, fullCamSegments)
  const baseDims = ASPECT_RATIO_DIMENSIONS[settings.aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['16:9']
  const resolvedMain = resolveVideoFrameSource(video, 'main')
  if (!resolvedMain) {
    // Never clear the preview canvas while waiting for the first valid video frame
    return
  }
  const resolvedCam =
    (settings.webcamEnabled || fullCamBlend > 0.001) && camVideo
      ? resolveVideoFrameSource(camVideo, 'cam')
      : null
  const hasActiveWebcam = Boolean(resolvedCam && settings.webcamEnabled)
  const hideScreenForFullCam = Boolean(resolvedCam && fullCamBlend >= 0.999)
  const hasCaptions = Boolean(captions && captions.length > 0)
  const layout = computeFrameLayout(settings, resolvedMain.width, resolvedMain.height, camera, outputDims, {
    hasActiveWebcam,
    hasCaptions,
  })
  const {
    canvasW,
    canvasH,
    outerX,
    outerY,
    outerW,
    outerH,
    frameX,
    frameY,
    frameW,
    frameH,
    headerH,
    sx,
    sy,
    sw,
    sh,
    vw,
    vh,
    mobileZones,
  } = layout
  const refWidth =
    settings.aspectRatio === 'auto' || settings.aspectRatio === 'custom'
      ? canvasH > canvasW
        ? 1080
        : 1920
      : baseDims.width
  const uiScale = Math.max(0.55, canvasW / Math.max(1, refWidth))
  const scaledSettings: EditorSettings =
    Math.abs(uiScale - 1) < 0.01
      ? settings
      : {
          ...settings,
          cursorSize: settings.cursorSize * uiScale,
          clickEffectSize: settings.clickEffectSize * uiScale,
          webcamSize: settings.webcamSize * uiScale,
        }
  const bgEnabled = settings.showBackground !== false
  const rawDeviceKind = settings.deviceFrame as string | undefined
  const deviceKind: DeviceFrameKind =
    rawDeviceKind === 'iphone-pro' || rawDeviceKind === 'iphone'
      ? 'monitor'
      : ((rawDeviceKind as DeviceFrameKind | undefined) ?? 'none')
  const pad = bgEnabled
    ? Math.max(0, Math.min(settings.padding * uiScale, Math.min(canvasW, canvasH) * 0.25))
    : 0
  const radius =
    !bgEnabled && deviceKind === 'none'
      ? 0
      : mobileZones?.isMobile
      ? mobileZones.screenRadius
      : settings.borderRadius * uiScale
  const effectiveShadowEnabled = bgEnabled && settings.shadowEnabled
  const effectiveShadowIntensity = bgEnabled ? settings.shadowIntensity : 0

  ctx.clearRect(0, 0, canvasW, canvasH)

  // 1. Background wallpaper / gradient / solid OR Template-specific backdrop OR pure black when Background is OFF
  if (!bgEnabled) {
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, canvasW, canvasH)
  } else if (mobileZones?.isMobile && mobileZones.preset === 'cinematic') {
    drawMobileCinematicBackdrop(
      ctx,
      resolvedMain.source,
      resolvedMain.width,
      resolvedMain.height,
      canvasW,
      canvasH,
      settings.mobileCinematicBlur ?? 28
    )
  } else if (
    mobileZones?.isMobile &&
    (mobileZones.preset === 'hook-card' ||
      mobileZones.preset === 'stack' ||
      mobileZones.preset === 'breaking-news') &&
    !isImageBgActive(settings) &&
    (settings.backgroundId === 'aurora-indigo' || settings.backgroundId === '#050507')
  ) {
    ctx.fillStyle = mobileZones.preset === 'breaking-news' ? '#060608' : '#050507'
    ctx.fillRect(0, 0, canvasW, canvasH)
  } else {
    drawCachedBackground(ctx, canvasW, canvasH, settings, customBgImage, uiScale)
  }

  // 1.5 Mobile Template Top Headers & Webcam Cards
  if (mobileZones?.isMobile) {
    if (mobileZones.topCamRect && resolvedCam && fullCamBlend < 0.999) {
      ctx.save()
      if (fullCamBlend > 0.001) {
        ctx.globalAlpha = Math.max(0, 1 - fullCamBlend)
      }
      drawMobileTopWebcamZone(
        ctx,
        resolvedCam.source,
        resolvedCam.width,
        resolvedCam.height,
        mobileZones.topCamRect,
        scaledSettings,
        audioEnergy,
        uiScale
      )
      ctx.restore()
    }
    if (mobileZones.topHookRect) {
      if (mobileZones.preset === 'hook-card') {
        drawMobileHookStoryHeader(
          ctx,
          mobileZones.topHookRect,
          settings.mobileHookText,
          settings.mobileHookHighlightColor || '#EF4444',
          uiScale
        )
      } else if (mobileZones.preset === 'cinematic') {
        drawMobileCinematicHeader(
          ctx,
          mobileZones.topHookRect,
          settings.mobileCinematicKicker,
          settings.mobileCinematicTitle,
          uiScale
        )
      } else if (mobileZones.preset === 'breaking-news') {
        drawMobileBreakingNewsHeader(
          ctx,
          mobileZones.topHookRect,
          settings.mobileNewsBadgeText,
          settings.mobileNewsHeadline,
          uiScale
        )
      }
    }
  }

  // 2. Device Frame Chassis & 3D Perspective Tilt Composite
  const mainCtx = ctx
  const perspMode = settings.perspectiveTiltMode ?? 'flat'
  const depthFactor = Math.max(0, Math.min(1, (settings.perspectiveTiltDepth ?? 55) / 100))
  const usePerspectiveComposite = perspMode !== 'flat' && depthFactor > 0.02
  let compCanvas: HTMLCanvasElement | null = null
  if (usePerspectiveComposite) {
    compCanvas = getPerspectiveCompositeCanvas(canvasW, canvasH)
    const cCtx = compCanvas.getContext('2d')
    if (cCtx) {
      cCtx.clearRect(0, 0, canvasW, canvasH)
      ctx = cCtx
    }
  }

  const deviceFinish = settings.deviceFinish ?? 'space-black'
  if (deviceKind !== 'none') {
    drawCachedDeviceMockupShell(
      ctx,
      deviceKind,
      deviceFinish,
      outerX,
      outerY,
      outerW,
      outerH,
      radius,
      uiScale,
      effectiveShadowEnabled,
      effectiveShadowIntensity
    )
  }

  // Apply subtle Dynamic 3D Tilt around center to the framed screen container when perspective is Flat
  ctx.save()
  if (
    !usePerspectiveComposite &&
    !hideScreenForFullCam &&
    settings.dynamicTiltEnabled &&
    (Math.abs(tilt.pitch) > 0.0005 || Math.abs(tilt.yaw) > 0.0005)
  ) {
    const cx = canvasW / 2
    const cy = canvasH / 2
    const sxScale = 0.985 - Math.abs(tilt.yaw) * 0.05
    const syScale = 0.985 - Math.abs(tilt.pitch) * 0.05
    ctx.translate(cx, cy)
    ctx.transform(sxScale, tilt.pitch * 0.14, tilt.yaw * 0.14, syScale, 0, 0)
    ctx.translate(-cx, -cy)
  }

  // 3. Drop shadow pass around the full outer window frame (device chassis draws its own shadow)
  if (deviceKind === 'none' && effectiveShadowEnabled && effectiveShadowIntensity > 0) {
    const strength = effectiveShadowIntensity / 100
    ctx.save()
    ctx.shadowColor = `rgba(0, 0, 0, ${(0.28 + 0.48 * strength).toFixed(2)})`
    ctx.shadowBlur = 18 + 76 * strength
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 10 + 28 * strength
    ctx.fillStyle = '#000000'
    drawRoundedRectPath(ctx, outerX, outerY, outerW, outerH, radius)
    ctx.fill()
    ctx.restore()
  }

  // 4. Clipped outer window container (Glass Header + Video Stage)
  ctx.save()
  drawRoundedRectPath(ctx, outerX, outerY, outerW, outerH, radius)
  ctx.clip()

  ctx.fillStyle = '#09090d'
  ctx.fillRect(outerX, outerY, outerW, outerH)

  // Optional macOS-style Glass Browser/Window Header
  if (settings.windowFrameEnabled && headerH > 0) {
    const headerGrad = ctx.createLinearGradient(outerX, outerY, outerX, outerY + headerH)
    headerGrad.addColorStop(0, 'rgba(28, 28, 40, 0.98)')
    headerGrad.addColorStop(1, 'rgba(18, 18, 28, 0.96)')
    ctx.fillStyle = headerGrad
    ctx.fillRect(outerX, outerY, outerW, headerH)

    // Traffic light dots
    const dotY = outerY + headerH / 2
    const dotStartX = outerX + 24
    const dotColors = ['#ff5f57', '#febc2e', '#28c840']
    dotColors.forEach((col, i) => {
      ctx.beginPath()
      ctx.arc(dotStartX + i * 20, dotY, 6, 0, Math.PI * 2)
      ctx.fillStyle = col
      ctx.fill()
    })

    // Window Title
    const title = (settings.windowFrameTitle || APP_STUDIO_TITLE).trim()
    if (title) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)'
      ctx.font = '500 16px Inter, system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(title, outerX + outerW / 2, dotY + 0.5)
    }

    // Bottom hairline divider
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)'
    ctx.fillRect(outerX, outerY + headerH - 1, outerW, 1)
  }

  // Clip strictly to the video viewport below any header
  ctx.save()
  ctx.beginPath()
  ctx.rect(frameX, frameY, frameW, frameH)
  ctx.clip()

  if (hideScreenForFullCam && usePerspectiveComposite && resolvedCam) {
    const cw = resolvedCam.width
    const ch = resolvedCam.height
    const userZoom = Number.isFinite(settings.camZoom) ? settings.camZoom : 1
    const zoom = Math.max(1, Math.min(2.5, userZoom))
    const { sx: csx, sy: csy, sw: csw, sh: csh } = computeWebcamCoverCrop(
      cw,
      ch,
      frameW / Math.max(1, frameH),
      zoom,
      settings.camPanX ?? 0,
      settings.camPanY ?? 0
    )
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(resolvedCam.source, csx, csy, csw, csh, frameX, frameY, frameW, frameH)
  } else if (!hideScreenForFullCam) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(resolvedMain.source, sx, sy, sw, sh, frameX, frameY, frameW, frameH)

  // 5. Zoom-Aware Privacy Blur Shield
  if (blurRegions.length > 0) {
    for (const blur of blurRegions) {
      if (effOverlayMs < blur.startMs || effOverlayMs > blur.endMs) continue

      const bx = frameX + ((blur.normX * vw - sx) / sw) * frameW
      const by = frameY + ((blur.normY * vh - sy) / sh) * frameH
      const bw = ((blur.normW * vw) / sw) * frameW
      const bh = ((blur.normH * vh) / sh) * frameH

      if (bx + bw < frameX || bx > frameX + frameW || by + bh < frameY || by > frameY + frameH) {
        continue
      }

      const bleedSrc = 24
      const bSrcX = Math.max(0, blur.normX * vw - bleedSrc)
      const bSrcY = Math.max(0, blur.normY * vh - bleedSrc)
      const bSrcR = Math.min(vw, (blur.normX + blur.normW) * vw + bleedSrc)
      const bSrcB = Math.min(vh, (blur.normY + blur.normH) * vh + bleedSrc)
      const bSrcW = Math.max(1, bSrcR - bSrcX)
      const bSrcH = Math.max(1, bSrcB - bSrcY)

      const bDstX = frameX + ((bSrcX - sx) / sw) * frameW
      const bDstY = frameY + ((bSrcY - sy) / sh) * frameH
      const bDstW = (bSrcW / sw) * frameW
      const bDstH = (bSrcH / sh) * frameH

      ctx.save()
      drawRoundedRectPath(ctx, bx, by, bw, bh, 8)
      ctx.clip()
      ctx.filter = `blur(${blur.intensity || 20}px)`
      ctx.drawImage(resolvedMain.source, bSrcX, bSrcY, bSrcW, bSrcH, bDstX, bDstY, bDstW, bDstH)
      ctx.filter = 'none'
      ctx.fillStyle = 'rgba(15, 15, 24, 0.14)'
      ctx.fillRect(bx, by, bw, bh)
      ctx.restore()

      if (showBlurGuides) {
        ctx.save()
        ctx.setLineDash([8, 6])
        ctx.strokeStyle = 'rgba(129, 140, 248, 0.9)'
        ctx.lineWidth = 2.5
        drawRoundedRectPath(ctx, bx, by, bw, bh, 8)
        ctx.stroke()
        ctx.restore()
      }
    }
  }

  if (draftBlurRect) {
    const dx = frameX + ((draftBlurRect.normX * vw - sx) / sw) * frameW
    const dy = frameY + ((draftBlurRect.normY * vh - sy) / sh) * frameH
    const dw = ((draftBlurRect.normW * vw) / sw) * frameW
    const dh = ((draftBlurRect.normH * vh) / sh) * frameH
    ctx.save()
    ctx.fillStyle = 'rgba(99, 102, 241, 0.22)'
    drawRoundedRectPath(ctx, dx, dy, dw, dh, 8)
    ctx.fill()
    ctx.setLineDash([8, 5])
    ctx.strokeStyle = '#818cf8'
    ctx.lineWidth = 3
    drawRoundedRectPath(ctx, dx, dy, dw, dh, 8)
    ctx.stroke()
    ctx.restore()
  }

  // 5.5 Spotlight Focus Overlay (smooth fade dim outside bright cutout)
  if (spotlightRegions.length > 0 || draftSpotlightRect) {
    drawSpotlightFocusLayer(ctx, spotlightRegions, draftSpotlightRect, layout, effOverlayMs, uiScale)
  }

  // 6. Spotlight Focus during zoom-ins
  if (settings.spotlightEnabled && camera.scale > 1.04) {
    const zoomFactor = Math.min(
      1,
      (camera.scale - 1) / Math.max(0.1, settings.zoomStrength - 1)
    )
    const dimAlpha = 0.44 * zoomFactor

    const focusViewX = (camera.focusX * vw - sx) / sw
    const focusViewY = (camera.focusY * vh - sy) / sh
    const spotX = frameX + focusViewX * frameW
    const spotY = frameY + focusViewY * frameH
    const innerR = Math.min(frameW, frameH) * 0.22
    const outerR = Math.max(frameW, frameH) * 0.72

    const vig = ctx.createRadialGradient(spotX, spotY, innerR, spotX, spotY, outerR)
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)')
    vig.addColorStop(0.55, `rgba(0, 0, 0, ${(dimAlpha * 0.45).toFixed(3)})`)
    vig.addColorStop(1, `rgba(0, 0, 0, ${dimAlpha.toFixed(3)})`)
    ctx.fillStyle = vig
    ctx.fillRect(frameX, frameY, frameW, frameH)
  }

  // 7. Click Effects (4 styles: Double Ring, Solid Pulse, Bullseye, Starburst)
  if (settings.ripplesEnabled && clicks.length > 0) {
    const durMs = Math.max(200, Math.min(1400, settings.clickEffectDuration || 600))
    const maxR = Math.max(18, scaledSettings.clickEffectSize || 48)
    const baseOpacity = Math.max(0.1, Math.min(1, (settings.clickEffectOpacity || 85) / 100))
    const color = settings.rippleColor || '#2580FF'
    const effStyle = settings.clickEffectStyle || 'double-ring'

    for (const click of clicks) {
      const age = timeMs - click.ts
      if (age < 0 || age > durMs) continue

      const p = age / durMs
      const eased = 1 - Math.pow(1 - p, 3)

      const viewX = (click.normX * vw - sx) / sw
      const viewY = (click.normY * vh - sy) / sh
      const cx = frameX + viewX * frameW
      const cy = frameY + viewY * frameH

      const alpha = Math.max(0, baseOpacity * (1 - p))
      ctx.save()

      if (effStyle === 'solid-pulse') {
        const pulseR = Math.max(4, maxR * eased)
        ctx.beginPath()
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2)
        ctx.fillStyle = hexToRgba(color, alpha * 0.55)
        ctx.fill()
      } else if (effStyle === 'bullseye') {
        const rings = [
          { scale: 1.0, width: 3.6 * uiScale, op: 1.0 },
          { scale: 0.66, width: 2.8 * uiScale, op: 0.85 },
          { scale: 0.34, width: 2.2 * uiScale, op: 0.7 },
        ]
        for (const rSpec of rings) {
          const r = 4 + maxR * rSpec.scale * eased
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.strokeStyle = hexToRgba(color, alpha * rSpec.op)
          ctx.lineWidth = Math.max(1.2, rSpec.width * (1 - p * 0.5))
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(cx, cy, 4 * uiScale * (1 - p * 0.4), 0, Math.PI * 2)
        ctx.fillStyle = hexToRgba(color, alpha)
        ctx.fill()
      } else if (effStyle === 'starburst') {
        const rayCount = 8
        const innerR = maxR * 0.25 + maxR * 0.4 * eased
        const outerR = maxR * 0.45 + maxR * 0.72 * eased
        ctx.strokeStyle = hexToRgba(color, alpha)
        ctx.lineWidth = Math.max(1.8, 3.4 * uiScale * (1 - p * 0.6))
        ctx.lineCap = 'round'
        for (let i = 0; i < rayCount; i++) {
          const ang = (i / rayCount) * Math.PI * 2
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR)
          ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR)
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(cx, cy, Math.max(3, maxR * 0.28 * eased), 0, Math.PI * 2)
        ctx.strokeStyle = hexToRgba(color, alpha * 0.7)
        ctx.lineWidth = 2 * uiScale
        ctx.stroke()
      } else {
        // double-ring (default): Two clean concentric ripple rings
        const outerR = 6 + maxR * eased
        const innerP = Math.max(0, (p - 0.1) / 0.9)
        const innerEased = 1 - Math.pow(1 - innerP, 3)
        const innerR = 4 + maxR * 0.62 * innerEased

        ctx.beginPath()
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2)
        ctx.strokeStyle = hexToRgba(color, alpha)
        ctx.lineWidth = Math.max(1.5, 4.0 * uiScale * (1 - p * 0.5))
        ctx.stroke()

        if (innerP > 0) {
          ctx.beginPath()
          ctx.arc(cx, cy, innerR, 0, Math.PI * 2)
          ctx.strokeStyle = hexToRgba(color, alpha * 0.72)
          ctx.lineWidth = Math.max(1.2, 2.6 * uiScale * (1 - innerP * 0.5))
          ctx.stroke()
        }
      }

      ctx.restore()
    }
  }

  // 8. Custom Vector Cursor Engine + Motion Blur + Auto-Hide + Loop + Spring Click Bounce
  drawCustomCursorLayer(ctx, layout, scaledSettings, cursorSamples, clicks, timeMs, durationMs)

  // 8.5 Animated Glowing Callouts & Arrows (zoom-locked to normalized source coords)
  if (callouts.length > 0) {
    for (const c of callouts) {
      if (effOverlayMs < c.startMs || effOverlayMs > c.endMs) continue
      const inElapsed = effOverlayMs - c.startMs
      const outRemain = c.endMs - effOverlayMs
      const inProg = Math.min(1, inElapsed / 220)
      const outProg = Math.min(1, outRemain / 180)
      const alpha = Math.min(inProg, outProg)
      // Subtle spring overshoot on pop-in
      const popScale =
        inProg < 1 ? 0.65 + 0.35 * (1 + Math.sin((inProg - 0.5) * Math.PI) * 0.25) : 1
      drawSingleCallout(ctx, c, layout, uiScale, alpha, popScale, effOverlayMs)
    }
  }
  if (draftCallout) {
    drawSingleCallout(ctx, draftCallout, layout, uiScale, 0.9, 1, effOverlayMs)
  }

  // 8.6 Recorded Live Vector Screen Annotations (Pen, Highlighter, Circle, Arrow, Box, Step)
  if (liveAnnotations.length > 0) {
    for (const ann of liveAnnotations) {
      const end = ann.endTime ?? Math.max(durationMs ?? ann.startTime + 3000, ann.startTime + 400)
      if (effOverlayMs < ann.startTime || effOverlayMs > end) continue
      const inElapsed = effOverlayMs - ann.startTime
      const outRemain = end - effOverlayMs
      const inProg = Math.min(1, inElapsed / 120)
      const outFadeMs = ann.mode === 'fade' ? 500 : 180
      const outProg = Math.min(1, outRemain / outFadeMs)
      drawSingleLiveAnnotation(ctx, ann, layout, uiScale, Math.min(inProg, outProg))
    }
  }

  // 9. Speed Ramp Indicator Pill (`4x >>`)
  if (playbackSpeed > 1) {
    drawSpeedBadge(ctx, frameX, frameY, frameW, playbackSpeed)
  }
  } // end !hideScreenForFullCam

  ctx.restore() // end inner video viewport clip
  ctx.restore() // end outer rounded window clip

  // Device Mockup Foreground Details (MacBook camera notch / iPhone Dynamic Island)
  if (deviceKind !== 'none') {
    drawDeviceMockupForeground(ctx, deviceKind, outerX, outerY, outerW, uiScale)
  }

  // 10. Crisp glass border around outer window frame + optional audio-reactive glow
  if (deviceKind === 'none' && !mobileZones?.isFullBleed && (pad > 0 || settings.windowFrameEnabled)) {
    ctx.save()
    drawRoundedRectPath(ctx, outerX, outerY, outerW, outerH, radius)
    if (scaledSettings.webcamAudioGlow && scaledSettings.frameAudioGlow && audioEnergy > 0.06) {
      const glowAmt = Math.min(1, audioEnergy)
      const glowHex = scaledSettings.webcamGlowColor || '#2580FF'
      ctx.shadowColor = hexToRgba(glowHex, 0.38 + 0.36 * glowAmt)
      ctx.shadowBlur = (16 + 26 * glowAmt) * uiScale
      ctx.strokeStyle = hexToRgba(glowHex, 0.35 + 0.45 * glowAmt)
      ctx.lineWidth = (2 + 2 * glowAmt) * uiScale
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
      ctx.lineWidth = 2 * uiScale
    }
    ctx.stroke()
    ctx.restore()
  }

  ctx.restore() // end 3D Tilt transform

  if (usePerspectiveComposite && compCanvas) {
    ctx = mainCtx
    let targetYaw = 0
    let targetPitch = 0
    if (perspMode === 'left-hero') {
      targetYaw = 0.2 * depthFactor
      targetPitch = 0.04 * depthFactor
    } else if (perspMode === 'right-hero') {
      targetYaw = -0.2 * depthFactor
      targetPitch = 0.04 * depthFactor
    } else if (perspMode === 'dynamic') {
      const cursorBiasX = (camera.focusX - 0.5) * -0.18
      const cursorBiasY = (camera.focusY - 0.5) * 0.08
      targetYaw = Math.max(-0.22, Math.min(0.22, (tilt.yaw * 0.8 + cursorBiasX) * depthFactor))
      targetPitch = Math.max(-0.14, Math.min(0.14, (tilt.pitch * 0.8 + cursorBiasY) * depthFactor))
    }
    renderPerspectiveProjectedComposite(mainCtx, compCanvas, canvasW, canvasH, targetYaw, targetPitch)
  }

  // 10.2 Mobile Template Overlapping Middle Bridge (Stack) or Flush Ticker Bar (Breaking News)
  if (mobileZones?.isMobile) {
    if (mobileZones.preset === 'stack' && mobileZones.middleBridgeRect) {
      drawMobileStackBridge(
        ctx,
        mobileZones.middleBridgeRect,
        settings.mobileStackHeadline,
        settings.mobileTemplateAccentColor || '#FACC15',
        uiScale
      )
    } else if (mobileZones.preset === 'breaking-news' && mobileZones.tickerRect) {
      drawMobileBreakingNewsTicker(
        ctx,
        mobileZones.tickerRect,
        settings.mobileNewsTickerText,
        timeMs,
        uiScale
      )
    }
  }

  // 10.5 Editor-Only Selection Box & Resize Handles (NEVER passed during MP4 export)
  if (selectedOverlay && !hideScreenForFullCam) {
    drawEditorSelectionOverlay(
      ctx,
      selectedOverlay,
      layout,
      uiScale,
      effOverlayMs,
      durationMs ?? 0,
      blurRegions,
      callouts,
      liveAnnotations,
      spotlightRegions
    )
  }

  // 11. Creator Watermark Badge
  drawWatermark(ctx, canvasW, canvasH, scaledSettings)

  // 12. Smart Webcam Bubble Overlay & Smooth Full-Screen Camera Transition
  const bubbleBox = resolvedCam
    ? getFloatingWebcamBubbleBox(layout, settings, webcamCenterPx, webcamCenterNorm)
    : null
  const isFullCamActive = Boolean(resolvedCam && fullCamBlend > 0.001)
  const skipFlatFullCamDraw = Boolean(hideScreenForFullCam && usePerspectiveComposite)

  if (resolvedCam && !skipFlatFullCamDraw && (bubbleBox || isFullCamActive)) {
    const fallbackStartSize = Math.min(frameW, frameH) * 0.28
    const startX = bubbleBox ? bubbleBox.wx : frameX + (frameW - fallbackStartSize) / 2
    const startY = bubbleBox ? bubbleBox.wy : frameY + (frameH - fallbackStartSize) / 2
    const startW = bubbleBox ? bubbleBox.size : fallbackStartSize
    const startH = bubbleBox ? bubbleBox.size : fallbackStartSize
    const startRadius = bubbleBox ? bubbleBox.camRadius : fallbackStartSize / 2
    const isMobileBubble = bubbleBox?.isMobileBubble ?? false

    const t = fullCamBlend
    const curX = startX + (frameX - startX) * t
    const curY = startY + (frameY - startY) * t
    const curW = startW + (frameW - startW) * t
    const curH = startH + (frameH - startH) * t
    const targetTopR = headerH > 0 ? 0 : radius
    const targetBottomR = radius
    const curTopR = startRadius + (targetTopR - startRadius) * t
    const curBottomR = startRadius + (targetBottomR - startRadius) * t
    const camAlpha = bubbleBox ? 1 : Math.min(1, t * 2.5)
    const borderStrength = Math.max(0, 1 - t)

    try {
      if (borderStrength > 0.02) {
        ctx.save()
        ctx.globalAlpha = camAlpha * borderStrength
        ctx.shadowColor = 'rgba(0, 0, 0, 0.52)'
        ctx.shadowBlur = 32 * borderStrength
        ctx.shadowOffsetX = 0
        ctx.shadowOffsetY = 12 * borderStrength
        ctx.fillStyle = '#09090d'
        drawPerCornerRoundedRectPath(
          ctx,
          curX,
          curY,
          curW,
          curH,
          curTopR,
          curTopR,
          curBottomR,
          curBottomR
        )
        ctx.fill()
        ctx.restore()
      }

      ctx.save()
      try {
        ctx.globalAlpha = camAlpha
        drawPerCornerRoundedRectPath(
          ctx,
          curX,
          curY,
          curW,
          curH,
          curTopR,
          curTopR,
          curBottomR,
          curBottomR
        )
        ctx.clip()

        const cw = resolvedCam.width
        const ch = resolvedCam.height
        const userZoom = Number.isFinite(settings.camZoom) ? settings.camZoom : 1
        const zoom =
          isMobileBubble && userZoom <= 1.001 && t < 0.01
            ? Math.max(1, Math.min(2.2, settings.mobileWebcamZoom || 1.15))
            : Math.max(1, Math.min(2.5, userZoom))
        const targetAspect = curW / Math.max(1, curH)
        const { sx: csx, sy: csy, sw: csw, sh: csh } = computeWebcamCoverCrop(
          cw,
          ch,
          targetAspect,
          zoom,
          settings.camPanX ?? 0,
          settings.camPanY ?? 0
        )

        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(resolvedCam.source, csx, csy, csw, csh, curX, curY, curW, curH)
      } finally {
        ctx.restore()
      }

      if (borderStrength > 0.02) {
        ctx.save()
        ctx.globalAlpha = camAlpha * borderStrength
        if (isMobileBubble) {
          ctx.strokeStyle = settings.mobileTemplateAccentColor || '#FACC15'
          ctx.lineWidth = 4 * uiScale
        } else if (scaledSettings.webcamAudioGlow && audioEnergy > 0.06) {
          const glowAmt = Math.min(1, audioEnergy)
          const glowHex = scaledSettings.webcamGlowColor || '#2580FF'
          ctx.shadowColor = hexToRgba(glowHex, 0.48 + 0.42 * glowAmt)
          ctx.shadowBlur = (12 + 26 * glowAmt) * uiScale
          ctx.strokeStyle = hexToRgba(glowHex, 0.45 + 0.5 * glowAmt)
          ctx.lineWidth = (3 + 2.5 * glowAmt) * uiScale
        } else {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
          ctx.lineWidth = 3 * uiScale
        }
        drawPerCornerRoundedRectPath(
          ctx,
          curX,
          curY,
          curW,
          curH,
          curTopR,
          curTopR,
          curBottomR,
          curBottomR
        )
        ctx.stroke()
        ctx.restore()
      }
    } catch {
      // skip unreadable webcam frame silently during playback
    }
  }

  // 13. Sleek Keystroke HUD
  if (settings.keystrokeHudEnabled && keystrokes.length > 0) {
    drawKeystrokeHud(ctx, canvasW, canvasH, keystrokes, timeMs)
  }

  // 14. Synced Animated Captions (Desktop or Mobile Templates)
  if (settings.captionsEnabled && captions.length > 0) {
    const capY = mobileZones?.isMobile
      ? mobileZones.captionCenterY
      : canvasH - Math.max(76 * uiScale, (settings.captionVerticalOffset ?? 96) * 0.65 * uiScale)
    drawCaptionsLayer(ctx, canvasW, canvasH, captions, settings, effOverlayMs, uiScale, capY)
  }

  // 14.5 Subtle Template Handle / Source Footer Credits
  if (mobileZones?.isMobile) {
    if (mobileZones.preset === 'hook-card') {
      drawMobileHandlePill(ctx, canvasW, canvasH, settings.mobileHandleTag, 'bottom-center', uiScale)
    } else if (mobileZones.preset === 'bubble') {
      drawMobileHandlePill(ctx, canvasW, canvasH, settings.mobileHandleTag, 'top-right', uiScale)
    } else if (mobileZones.preset === 'breaking-news') {
      drawMobileHandlePill(ctx, canvasW, canvasH, settings.mobileNewsSourceText, 'bottom-center', uiScale)
    }
  }

  // 15. Editor-Only Social Safe-Zone Guide (TikTok / Reels / Shorts — NEVER passed during MP4 export)
  if (showMobileSafeZone && mobileZones?.isMobile) {
    drawMobileSafeZoneGuides(ctx, canvasW, canvasH, uiScale)
  }
}

let cachedPerspectiveComposite: HTMLCanvasElement | null = null
function getPerspectiveCompositeCanvas(w: number, h: number): HTMLCanvasElement {
  if (!cachedPerspectiveComposite) {
    cachedPerspectiveComposite = document.createElement('canvas')
  }
  if (cachedPerspectiveComposite.width !== w || cachedPerspectiveComposite.height !== h) {
    cachedPerspectiveComposite.width = w
    cachedPerspectiveComposite.height = h
  }
  return cachedPerspectiveComposite
}

function drawSpotlightFocusLayer(
  ctx: CanvasRenderingContext2D,
  spotlights: SpotlightRegion[],
  draftRect: { normX: number; normY: number; normW: number; normH: number } | null | undefined,
  layout: FrameLayoutInfo,
  overlayTimeMs: number,
  uiScale: number
) {
  const { frameX, frameY, frameW, frameH, sx, sy, sw, sh, vw, vh } = layout

  const drawCutoutPath = (
    bx: number,
    by: number,
    bw: number,
    bh: number,
    shape: 'rounded-box' | 'circle-pill',
    rPx: number
  ) => {
    if (shape === 'circle-pill') {
      ctx.ellipse(
        bx + bw / 2,
        by + bh / 2,
        Math.max(4, bw / 2),
        Math.max(4, bh / 2),
        0,
        0,
        Math.PI * 2
      )
    } else {
      const r = Math.min(rPx, Math.min(bw, bh) * 0.48)
      ctx.moveTo(bx + r, by)
      ctx.lineTo(bx + bw - r, by)
      ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r)
      ctx.lineTo(bx + bw, by + bh - r)
      ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh)
      ctx.lineTo(bx + r, by + bh)
      ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r)
      ctx.lineTo(bx, by + r)
      ctx.quadraticCurveTo(bx, by, bx + r, by)
      ctx.closePath()
    }
  }

  for (const sp of spotlights) {
    if (overlayTimeMs < sp.startMs || overlayTimeMs > sp.endMs) continue
    const inProg = Math.min(1, (overlayTimeMs - sp.startMs) / 220)
    const outProg = Math.min(1, (sp.endMs - overlayTimeMs) / 220)
    const fade = Math.max(0, Math.min(inProg, outProg))
    if (fade <= 0.01) continue

    const bx = frameX + ((sp.normX * vw - sx) / sw) * frameW
    const by = frameY + ((sp.normY * vh - sy) / sh) * frameH
    const bw = ((sp.normW * vw) / sw) * frameW
    const bh = ((sp.normH * vh) / sh) * frameH
    if (bw < 4 || bh < 4) continue

    const dimAlpha = Math.max(0.15, Math.min(0.9, sp.dimOpacity ?? 0.65)) * fade
    const rad = (sp.borderRadius ?? 14) * uiScale

    ctx.save()
    ctx.beginPath()
    ctx.rect(frameX, frameY, frameW, frameH)
    drawCutoutPath(bx, by, bw, bh, sp.shape ?? 'rounded-box', rad)
    ctx.fillStyle = `rgba(0, 0, 0, ${dimAlpha.toFixed(3)})`
    ctx.fill('evenodd')

    if (sp.borderGlow !== false) {
      ctx.beginPath()
      drawCutoutPath(bx, by, bw, bh, sp.shape ?? 'rounded-box', rad)
      ctx.shadowColor = `rgba(250, 204, 21, ${(0.55 * fade).toFixed(3)})`
      ctx.shadowBlur = 18 * uiScale
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.78 * fade).toFixed(3)})`
      ctx.lineWidth = 2.2 * uiScale
      ctx.stroke()
    }
    ctx.restore()
  }

  if (draftRect) {
    const dx = frameX + ((draftRect.normX * vw - sx) / sw) * frameW
    const dy = frameY + ((draftRect.normY * vh - sy) / sh) * frameH
    const dw = ((draftRect.normW * vw) / sw) * frameW
    const dh = ((draftRect.normH * vh) / sh) * frameH
    ctx.save()
    ctx.beginPath()
    ctx.rect(frameX, frameY, frameW, frameH)
    drawCutoutPath(dx, dy, dw, dh, 'rounded-box', 14 * uiScale)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)'
    ctx.fill('evenodd')

    ctx.strokeStyle = '#FACC15'
    ctx.lineWidth = 2 * uiScale
    ctx.setLineDash([8 * uiScale, 5 * uiScale])
    drawRoundedRectPath(ctx, dx, dy, dw, dh, 14 * uiScale)
    ctx.stroke()
    ctx.restore()
  }
}

function drawDeviceMockupShell(
  ctx: CanvasRenderingContext2D,
  kind: DeviceFrameKind,
  finish: 'space-black' | 'silver',
  outerX: number,
  outerY: number,
  outerW: number,
  outerH: number,
  screenRadius: number,
  uiScale: number,
  shadowEnabled: boolean,
  shadowIntensity: number
) {
  if (kind === 'none') return
  const isSilver = finish === 'silver'

  if (kind === 'studio-glass') {
    const bezel = 13 * uiScale
    const bx = outerX - bezel
    const by = outerY - bezel
    const bw = outerW + bezel * 2
    const bh = outerH + bezel * 2
    const r = screenRadius + bezel * 0.72

    if (shadowEnabled && shadowIntensity > 0) {
      const s = shadowIntensity / 100
      ctx.save()
      ctx.shadowColor = `rgba(0, 0, 0, ${(0.25 + 0.4 * s).toFixed(2)})`
      ctx.shadowBlur = 24 + 58 * s
      ctx.shadowOffsetY = 14 + 22 * s
      ctx.fillStyle = 'rgba(20, 20, 24, 0.45)'
      drawRoundedRectPath(ctx, bx, by, bw, bh, r)
      ctx.fill()
      ctx.restore()
    }

    ctx.save()
    const glassGrad = ctx.createLinearGradient(bx, by, bx, by + bh)
    glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)')
    glassGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.08)')
    glassGrad.addColorStop(1, 'rgba(255, 255, 255, 0.14)')
    ctx.fillStyle = glassGrad
    drawRoundedRectPath(ctx, bx, by, bw, bh, r)
    ctx.fill()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)'
    ctx.lineWidth = 1.8 * uiScale
    drawRoundedRectPath(ctx, bx, by, bw, bh, r)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.lineWidth = 1.2 * uiScale
    drawRoundedRectPath(ctx, outerX - 1, outerY - 1, outerW + 2, outerH + 2, screenRadius + 1)
    ctx.stroke()
    ctx.restore()
    return
  }

  if (kind === 'macbook-pro') {
    const sideB = 12 * uiScale
    const topB = 15 * uiScale
    const botB = 14 * uiScale
    const lidX = outerX - sideB
    const lidY = outerY - topB
    const lidW = outerW + sideB * 2
    const lidH = outerH + topB + botB
    const lidR = Math.max(18 * uiScale, screenRadius + 8 * uiScale)

    const deckW = lidW * 1.12
    const deckH = 22 * uiScale
    const deckX = outerX + outerW / 2 - deckW / 2
    const deckY = lidY + lidH - 2 * uiScale

    // Grounded floor shadow beneath laptop base
    ctx.save()
    const shGrad = ctx.createRadialGradient(
      outerX + outerW / 2,
      deckY + deckH + 8 * uiScale,
      deckW * 0.12,
      outerX + outerW / 2,
      deckY + deckH + 8 * uiScale,
      deckW * 0.62
    )
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.52)')
    shGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.22)')
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = shGrad
    ctx.beginPath()
    ctx.ellipse(
      outerX + outerW / 2,
      deckY + deckH + 8 * uiScale,
      deckW * 0.56,
      18 * uiScale,
      0,
      0,
      Math.PI * 2
    )
    ctx.fill()
    ctx.restore()

    // Aluminum outer lid chassis
    ctx.save()
    const lidGrad = ctx.createLinearGradient(lidX, lidY, lidX, lidY + lidH)
    if (isSilver) {
      lidGrad.addColorStop(0, '#E4E4E7')
      lidGrad.addColorStop(1, '#CBD5E1')
    } else {
      lidGrad.addColorStop(0, '#27272D')
      lidGrad.addColorStop(1, '#121216')
    }
    ctx.fillStyle = lidGrad
    drawRoundedRectPath(ctx, lidX, lidY, lidW, lidH, lidR)
    ctx.fill()

    // Inner dark OLED bezel ring
    ctx.fillStyle = '#070709'
    drawRoundedRectPath(
      ctx,
      lidX + 3.5 * uiScale,
      lidY + 3.5 * uiScale,
      lidW - 7 * uiScale,
      lidH - 7 * uiScale,
      Math.max(12 * uiScale, lidR - 3 * uiScale)
    )
    ctx.fill()

    // Outer metallic specular edge
    ctx.strokeStyle = isSilver ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.2)'
    ctx.lineWidth = 1.6 * uiScale
    drawRoundedRectPath(ctx, lidX, lidY, lidW, lidH, lidR)
    ctx.stroke()

    // Tapered metallic lower base deck + thumb notch
    const deckGrad = ctx.createLinearGradient(deckX, deckY, deckX + deckW, deckY)
    if (isSilver) {
      deckGrad.addColorStop(0, '#94A3B8')
      deckGrad.addColorStop(0.15, '#E2E8F0')
      deckGrad.addColorStop(0.5, '#F8FAFC')
      deckGrad.addColorStop(0.85, '#E2E8F0')
      deckGrad.addColorStop(1, '#94A3B8')
    } else {
      deckGrad.addColorStop(0, '#141418')
      deckGrad.addColorStop(0.15, '#27272E')
      deckGrad.addColorStop(0.5, '#34343D')
      deckGrad.addColorStop(0.85, '#27272E')
      deckGrad.addColorStop(1, '#141418')
    }
    ctx.fillStyle = deckGrad
    ctx.beginPath()
    ctx.moveTo(deckX, deckY)
    ctx.lineTo(deckX + deckW, deckY)
    ctx.lineTo(deckX + deckW - 14 * uiScale, deckY + deckH)
    ctx.quadraticCurveTo(
      deckX + deckW / 2,
      deckY + deckH + 4 * uiScale,
      deckX + 14 * uiScale,
      deckY + deckH
    )
    ctx.closePath()
    ctx.fill()

    // Thumb notch cutout
    const notchW = deckW * 0.14
    const notchH = 6.5 * uiScale
    const notchX = deckX + (deckW - notchW) / 2
    ctx.fillStyle = isSilver ? 'rgba(15, 23, 42, 0.25)' : 'rgba(0, 0, 0, 0.55)'
    drawRoundedRectPath(ctx, notchX, deckY, notchW, notchH, notchH)
    ctx.fill()
    ctx.restore()
    return
  }

  if (kind === 'monitor') {
    const sideB = 11 * uiScale
    const topB = 12 * uiScale
    const chinB = 18 * uiScale
    const monX = outerX - sideB
    const monY = outerY - topB
    const monW = outerW + sideB * 2
    const monH = outerH + topB + chinB
    const monR = Math.max(14 * uiScale, screenRadius + 6 * uiScale)

    const centerX = outerX + outerW / 2
    const neckTopY = monY + monH - 2 * uiScale
    const neckH = 42 * uiScale
    const neckTopW = Math.min(monW * 0.13, 114 * uiScale)
    const neckBotW = neckTopW * 1.18
    const footW = Math.min(monW * 0.34, 310 * uiScale)
    const footH = 9 * uiScale
    const footX = centerX - footW / 2
    const footY = neckTopY + neckH - 2 * uiScale

    // Soft realistic ground shadow beneath monitor stand base
    ctx.save()
    const shGrad = ctx.createRadialGradient(
      centerX,
      footY + footH + 6 * uiScale,
      footW * 0.1,
      centerX,
      footY + footH + 6 * uiScale,
      footW * 0.85
    )
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.52)')
    shGrad.addColorStop(0.6, 'rgba(0, 0, 0, 0.22)')
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = shGrad
    ctx.beginPath()
    ctx.ellipse(
      centerX,
      footY + footH + 6 * uiScale,
      footW * 0.78,
      14 * uiScale,
      0,
      0,
      Math.PI * 2
    )
    ctx.fill()
    ctx.restore()

    // Minimalist tapered metallic stand neck + flat base plate
    ctx.save()
    const neckGrad = ctx.createLinearGradient(
      centerX - neckBotW / 2,
      neckTopY,
      centerX + neckBotW / 2,
      neckTopY + neckH
    )
    if (isSilver) {
      neckGrad.addColorStop(0, '#94A3B8')
      neckGrad.addColorStop(0.3, '#E2E8F0')
      neckGrad.addColorStop(0.55, '#F8FAFC')
      neckGrad.addColorStop(1, '#94A3B8')
    } else {
      neckGrad.addColorStop(0, '#1B1C22')
      neckGrad.addColorStop(0.35, '#2E303A')
      neckGrad.addColorStop(0.55, '#3A3D49')
      neckGrad.addColorStop(1, '#1A1B21')
    }
    ctx.fillStyle = neckGrad
    ctx.beginPath()
    ctx.moveTo(centerX - neckTopW / 2, neckTopY)
    ctx.lineTo(centerX + neckTopW / 2, neckTopY)
    ctx.lineTo(centerX + neckBotW / 2, footY + 1 * uiScale)
    ctx.lineTo(centerX - neckBotW / 2, footY + 1 * uiScale)
    ctx.closePath()
    ctx.fill()

    // Subtle neck shadow directly beneath monitor chin
    const neckShadow = ctx.createLinearGradient(0, neckTopY, 0, neckTopY + 14 * uiScale)
    neckShadow.addColorStop(0, 'rgba(0, 0, 0, 0.52)')
    neckShadow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = neckShadow
    ctx.fillRect(centerX - neckBotW / 2, neckTopY, neckBotW, 14 * uiScale)

    // Wide low-profile stand base
    const footGrad = ctx.createLinearGradient(footX, footY, footX + footW, footY)
    if (isSilver) {
      footGrad.addColorStop(0, '#94A3B8')
      footGrad.addColorStop(0.2, '#E2E8F0')
      footGrad.addColorStop(0.5, '#F8FAFC')
      footGrad.addColorStop(0.8, '#E2E8F0')
      footGrad.addColorStop(1, '#94A3B8')
    } else {
      footGrad.addColorStop(0, '#18191F')
      footGrad.addColorStop(0.2, '#2B2D36')
      footGrad.addColorStop(0.5, '#3E414E')
      footGrad.addColorStop(0.8, '#2B2D36')
      footGrad.addColorStop(1, '#18191F')
    }
    ctx.fillStyle = footGrad
    drawRoundedRectPath(ctx, footX, footY, footW, footH, 4.5 * uiScale)
    ctx.fill()

    ctx.strokeStyle = isSilver ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.16)'
    ctx.lineWidth = 1 * uiScale
    drawRoundedRectPath(ctx, footX, footY, footW, footH, 4.5 * uiScale)
    ctx.stroke()
    ctx.restore()

    // Optional ambient drop shadow behind the display panel
    if (shadowEnabled && shadowIntensity > 0) {
      const s = shadowIntensity / 100
      ctx.save()
      ctx.shadowColor = `rgba(0, 0, 0, ${(0.28 + 0.44 * s).toFixed(2)})`
      ctx.shadowBlur = 22 + 56 * s
      ctx.shadowOffsetY = 12 + 18 * s
      ctx.fillStyle = '#09090B'
      drawRoundedRectPath(ctx, monX, monY, monW, monH, monR)
      ctx.fill()
      ctx.restore()
    }

    ctx.save()
    // Outer sleek aluminum / matte-black monitor chassis
    const monGrad = ctx.createLinearGradient(monX, monY, monX, monY + monH)
    if (isSilver) {
      monGrad.addColorStop(0, '#E4E4E7')
      monGrad.addColorStop(0.85, '#CBD5E1')
      monGrad.addColorStop(1, '#B8C4D4')
    } else {
      monGrad.addColorStop(0, '#26272E')
      monGrad.addColorStop(0.85, '#14151A')
      monGrad.addColorStop(1, '#1B1C22')
    }
    ctx.fillStyle = monGrad
    drawRoundedRectPath(ctx, monX, monY, monW, monH, monR)
    ctx.fill()

    // Inner deep matte-black ultra-thin bezel around screen
    ctx.fillStyle = '#060709'
    drawRoundedRectPath(
      ctx,
      monX + 3 * uiScale,
      monY + 3 * uiScale,
      monW - 6 * uiScale,
      monH - 6 * uiScale,
      Math.max(10 * uiScale, monR - 3 * uiScale)
    )
    ctx.fill()

    // Subtle metallic chin accent strip
    const chinH = Math.max(4 * uiScale, chinB - 7 * uiScale)
    const chinY = outerY + outerH + 4 * uiScale
    const chinGrad = ctx.createLinearGradient(monX, chinY, monX + monW, chinY)
    if (isSilver) {
      chinGrad.addColorStop(0, 'rgba(226, 232, 240, 0.9)')
      chinGrad.addColorStop(0.5, 'rgba(248, 250, 252, 0.95)')
      chinGrad.addColorStop(1, 'rgba(203, 213, 225, 0.9)')
    } else {
      chinGrad.addColorStop(0, 'rgba(255, 255, 255, 0.03)')
      chinGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.065)')
      chinGrad.addColorStop(1, 'rgba(255, 255, 255, 0.03)')
    }
    ctx.fillStyle = chinGrad
    ctx.fillRect(monX + 6 * uiScale, chinY, monW - 12 * uiScale, chinH)

    // Tiny subtle top bezel webcam dot
    const camX = centerX
    const camY = outerY - topB * 0.48
    ctx.beginPath()
    ctx.arc(camX, camY, 2.5 * uiScale, 0, Math.PI * 2)
    ctx.fillStyle = '#181B22'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(camX, camY, 1.05 * uiScale, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.72)'
    ctx.fill()

    // Crisp outer edge highlight
    ctx.strokeStyle = isSilver ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.14)'
    ctx.lineWidth = 1.5 * uiScale
    drawRoundedRectPath(ctx, monX, monY, monW, monH, monR)
    ctx.stroke()
    ctx.restore()
  }
}

function drawDeviceMockupForeground(
  ctx: CanvasRenderingContext2D,
  kind: DeviceFrameKind,
  outerX: number,
  outerY: number,
  outerW: number,
  uiScale: number
) {
  if (kind === 'macbook-pro') {
    const notchW = Math.min(130 * uiScale, outerW * 0.14)
    const notchH = 18 * uiScale
    const nx = outerX + (outerW - notchW) / 2
    const ny = outerY - 1
    ctx.save()
    ctx.fillStyle = '#070709'
    ctx.beginPath()
    ctx.moveTo(nx - 6 * uiScale, ny)
    ctx.lineTo(nx + notchW + 6 * uiScale, ny)
    ctx.quadraticCurveTo(nx + notchW, ny, nx + notchW, ny + 6 * uiScale)
    ctx.lineTo(nx + notchW, ny + notchH - 6 * uiScale)
    ctx.quadraticCurveTo(nx + notchW, ny + notchH, nx + notchW - 6 * uiScale, ny + notchH)
    ctx.lineTo(nx + 6 * uiScale, ny + notchH)
    ctx.quadraticCurveTo(nx, ny + notchH, nx, ny + notchH - 6 * uiScale)
    ctx.lineTo(nx, ny + 6 * uiScale)
    ctx.quadraticCurveTo(nx, ny, nx - 6 * uiScale, ny)
    ctx.closePath()
    ctx.fill()

    ctx.beginPath()
    ctx.arc(outerX + outerW / 2, ny + notchH * 0.5, 3 * uiScale, 0, Math.PI * 2)
    ctx.fillStyle = '#1E293B'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(outerX + outerW / 2, ny + notchH * 0.5, 1.3 * uiScale, 0, Math.PI * 2)
    ctx.fillStyle = '#38BDF8'
    ctx.fill()
    ctx.restore()
  }
}

/**
 * Projects an offscreen composite device+screen canvas onto target ctx with clean
 * horizontal/vertical trapezoid foreshortening (2px vertical strips for razor-sharp UI text).
 */
function renderPerspectiveProjectedComposite(
  targetCtx: CanvasRenderingContext2D,
  srcCanvas: HTMLCanvasElement,
  canvasW: number,
  canvasH: number,
  yaw: number,
  pitch: number
) {
  const sliceW = 2
  const cx = canvasW / 2
  const cy = canvasH / 2
  const maxWidth = canvasW
  const foreshortenX = Math.max(0.84, 1 - Math.abs(yaw) * 0.45)
  const totalOutW = maxWidth * foreshortenX
  const outStartX = cx - totalOutW / 2

  targetCtx.save()
  targetCtx.imageSmoothingEnabled = true
  targetCtx.imageSmoothingQuality = 'high'

  // Subtle directional studio shadow shifted toward receded edge
  targetCtx.save()
  targetCtx.globalAlpha = 0.24
  targetCtx.filter = 'blur(18px)'
  targetCtx.drawImage(
    srcCanvas,
    cx - (maxWidth * foreshortenX) / 2 + yaw * 65,
    18 + Math.abs(pitch) * 30,
    maxWidth * foreshortenX,
    canvasH * 0.98
  )
  targetCtx.restore()

  for (let x = 0; x < maxWidth; x += sliceW) {
    const sw = Math.min(sliceW, maxWidth - x)
    const u = (x + sw * 0.5) / maxWidth // 0..1
    const centeredU = u - 0.5 // -0.5..+0.5
    // Near side taller (>1.0), far side subtly smaller (<1.0)
    const scaleY = Math.max(0.78, Math.min(1.12, 1 - yaw * centeredU * 0.55 - Math.abs(pitch) * 0.04))
    const dstX = outStartX + u * totalOutW - (sw * foreshortenX) / 2
    const dstW = sw * foreshortenX + 0.65
    const dstH = canvasH * scaleY
    const dstY = cy - dstH / 2 + pitch * centeredU * 48

    targetCtx.drawImage(srcCanvas, x, 0, sw, canvasH, dstX, dstY, dstW, dstH)
  }
  targetCtx.restore()
}
