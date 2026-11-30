import { EditedSegment, outputTimeToSourceTime } from './timelineEdit'
import { encodeAudioBufferToWav, pcmBytesToAudioBuffer } from './soundFx'

export type BuiltInMusicLoopId = 'lofi-focus' | 'ambient-tech' | 'soft-minimal'

export interface BackgroundMusicConfig {
  id: string
  sourceKind: 'preset' | 'file'
  presetId?: BuiltInMusicLoopId
  filePath?: string
  name: string
  volume: number // 0..100 (default 22)
  loop: boolean // default true
  fadeInSec: number // 0..3 (default 1.0)
  fadeOutSec: number // 0..3 (default 1.0)
  autoDuck: boolean // default true
  duckLevel: number // 10..60 (% of volume while speaking, default 28)
  startOffsetMs: number // timeline start offset (default 0)
  endOffsetMs?: number // optional timeline end cutoff
  sourceDurationMs?: number
  miniBars?: number[]
}

export interface SpeechDuckCurve {
  stepMs: number
  gains: number[] // [0..1] multiplier per step
}

export const BUILT_IN_MUSIC_LOOPS: Array<{
  id: BuiltInMusicLoopId
  name: string
  tagline: string
  bpm: number
}> = [
  { id: 'lofi-focus', name: 'Lo-Fi Focus', tagline: 'Warm Rhodes chords & mellow groove', bpm: 90 },
  { id: 'ambient-tech', name: 'Ambient Tech', tagline: 'Clean synth pulse & airy pads', bpm: 120 },
  { id: 'soft-minimal', name: 'Soft Minimal', tagline: 'Gentle felt keys & calm shimmer', bpm: 75 },
]

const loopMemoryCache = new Map<string, AudioBuffer>()

function scheduleTone(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  freq: number,
  startSec: number,
  durSec: number,
  peakGain: number,
  wave: OscillatorType,
  pan = 0,
  attackSec = 0.03
) {
  const osc = ctx.createOscillator()
  osc.type = wave
  osc.frequency.setValueAtTime(freq, startSec)

  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(Math.min(3400, freq * 4.5 + 320), startSec)

  const gain = ctx.createGain()
  const atk = Math.min(attackSec, durSec * 0.35)
  gain.gain.setValueAtTime(0.0001, startSec)
  gain.gain.linearRampToValueAtTime(peakGain, startSec + atk)
  gain.gain.exponentialRampToValueAtTime(0.0001, startSec + durSec)

  const panner = ctx.createStereoPanner()
  panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, pan)), startSec)

  osc.connect(filter)
  filter.connect(gain)
  gain.connect(panner)
  panner.connect(dest)

  osc.start(startSec)
  osc.stop(startSec + durSec + 0.02)
}

/**
 * Generates deterministic 8-second stereo royalty-free studio loops offline via OfflineAudioContext.
 */
export async function synthesizeBuiltInLoopOffline(
  presetId: BuiltInMusicLoopId,
  sampleRate = 48000
): Promise<AudioBuffer> {
  const durSec = 8.0
  const length = Math.floor(durSec * sampleRate)
  const offline = new OfflineAudioContext(2, length, sampleRate)

  const master = offline.createGain()
  master.gain.value = 0.55
  master.connect(offline.destination)

  if (presetId === 'lofi-focus') {
    // 4 chords x 2s each: Fmaj7 -> Em7 -> Dm7 -> Cmaj7
    const chords = [
      [174.61, 220.0, 261.63, 329.63],
      [164.81, 196.0, 246.94, 293.66],
      [146.83, 174.61, 220.0, 261.63],
      [130.81, 164.81, 196.0, 246.94],
    ]
    const bass = [87.31, 82.41, 73.42, 65.41]
    chords.forEach((notes, bar) => {
      const t = bar * 2.0
      scheduleTone(offline, master, bass[bar], t, 1.85, 0.22, 'sine', 0, 0.05)
      notes.forEach((f, idx) => {
        scheduleTone(
          offline,
          master,
          f,
          t + idx * 0.03,
          1.9,
          0.075,
          'triangle',
          idx % 2 === 0 ? -0.22 : 0.22,
          0.08
        )
      })
      // Soft melodic pickup on beat 3
      scheduleTone(offline, master, notes[3] * 2, t + 1.0, 0.75, 0.032, 'sine', 0.18, 0.04)
    })
  } else if (presetId === 'ambient-tech') {
    // Clean harmonic pads + gentle 120bpm plucked eighth arps (Am9 -> Fmaj7 -> Cmaj7 -> G6)
    const chords = [
      [220.0, 261.63, 329.63, 493.88],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 261.63, 329.63],
      [196.0, 246.94, 293.66, 329.63],
    ]
    chords.forEach((notes, bar) => {
      const tBar = bar * 2.0
      scheduleTone(offline, master, notes[0] * 0.5, tBar, 1.95, 0.14, 'sine', 0, 0.18)
      notes.forEach((f, idx) => {
        scheduleTone(offline, master, f, tBar, 1.95, 0.045, 'sine', (idx - 1.5) * 0.2, 0.25)
      })
      for (let step = 0; step < 8; step++) {
        const f = notes[step % notes.length] * (step % 4 === 3 ? 2 : 1)
        scheduleTone(
          offline,
          master,
          f,
          tBar + step * 0.25,
          0.28,
          step % 2 === 0 ? 0.065 : 0.04,
          'triangle',
          step % 2 === 0 ? -0.28 : 0.28,
          0.012
        )
      }
    })
  } else {
    // Soft Minimal: 2 warm 4-second felt piano harmonic progressions (Cadd9 -> G/B)
    const progressions = [
      [130.81, 196.0, 293.66, 329.63, 392.0],
      [123.47, 196.0, 293.66, 329.63, 440.0],
    ]
    progressions.forEach((notes, half) => {
      const tHalf = half * 4.0
      notes.forEach((f, idx) => {
        scheduleTone(
          offline,
          master,
          f,
          tHalf + idx * 0.38,
          3.2 - idx * 0.35,
          idx === 0 ? 0.16 : 0.065,
          'sine',
          (idx - 2) * 0.15,
          0.06
        )
      })
    })
  }

  const rendered = await offline.startRendering()

  // Apply tiny 12ms boundary taper so loop seams are click-free
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.012), Math.floor(rendered.length / 4))
  for (let c = 0; c < rendered.numberOfChannels; c++) {
    const ch = rendered.getChannelData(c)
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples
      ch[i] *= w
      ch[ch.length - 1 - i] *= w
    }
  }

  return rendered
}

export function extractMiniWaveformBars(buffer: AudioBuffer, barCount = 48): number[] {
  const ch0 = buffer.getChannelData(0)
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null
  const bars: number[] = []
  let peak = 0.001
  for (let b = 0; b < barCount; b++) {
    const s0 = Math.floor((b / barCount) * ch0.length)
    const s1 = Math.max(s0 + 1, Math.floor(((b + 1) / barCount) * ch0.length))
    const stride = Math.max(1, Math.floor((s1 - s0) / 40))
    let sumSq = 0
    let n = 0
    for (let i = s0; i < s1; i += stride) {
      const v = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i]
      sumSq += v * v
      n++
    }
    const rms = Math.sqrt(sumSq / Math.max(1, n))
    if (rms > peak) peak = rms
    bars.push(rms)
  }
  return bars.map((v) => Math.max(0.14, Math.min(1, v / peak)))
}

function parsePcmWavIntoAudioBuffer(
  ctx: BaseAudioContext,
  wavBytes: Uint8Array
): AudioBuffer | null {
  if (wavBytes.byteLength <= 44) return null
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength)
  const channels = view.getUint16(22, true) || 2
  const sampleRate = view.getUint32(24, true) || 48000
  const pcm = wavBytes.subarray(44)
  return pcmBytesToAudioBuffer(ctx, pcm, sampleRate, channels)
}

export async function loadBuiltInMusicLoop(
  ctx: BaseAudioContext,
  presetId: BuiltInMusicLoopId
): Promise<AudioBuffer> {
  const cacheKey = `${presetId}:${ctx.sampleRate}`
  const mem = loopMemoryCache.get(cacheKey)
  if (mem) return mem

  // Check Electron cached WAV in userData/studio-loops
  try {
    const cachedWav = await window.electronAPI?.readCachedMusicLoop?.(presetId)
    if (cachedWav && cachedWav.byteLength > 44) {
      const parsed = parsePcmWavIntoAudioBuffer(ctx, cachedWav)
      if (parsed) {
        loopMemoryCache.set(cacheKey, parsed)
        return parsed
      }
    }
  } catch {
    // ignore cache miss
  }

  // Generate offline deterministically and persist in userData
  const generated = await synthesizeBuiltInLoopOffline(presetId, ctx.sampleRate || 48000)
  loopMemoryCache.set(cacheKey, generated)
  try {
    const wavBytes = encodeAudioBufferToWav(generated)
    void window.electronAPI?.saveCachedMusicLoop?.(presetId, wavBytes)
  } catch {
    // ignore non-Electron save
  }
  return generated
}

export async function loadMusicBufferFromConfig(
  ctx: BaseAudioContext,
  config: BackgroundMusicConfig
): Promise<AudioBuffer | null> {
  if (config.sourceKind === 'preset' && config.presetId) {
    return loadBuiltInMusicLoop(ctx, config.presetId)
  }
  if (config.sourceKind === 'file' && config.filePath) {
    const res = await window.electronAPI?.loadMusicPcm?.(config.filePath).catch(() => null)
    if (!res || !res.pcm || res.pcm.byteLength < 4) return null
    return pcmBytesToAudioBuffer(ctx, res.pcm, res.sampleRate, res.channels)
  }
  return null
}

/**
 * Computes a smooth output-timeline speech ducking gain envelope [0..1]
 * with ~150ms natural attack dip and ~480ms gentle release recovery.
 */
export function computeSpeechDuckingCurve(params: {
  rmsWindows: number[]
  windowMs?: number
  segments: EditedSegment[]
  editedDurationMs: number
  autoDuck: boolean
  duckLevelPct: number // 10..60 (% of full volume when speaking)
}): SpeechDuckCurve {
  const { rmsWindows, windowMs = 50, segments, editedDurationMs, autoDuck, duckLevelPct } = params
  const stepMs = 50
  const totalSteps = Math.max(1, Math.ceil(Math.max(100, editedDurationMs) / stepMs))

  if (!autoDuck || !Array.isArray(rmsWindows) || rmsWindows.length === 0) {
    return { stepMs, gains: new Array(totalSteps).fill(1) }
  }

  let peak = 0
  for (let i = 0; i < rmsWindows.length; i++) {
    if (rmsWindows[i] > peak) peak = rmsWindows[i]
  }
  // If recording has no audible speech/voice track, safely keep music un-ducked
  if (peak < 0.015) {
    return { stepMs, gains: new Array(totalSteps).fill(1) }
  }

  const speechThreshold = Math.max(0.018, Math.min(0.065, peak * 0.22))
  const duckTarget = Math.max(0.1, Math.min(0.85, duckLevelPct / 100))

  // Asymmetric smoothing constants for 50ms discrete steps (~150ms attack, ~480ms release)
  const alphaAttack = 1 - Math.exp(-stepMs / 150)
  const alphaRelease = 1 - Math.exp(-stepMs / 480)

  const gains: number[] = new Array(totalSteps)
  let env = 1.0

  for (let i = 0; i < totalSteps; i++) {
    const outMs = (i + 0.5) * stepMs
    const mapped = outputTimeToSourceTime(outMs, segments)
    let isSpeaking = false
    if (!mapped.isFreeze) {
      const wIdx = Math.floor(mapped.srcMs / Math.max(1, windowMs))
      const rms = rmsWindows[Math.max(0, Math.min(rmsWindows.length - 1, wIdx))] ?? 0
      isSpeaking = rms >= speechThreshold
    }
    const target = isSpeaking ? duckTarget : 1.0
    const alpha = target < env ? alphaAttack : alphaRelease
    env = env + (target - env) * alpha
    gains[i] = env
  }

  return { stepMs, gains }
}

/**
 * Evaluates exact linear gain [0..1] for background music at output timeline `outMs`,
 * combining master volume, start/end trim fade-in/out, and smooth auto-ducking.
 */
export function evaluateMusicGainAtOutputTime(
  outMs: number,
  config: BackgroundMusicConfig,
  editedDurationMs: number,
  duckCurve: SpeechDuckCurve
): number {
  const startMs = Math.max(0, config.startOffsetMs || 0)
  const endMs = Math.max(
    startMs + 100,
    Math.min(editedDurationMs, config.endOffsetMs ?? editedDurationMs)
  )
  if (outMs < startMs || outMs > endMs) return 0

  const spanMs = endMs - startMs
  const fadeInMs = Math.min(spanMs * 0.45, Math.max(0, (config.fadeInSec ?? 1.0) * 1000))
  const fadeOutMs = Math.min(spanMs * 0.45, Math.max(0, (config.fadeOutSec ?? 1.0) * 1000))

  let fadeMult = 1.0
  if (fadeInMs > 10 && outMs - startMs < fadeInMs) {
    fadeMult = Math.min(fadeMult, (outMs - startMs) / fadeInMs)
  }
  if (fadeOutMs > 10 && endMs - outMs < fadeOutMs) {
    fadeMult = Math.min(fadeMult, (endMs - outMs) / fadeOutMs)
  }

  let duckMult = 1.0
  if (config.autoDuck && duckCurve.gains.length > 0) {
    const exact = outMs / duckCurve.stepMs
    const i0 = Math.max(0, Math.min(duckCurve.gains.length - 1, Math.floor(exact)))
    const i1 = Math.max(0, Math.min(duckCurve.gains.length - 1, i0 + 1))
    const t = Math.max(0, Math.min(1, exact - i0))
    duckMult = duckCurve.gains[i0] * (1 - t) + duckCurve.gains[i1] * t
  }

  const master = Math.max(0, Math.min(1, (config.volume ?? 22) / 100))
  return Math.max(0, master * Math.max(0, fadeMult) * duckMult)
}
