import type { ClickPoint } from './autoZoom'

export type SpeedMultiplier = 1 | 2 | 4 | 8

export interface CutRange {
  id: string
  startMs: number
  endMs: number
  reason?: 'silence' | 'manual'
}

export interface SpeedRange {
  id: string
  startMs: number
  endMs: number
  speed: SpeedMultiplier
}

export interface FreezeFrameItem {
  id: string
  sourceMs: number
  durationMs: number // 500..10000ms (default 2500ms)
  slowZoomDrift?: boolean // optional 1.0x -> 1.06x gentle cinematic push-in
}

export interface EditedSegment {
  srcStartMs: number
  srcEndMs: number
  speed: SpeedMultiplier
  outStartMs: number
  outEndMs: number
  isFreeze?: boolean
  freezeId?: string
  slowZoomDrift?: boolean
}

/**
 * Pure virtual-to-source time mapper across Preview Playback, Scrubbing, Overlays & MP4 Export.
 * Maps virtual timeline timestamp [0 .. sourceDurationMs + sum(freeze.durationMs)] -> source video ms.
 */
export function mapTimelineToSourceTime(
  timelineMs: number,
  freezeFrames: FreezeFrameItem[]
): {
  srcMs: number
  isFreeze: boolean
  activeFreeze: FreezeFrameItem | null
  freezeProgress: number
} {
  const safeT = Number.isFinite(timelineMs) ? Math.max(0, timelineMs) : 0
  if (!Array.isArray(freezeFrames) || freezeFrames.length === 0) {
    return { srcMs: safeT, isFreeze: false, activeFreeze: null, freezeProgress: 0 }
  }
  const ordered = [...freezeFrames].sort((a, b) => a.sourceMs - b.sourceMs)
  let priorFreezeMs = 0
  for (const f of ordered) {
    const dur = Math.max(100, f.durationMs)
    const virtualStart = f.sourceMs + priorFreezeMs
    if (safeT < virtualStart) {
      return {
        srcMs: Math.max(0, safeT - priorFreezeMs),
        isFreeze: false,
        activeFreeze: null,
        freezeProgress: 0,
      }
    }
    if (safeT <= virtualStart + dur) {
      return {
        srcMs: Math.max(0, f.sourceMs),
        isFreeze: true,
        activeFreeze: f,
        freezeProgress: Math.max(0, Math.min(1, (safeT - virtualStart) / dur)),
      }
    }
    priorFreezeMs += dur
  }
  return {
    srcMs: Math.max(0, safeT - priorFreezeMs),
    isFreeze: false,
    activeFreeze: null,
    freezeProgress: 0,
  }
}

export function mapSourceToTimelineTime(
  srcMs: number,
  freezeFrames: FreezeFrameItem[]
): number {
  const safeSrc = Number.isFinite(srcMs) ? Math.max(0, srcMs) : 0
  if (!Array.isArray(freezeFrames) || freezeFrames.length === 0) return safeSrc
  let extra = 0
  for (const f of freezeFrames) {
    if (f.sourceMs <= safeSrc) extra += Math.max(100, f.durationMs)
  }
  return safeSrc + extra
}

export function getTotalTimelineDurationMs(
  sourceDurationMs: number,
  freezeFrames: FreezeFrameItem[]
): number {
  const base = Number.isFinite(sourceDurationMs) && sourceDurationMs > 0 ? sourceDurationMs : 1000
  if (!Array.isArray(freezeFrames) || freezeFrames.length === 0) return base
  return base + freezeFrames.reduce((acc, f) => acc + Math.max(100, f.durationMs), 0)
}

/**
 * Analyzes pre-computed RMS energy windows (from main-process FFmpeg) for silent gaps > 1.5s
 * where no mouse clicks occur.
 */
export function detectSilenceCutsFromRms(
  rmsWindows: number[],
  windowMs: number,
  totalDurationMs: number,
  clicks: ClickPoint[],
  options?: {
    minSilenceMs?: number
    rmsThreshold?: number
    clickGuardMs?: number
  }
): CutRange[] {
  if (
    !Array.isArray(rmsWindows) ||
    rmsWindows.length === 0 ||
    !Number.isFinite(totalDurationMs) ||
    totalDurationMs <= 2000
  ) {
    return []
  }

  const safeClicks = Array.isArray(clicks) ? clicks : []
  const minSilenceMs = options?.minSilenceMs ?? 1500
  const rmsThreshold = options?.rmsThreshold ?? 0.014
  const clickGuardMs = options?.clickGuardMs ?? 350
  const safeWinMs = windowMs > 0 ? windowMs : 50

  const isWindowSilent = (wIdx: number): boolean => {
    const rms = rmsWindows[wIdx]
    if (typeof rms !== 'number' || !Number.isFinite(rms) || rms >= rmsThreshold) return false

    const tMs = (wIdx + 0.5) * safeWinMs
    for (const c of safeClicks) {
      if (Math.abs(c.ts - tMs) <= clickGuardMs) return false
    }
    return true
  }

  const cuts: CutRange[] = []
  let runStartW: number | null = null

  for (let w = 0; w < rmsWindows.length; w++) {
    const silent = isWindowSilent(w)
    if (silent && runStartW === null) {
      runStartW = w
    } else if (!silent && runStartW !== null) {
      const startMs = runStartW * safeWinMs + 150
      const endMs = w * safeWinMs - 150
      if (endMs - startMs >= minSilenceMs) {
        cuts.push({
          id: `silence-${cuts.length}`,
          startMs: Math.max(0, startMs),
          endMs: Math.min(totalDurationMs, endMs),
          reason: 'silence',
        })
      }
      runStartW = null
    }
  }

  if (runStartW !== null) {
    const startMs = runStartW * safeWinMs + 150
    const endMs = Math.min(totalDurationMs, rmsWindows.length * safeWinMs)
    if (endMs - startMs >= minSilenceMs) {
      cuts.push({
        id: `silence-${cuts.length}`,
        startMs: Math.max(0, startMs),
        endMs,
        reason: 'silence',
      })
    }
  }

  return cuts
}

/**
 * Analyzes a decoded AudioBuffer for silent gaps > 1.5s where no mouse clicks occur.
 */
export function detectSilenceCutsFromAudio(
  audio: AudioBuffer | null,
  totalDurationMs: number,
  clicks: ClickPoint[],
  options?: {
    minSilenceMs?: number
    rmsThreshold?: number
    clickGuardMs?: number
  }
): CutRange[] {
  if (
    !audio ||
    audio.length === 0 ||
    !Number.isFinite(totalDurationMs) ||
    totalDurationMs <= 2000
  ) {
    return []
  }
  const safeClicks = Array.isArray(clicks) ? clicks : []

  const minSilenceMs = options?.minSilenceMs ?? 1500
  const rmsThreshold = options?.rmsThreshold ?? 0.014
  const clickGuardMs = options?.clickGuardMs ?? 350

  const sampleRate = audio.sampleRate
  const windowSamples = Math.max(1, Math.floor(sampleRate * 0.05)) // 50ms windows
  const ch0 = audio.getChannelData(0)
  const ch1 = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null
  const numWindows = Math.floor(audio.length / windowSamples)

  const isWindowSilent = (wIdx: number): boolean => {
    const start = wIdx * windowSamples
    const end = Math.min(audio.length, start + windowSamples)
    let sumSq = 0
    for (let i = start; i < end; i++) {
      const s = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i]
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start))
    if (rms >= rmsThreshold) return false

    const tMs = ((start + end) * 0.5 / sampleRate) * 1000
    for (const c of safeClicks) {
      if (Math.abs(c.ts - tMs) <= clickGuardMs) return false
    }
    return true
  }

  const cuts: CutRange[] = []
  let runStartW: number | null = null

  for (let w = 0; w < numWindows; w++) {
    const silent = isWindowSilent(w)
    if (silent && runStartW === null) {
      runStartW = w
    } else if (!silent && runStartW !== null) {
      const startMs = runStartW * 50 + 150
      const endMs = w * 50 - 150
      if (endMs - startMs >= minSilenceMs) {
        cuts.push({
          id: `silence-${cuts.length}`,
          startMs: Math.max(0, startMs),
          endMs: Math.min(totalDurationMs, endMs),
          reason: 'silence',
        })
      }
      runStartW = null
    }
  }

  if (runStartW !== null) {
    const startMs = runStartW * 50 + 150
    const endMs = Math.min(totalDurationMs, numWindows * 50)
    if (endMs - startMs >= minSilenceMs) {
      cuts.push({
        id: `silence-${cuts.length}`,
        startMs: Math.max(0, startMs),
        endMs,
        reason: 'silence',
      })
    }
  }

  return cuts
}

/**
 * Merges overlapping or adjacent CutRanges in sorted order.
 */
export function mergeCutRanges(cuts: CutRange[], totalDurationMs: number): CutRange[] {
  if (cuts.length === 0) return []
  const sorted = [...cuts]
    .map((c) => ({
      ...c,
      startMs: Math.max(0, Math.min(totalDurationMs, c.startMs)),
      endMs: Math.max(0, Math.min(totalDurationMs, c.endMs)),
    }))
    .filter((c) => c.endMs - c.startMs >= 50)
    .sort((a, b) => a.startMs - b.startMs)

  const merged: CutRange[] = []
  for (const c of sorted) {
    const prev = merged[merged.length - 1]
    if (prev && c.startMs <= prev.endMs + 40) {
      prev.endMs = Math.max(prev.endMs, c.endMs)
    } else {
      merged.push({ ...c })
    }
  }
  return merged
}

/**
 * Builds the continuous output timeline from source duration, cut ranges, and speed ranges.
 */
export function buildEditedTimeline(
  totalDurationMs: number,
  cuts: CutRange[],
  speedRanges: SpeedRange[],
  extraSplitsMs: number[] = [],
  freezeFrames: FreezeFrameItem[] = []
): { segments: EditedSegment[]; editedDurationMs: number } {
  const safeDur =
    Number.isFinite(totalDurationMs) && totalDurationMs > 0
      ? Math.max(100, totalDurationMs)
      : 100
  const safeCuts = Array.isArray(cuts) ? cuts : []
  const safeSpeeds = Array.isArray(speedRanges) ? speedRanges : []
  const safeFreezes = [...(Array.isArray(freezeFrames) ? freezeFrames : [])]
    .filter((f) => Number.isFinite(f.sourceMs) && Number.isFinite(f.durationMs) && f.durationMs >= 100)
    .sort((a, b) => a.sourceMs - b.sourceMs)
  const mergedCuts = mergeCutRanges(safeCuts, safeDur)

  // 1. Subtract cut intervals to get kept intervals
  const kept: Array<{ startMs: number; endMs: number }> = []
  let cursor = 0
  for (const cut of mergedCuts) {
    if (cut.startMs > cursor) {
      kept.push({ startMs: cursor, endMs: cut.startMs })
    }
    cursor = Math.max(cursor, cut.endMs)
  }
  if (cursor < safeDur) {
    kept.push({ startMs: cursor, endMs: safeDur })
  }

  // Fallback if entire video were cut
  if (kept.length === 0) {
    kept.push({ startMs: 0, endMs: Math.min(500, safeDur) })
  }

  // 2. Collect all split points from speed ranges, user splits, and freeze points
  const splitPts = new Set<number>()
  for (const sr of safeSpeeds) {
    splitPts.add(Math.max(0, Math.min(safeDur, sr.startMs)))
    splitPts.add(Math.max(0, Math.min(safeDur, sr.endMs)))
  }
  for (const sp of extraSplitsMs) {
    if (Number.isFinite(sp) && sp > 0 && sp < safeDur) {
      splitPts.add(sp)
    }
  }
  for (const f of safeFreezes) {
    if (f.sourceMs >= 0 && f.sourceMs <= safeDur) {
      splitPts.add(f.sourceMs)
    }
  }

  const segments: EditedSegment[] = []
  let outCursor = 0
  const emittedFreezeIds = new Set<string>()

  // Handle freeze frames anchored right at t=0
  for (const f of safeFreezes) {
    if (f.sourceMs <= 5 && !emittedFreezeIds.has(f.id)) {
      emittedFreezeIds.add(f.id)
      const dur = Math.max(100, f.durationMs)
      segments.push({
        srcStartMs: f.sourceMs,
        srcEndMs: f.sourceMs,
        speed: 1,
        outStartMs: outCursor,
        outEndMs: outCursor + dur,
        isFreeze: true,
        freezeId: f.id,
        slowZoomDrift: f.slowZoomDrift,
      })
      outCursor += dur
    }
  }

  for (const interval of kept) {
    const pts = [interval.startMs]
    for (const p of splitPts) {
      if (p > interval.startMs && p < interval.endMs) {
        pts.push(p)
      }
    }
    pts.push(interval.endMs)
    pts.sort((a, b) => a - b)

    for (let i = 0; i < pts.length - 1; i++) {
      const s0 = pts[i]
      const s1 = pts[i + 1]
      if (s1 - s0 >= 5) {
        const mid = (s0 + s1) * 0.5
        const speed = getSpeedAtSourceTime(mid, safeSpeeds)
        const outDur = (s1 - s0) / speed
        segments.push({
          srcStartMs: s0,
          srcEndMs: s1,
          speed,
          outStartMs: outCursor,
          outEndMs: outCursor + outDur,
        })
        outCursor += outDur
      }

      // Insert any freeze frames anchored at the end of this sub-segment
      for (const f of safeFreezes) {
        if (!emittedFreezeIds.has(f.id) && Math.abs(f.sourceMs - s1) <= 5) {
          emittedFreezeIds.add(f.id)
          const dur = Math.max(100, f.durationMs)
          segments.push({
            srcStartMs: f.sourceMs,
            srcEndMs: f.sourceMs,
            speed: 1,
            outStartMs: outCursor,
            outEndMs: outCursor + dur,
            isFreeze: true,
            freezeId: f.id,
            slowZoomDrift: f.slowZoomDrift,
          })
          outCursor += dur
        }
      }
    }
  }

  return {
    segments,
    editedDurationMs: Math.max(100, outCursor),
  }
}

export function getSpeedAtSourceTime(
  srcMs: number,
  speedRanges: SpeedRange[]
): SpeedMultiplier {
  // Latest added matching range wins
  for (let i = speedRanges.length - 1; i >= 0; i--) {
    const sr = speedRanges[i]
    if (srcMs >= sr.startMs && srcMs <= sr.endMs) {
      return sr.speed
    }
  }
  return 1
}

export function findCutAtSourceTime(srcMs: number, cuts: CutRange[]): CutRange | null {
  for (const c of cuts) {
    if (srcMs >= c.startMs && srcMs < c.endMs - 20) {
      return c
    }
  }
  return null
}

export function outputTimeToSourceTime(
  outMs: number,
  segments: EditedSegment[]
): {
  srcMs: number
  speed: SpeedMultiplier
  isFreeze: boolean
  freezeId?: string
  freezeProgress: number
  slowZoomDrift?: boolean
} {
  if (segments.length === 0) {
    return { srcMs: outMs, speed: 1, isFreeze: false, freezeProgress: 0 }
  }
  if (outMs <= segments[0].outStartMs) {
    const first = segments[0]
    return {
      srcMs: first.srcStartMs,
      speed: first.speed,
      isFreeze: Boolean(first.isFreeze),
      freezeId: first.freezeId,
      freezeProgress: 0,
      slowZoomDrift: first.slowZoomDrift,
    }
  }
  for (const seg of segments) {
    if (outMs <= seg.outEndMs) {
      if (seg.isFreeze) {
        const span = Math.max(1, seg.outEndMs - seg.outStartMs)
        return {
          srcMs: seg.srcStartMs,
          speed: 1,
          isFreeze: true,
          freezeId: seg.freezeId,
          freezeProgress: Math.max(0, Math.min(1, (outMs - seg.outStartMs) / span)),
          slowZoomDrift: seg.slowZoomDrift,
        }
      }
      const delta = Math.max(0, outMs - seg.outStartMs)
      return {
        srcMs: Math.min(seg.srcEndMs, seg.srcStartMs + delta * seg.speed),
        speed: seg.speed,
        isFreeze: false,
        freezeProgress: 0,
      }
    }
  }
  const last = segments[segments.length - 1]
  return {
    srcMs: last.srcEndMs,
    speed: last.speed,
    isFreeze: Boolean(last.isFreeze),
    freezeId: last.freezeId,
    freezeProgress: last.isFreeze ? 1 : 0,
    slowZoomDrift: last.slowZoomDrift,
  }
}

export function sourceTimeToOutputTime(
  srcMs: number,
  segments: EditedSegment[]
): number | null {
  for (const seg of segments) {
    if (seg.isFreeze) continue
    if (srcMs >= seg.srcStartMs && srcMs <= seg.srcEndMs) {
      return seg.outStartMs + (srcMs - seg.srcStartMs) / seg.speed
    }
  }
  return null
}

export interface Track1Clip {
  id: string
  startMs: number
  endMs: number
  isCut: boolean
  cutId?: string
  cutReason?: 'silence' | 'manual'
  speed: SpeedMultiplier
}

/**
 * Builds visual Track 1 clips partitioned at user split points and cut boundaries
 * so split segments can be selected, deleted (cut), or restored non-destructively.
 */
export function buildTrack1Clips(
  totalDurationMs: number,
  splitPointsMs: number[],
  cuts: CutRange[],
  speedRanges: SpeedRange[]
): Track1Clip[] {
  const safeDur = Number.isFinite(totalDurationMs) && totalDurationMs > 0 ? totalDurationMs : 1000
  const pts = new Set<number>([0, safeDur])

  for (const p of splitPointsMs) {
    if (Number.isFinite(p) && p > 40 && p < safeDur - 40) {
      pts.add(p)
    }
  }
  for (const c of cuts) {
    const s = Math.max(0, Math.min(safeDur, c.startMs))
    const e = Math.max(0, Math.min(safeDur, c.endMs))
    if (e - s > 20) {
      pts.add(s)
      pts.add(e)
    }
  }

  const sorted = Array.from(pts).sort((a, b) => a - b)
  const clips: Track1Clip[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const startMs = sorted[i]
    const endMs = sorted[i + 1]
    if (endMs - startMs < 20) continue
    const mid = (startMs + endMs) * 0.5
    const matchingCut = cuts.find((c) => mid >= c.startMs && mid <= c.endMs)
    clips.push({
      id: `clip-${Math.round(startMs)}-${Math.round(endMs)}`,
      startMs,
      endMs,
      isCut: Boolean(matchingCut),
      cutId: matchingCut?.id,
      cutReason: matchingCut?.reason,
      speed: getSpeedAtSourceTime(mid, speedRanges),
    })
  }
  return clips
}

/**
 * Safe deterministic fallback waveform for Track 3 when FFmpeg RMS windows are empty
 * or a silent/no-mic screen recording has no audio track.
 */
export function generateFallbackWaveform(
  totalDurationMs: number,
  clicks: ClickPoint[],
  barCount = 96
): number[] {
  const safeDur = Number.isFinite(totalDurationMs) && totalDurationMs > 0 ? totalDurationMs : 1000
  const bars: number[] = []
  const safeClicks = Array.isArray(clicks) ? clicks : []

  for (let i = 0; i < barCount; i++) {
    const tMs = ((i + 0.5) / barCount) * safeDur
    let energy = 0.14 + 0.09 * Math.abs(Math.sin(i * 0.57) * Math.cos(i * 0.23))
    for (const c of safeClicks) {
      const dist = Math.abs(c.ts - tMs)
      if (dist < 420) {
        energy = Math.max(energy, 0.72 * (1 - dist / 420) + 0.22)
      }
    }
    bars.push(Math.min(1, Math.max(0.08, energy)))
  }
  return bars
}
