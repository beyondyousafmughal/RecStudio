import { FreezeFrameItem, mapTimelineToSourceTime } from './timelineEdit'

export interface BlurNormRegion {
  normX: number
  normY: number
  normW: number
  normH: number
}

export interface AutoDetectBlurRangeParams {
  videoUrl: string
  region: BlurNormRegion
  anchorTimelineMs: number
  timelineDurationMs: number
  sourceDurationMs: number
  freezeFrames?: FreezeFrameItem[]
  signal?: AbortSignal
  onProgress?: (info: { phase: 'backward' | 'forward'; pct: number }) => void
}

export interface AutoDetectBlurRangeResult {
  startMs: number
  endMs: number
}

const SAMPLE_SIZE = 48
const STEP_MS = 400
const BINARY_SEARCH_STEPS = 3
const MAD_THRESHOLD = 18
const SAFETY_PADDING_MS = 100
const MIN_BLUR_SPAN_MS = 250
const MAX_SCAN_WINDOW_MS = 300_000

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Blur range detection cancelled', 'AbortError')
  }
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function waitForOffscreenVideoReady(video: HTMLVideoElement, signal?: AbortSignal): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      video.removeEventListener('loadeddata', onReady)
      video.removeEventListener('canplay', onReady)
      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
    }
    const onReady = () => {
      if (settled || video.videoWidth <= 0 || video.videoHeight <= 0) return
      settled = true
      cleanup()
      resolve()
    }
    const onError = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('Failed to load offscreen video for blur detection'))
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new DOMException('Blur range detection cancelled', 'AbortError'))
    }
    video.addEventListener('loadeddata', onReady)
    video.addEventListener('canplay', onReady)
    video.addEventListener('error', onError)
    signal?.addEventListener('abort', onAbort)
    setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      if (video.readyState >= 2 && video.videoWidth > 0) resolve()
      else reject(new Error('Timed out waiting for offscreen video frame'))
    }, 6000)
  })
}

function seekOffscreenVideo(
  video: HTMLVideoElement,
  targetSec: number,
  signal?: AbortSignal
): Promise<void> {
  throwIfAborted(signal)
  if (Math.abs(video.currentTime - targetSec) < 0.008 && video.readyState >= 2) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked)
      signal?.removeEventListener('abort', onAbort)
    }
    const onSeeked = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new DOMException('Blur range detection cancelled', 'AbortError'))
    }
    video.addEventListener('seeked', onSeeked)
    signal?.addEventListener('abort', onAbort)
    video.currentTime = Math.max(0, targetSec)
    setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }, 600)
  })
}

function computeRegionMAD(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let diffSum = 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i += 4) {
    diffSum +=
      Math.abs(a[i] - b[i]) +
      Math.abs(a[i + 1] - b[i + 1]) +
      Math.abs(a[i + 2] - b[i + 2])
  }
  const pixelCount = Math.max(1, len / 4)
  return diffSum / (pixelCount * 3)
}

/**
 * Analyzes an offscreen copy of the recording video around `anchorTimelineMs` to pinpoint
 * when the normalized privacy blur region first appears (`startMs`) and disappears (`endMs`).
 */
export async function autoDetectBlurRange({
  videoUrl,
  region,
  anchorTimelineMs,
  timelineDurationMs,
  sourceDurationMs,
  freezeFrames = [],
  signal,
  onProgress,
}: AutoDetectBlurRangeParams): Promise<AutoDetectBlurRangeResult> {
  throwIfAborted(signal)

  const maxTimelineMs = Math.max(MIN_BLUR_SPAN_MS, timelineDurationMs)
  const clampedAnchorMs = Math.max(0, Math.min(maxTimelineMs, anchorTimelineMs))
  const maxSourceSec = Math.max(0.05, sourceDurationMs / 1000)

  const video = document.createElement('video')
  video.src = videoUrl
  video.muted = true
  video.preload = 'auto'
  video.playsInline = true

  const canvas = document.createElement('canvas')
  canvas.width = SAMPLE_SIZE
  canvas.height = SAMPLE_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    throw new Error('Could not initialize offscreen analysis canvas')
  }

  try {
    await waitForOffscreenVideoReady(video, signal)
    throwIfAborted(signal)

    const vw = Math.max(1, video.videoWidth)
    const vh = Math.max(1, video.videoHeight)
    const sx = Math.max(0, Math.min(vw - 1, region.normX * vw))
    const sy = Math.max(0, Math.min(vh - 1, region.normY * vh))
    const sw = Math.max(1, Math.min(vw - sx, region.normW * vw))
    const sh = Math.max(1, Math.min(vh - sy, region.normH * vh))

    const pixelCache = new Map<number, Uint8ClampedArray>()

    const sampleAtTimelineMs = async (tMs: number): Promise<Uint8ClampedArray> => {
      throwIfAborted(signal)
      const clampedMs = Math.max(0, Math.min(maxTimelineMs, Math.round(tMs)))
      const srcMs = mapTimelineToSourceTime(clampedMs, freezeFrames).srcMs
      const roundedSrcMs = Math.round(srcMs)
      const cached = pixelCache.get(roundedSrcMs)
      if (cached) return cached

      const targetSec = Math.max(0, Math.min(maxSourceSec, roundedSrcMs / 1000))
      await seekOffscreenVideo(video, targetSec, signal)
      throwIfAborted(signal)

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
      const data = new Uint8ClampedArray(ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data)
      pixelCache.set(roundedSrcMs, data)
      await yieldToMainThread()
      return data
    }

    const refPixels = await sampleAtTimelineMs(clampedAnchorMs)

    const minScanMs = Math.max(0, clampedAnchorMs - MAX_SCAN_WINDOW_MS)
    const maxScanMs = Math.min(maxTimelineMs, clampedAnchorMs + MAX_SCAN_WINDOW_MS)
    const totalSpanForPct = Math.max(1, maxScanMs - minScanMs)

    // 1. Backward Scan (find startTime)
    let backLastMatchMs = clampedAnchorMs
    let backFirstMismatchMs: number | null = null
    let probeMs = clampedAnchorMs - STEP_MS

    while (backLastMatchMs > minScanMs) {
      const targetMs = Math.max(minScanMs, probeMs)
      const px = await sampleAtTimelineMs(targetMs)
      const mad = computeRegionMAD(refPixels, px)
      onProgress?.({
        phase: 'backward',
        pct: Math.min(48, Math.round(((clampedAnchorMs - targetMs) / totalSpanForPct) * 100)),
      })

      if (mad > MAD_THRESHOLD) {
        backFirstMismatchMs = targetMs
        break
      }
      backLastMatchMs = targetMs
      if (targetMs <= minScanMs) break
      probeMs = targetMs - STEP_MS
    }

    let detectedStartMs = backLastMatchMs
    if (backFirstMismatchMs !== null) {
      let lo = backFirstMismatchMs
      let hi = backLastMatchMs
      for (let step = 0; step < BINARY_SEARCH_STEPS; step++) {
        const mid = Math.round((lo + hi) * 0.5)
        const px = await sampleAtTimelineMs(mid)
        if (computeRegionMAD(refPixels, px) > MAD_THRESHOLD) {
          lo = mid
        } else {
          hi = mid
        }
      }
      detectedStartMs = hi
    }

    // 2. Forward Scan (find endTime)
    let fwdLastMatchMs = clampedAnchorMs
    let fwdFirstMismatchMs: number | null = null
    probeMs = clampedAnchorMs + STEP_MS

    while (fwdLastMatchMs < maxScanMs) {
      const targetMs = Math.min(maxScanMs, probeMs)
      const px = await sampleAtTimelineMs(targetMs)
      const mad = computeRegionMAD(refPixels, px)
      onProgress?.({
        phase: 'forward',
        pct: Math.min(98, 50 + Math.round(((targetMs - clampedAnchorMs) / totalSpanForPct) * 100)),
      })

      if (mad > MAD_THRESHOLD) {
        fwdFirstMismatchMs = targetMs
        break
      }
      fwdLastMatchMs = targetMs
      if (targetMs >= maxScanMs) break
      probeMs = targetMs + STEP_MS
    }

    let detectedEndMs = fwdLastMatchMs
    if (fwdFirstMismatchMs !== null) {
      let lo = fwdLastMatchMs
      let hi = fwdFirstMismatchMs
      for (let step = 0; step < BINARY_SEARCH_STEPS; step++) {
        const mid = Math.round((lo + hi) * 0.5)
        const px = await sampleAtTimelineMs(mid)
        if (computeRegionMAD(refPixels, px) > MAD_THRESHOLD) {
          hi = mid
        } else {
          lo = mid
        }
      }
      detectedEndMs = lo
    }

    // 3. Apply -0.1s / +0.1s safety padding and clamp cleanly
    let finalStartMs = Math.max(0, Math.round(detectedStartMs - SAFETY_PADDING_MS))
    let finalEndMs = Math.min(maxTimelineMs, Math.round(detectedEndMs + SAFETY_PADDING_MS))
    if (finalEndMs - finalStartMs < MIN_BLUR_SPAN_MS) {
      if (finalStartMs + MIN_BLUR_SPAN_MS <= maxTimelineMs) {
        finalEndMs = finalStartMs + MIN_BLUR_SPAN_MS
      } else {
        finalEndMs = maxTimelineMs
        finalStartMs = Math.max(0, finalEndMs - MIN_BLUR_SPAN_MS)
      }
    }

    onProgress?.({ phase: 'forward', pct: 100 })
    return { startMs: finalStartMs, endMs: finalEndMs }
  } finally {
    try {
      video.pause()
      video.removeAttribute('src')
      video.load()
    } catch {
      // ignore cleanup errors
    }
    canvas.width = 0
    canvas.height = 0
  }
}
