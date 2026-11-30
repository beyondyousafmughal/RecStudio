import type { ClickPoint, ClickSoundId, ScrollNavEvent, ZoomSegment } from './autoZoom'
import { EditedSegment, sourceTimeToOutputTime } from './timelineEdit'
import {
  BackgroundMusicConfig,
  SpeechDuckCurve,
  evaluateMusicGainAtOutputTime,
} from './musicEngine'

export interface ClickSoundPreset {
  id: ClickSoundId
  name: string
  hint: string
}

export const CLICK_SOUND_PRESETS: ClickSoundPreset[] = [
  { id: 'mac-trackpad', name: 'Mac Trackpad', hint: 'Crisp subtle Apple Force Touch click' },
  { id: 'crisp-pop', name: 'Crisp Pop', hint: 'Clean modern tutorial UI pop' },
  { id: 'mechanical-switch', name: 'Mechanical Switch', hint: 'Tactile studio key/mouse switch' },
  { id: 'mouse-micro', name: 'Mouse Micro-Switch', hint: 'Realistic sharp mouse button click' },
  { id: 'glass-tap', name: 'Glass Tap', hint: 'Sleek minimal Apple-style tap' },
  { id: 'soft-thock', name: 'Soft Thock', hint: 'Warm muted studio tap' },
  { id: 'bubble-blip', name: 'Bubble Blip', hint: 'Playful short-form / Reels click pop' },
]

let sharedAudioCtx: AudioContext | null = null
const cachedBuffers = new Map<string, AudioBuffer>()
let cachedSwoosh: AudioBuffer | null = null

function getSharedAudioCtx(): AudioContext {
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioContext({ sampleRate: 48000 })
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {})
  }
  return sharedAudioCtx
}

// Deterministic fast PRNG for crisp repeatable transients
function createRng(seed = 1337) {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Synthesizes 7 distinct 48kHz studio click sounds cleanly using layered transients,
 * filtered noise bursts, and resonant pitch envelopes (zero external asset files).
 */
export function createClickSoundBuffer(
  ctx: BaseAudioContext,
  soundId: ClickSoundId = 'mac-trackpad'
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000
  const rng = createRng(soundId.length * 9173 + soundId.charCodeAt(0) * 31)
  const noiseAt = () => rng() * 2 - 1

  let durSec = 0.045
  if (soundId === 'soft-thock') durSec = 0.055
  else if (soundId === 'bubble-blip') durSec = 0.065
  else if (soundId === 'mac-trackpad') durSec = 0.032

  const length = Math.max(128, Math.floor(sampleRate * durSec))
  const buffer = ctx.createBuffer(1, length, sampleRate)
  const data = buffer.getChannelData(0)

  let lpState = 0
  let lpState2 = 0

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate
    const n = noiseAt()
    let s = 0

    switch (soundId) {
      case 'mac-trackpad': {
        // Tight dual-impulse Force Touch haptic click
        const p1 = Math.sin(2 * Math.PI * (2400 * Math.exp(-t * 220) + 210) * t) * Math.exp(-t * 460)
        const d2 = Math.max(0, t - 0.009)
        const p2 =
          t >= 0.009
            ? Math.sin(2 * Math.PI * (1850 * Math.exp(-d2 * 240) + 170) * d2) * Math.exp(-d2 * 520) * 0.65
            : 0
        lpState = lpState * 0.55 + n * 0.45
        const snap = (n - lpState) * Math.exp(-t * 680) * 0.25
        s = (p1 * 0.55 + p2 + snap) * 0.68
        break
      }

      case 'crisp-pop': {
        // Modern tutorial UI upward-pitched snap pop
        const freq = 520 + 1450 * Math.exp(-t * 160)
        const body = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 145)
        const click = Math.sin(2 * Math.PI * 3200 * t) * Math.exp(-t * 580) * 0.35
        s = (body * 0.62 + click) * 0.72
        break
      }

      case 'mechanical-switch': {
        // Layered tactile switch transient + housing resonance
        const envT = Math.exp(-t * 360)
        const envB = Math.exp(-t * 150)
        const f = 1750 * Math.exp(-t * 105) + 330
        const tone = Math.sin(2 * Math.PI * f * t)
        const housing = Math.sin(2 * Math.PI * 640 * t) * Math.exp(-t * 190) * 0.4
        s = (tone * 0.52 * envB + housing + n * 0.48 * envT) * 0.56
        break
      }

      case 'mouse-micro': {
        // Sharp high-transient Omron micro-switch click
        lpState = lpState * 0.35 + n * 0.65
        const hpNoise = (n - lpState * 0.6) * Math.exp(-t * 480)
        const metalPing = Math.sin(2 * Math.PI * (4100 * Math.exp(-t * 240) + 1200) * t) * Math.exp(-t * 340)
        const bottomOut = Math.sin(2 * Math.PI * 420 * t) * Math.exp(-t * 240) * 0.3
        s = (hpNoise * 0.58 + metalPing * 0.44 + bottomOut) * 0.62
        break
      }

      case 'glass-tap': {
        // Clean glassy harmonic ping + subtle finger transient
        const f1 = Math.sin(2 * Math.PI * 2680 * t) * Math.exp(-t * 190)
        const f2 = Math.sin(2 * Math.PI * 4020 * t) * Math.exp(-t * 260) * 0.45
        const thump = Math.sin(2 * Math.PI * 290 * t) * Math.exp(-t * 220) * 0.32
        s = (f1 * 0.45 + f2 + thump + n * Math.exp(-t * 780) * 0.14) * 0.62
        break
      }

      case 'soft-thock': {
        // Warm low-pass muted studio tap
        lpState = lpState * 0.84 + n * 0.16
        lpState2 = lpState2 * 0.78 + lpState * 0.22
        const f = 320 * Math.exp(-t * 90) + 95
        const sub = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 95)
        const mid = Math.sin(2 * Math.PI * 540 * t) * Math.exp(-t * 185) * 0.35
        s = (sub * 0.68 + mid + lpState2 * Math.exp(-t * 240) * 0.55) * 0.72
        break
      }

      case 'bubble-blip': {
        // Playful upward pitch-swept bubble pop
        const freq = 420 * Math.exp(t * 24)
        const clampedFreq = Math.min(1850, freq)
        const blip = Math.sin(2 * Math.PI * clampedFreq * t) * Math.exp(-t * 88)
        const overtone = Math.sin(2 * Math.PI * clampedFreq * 1.5 * t) * Math.exp(-t * 150) * 0.28
        s = (blip * 0.64 + overtone) * 0.66
        break
      }
    }

    data[i] = Math.max(-0.98, Math.min(0.98, s))
  }

  return buffer
}

/**
 * Synthesizes a subtle, smooth cinematic air swoosh (~180ms) for zoom & page scroll transitions.
 */
export function createSwooshBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000
  const durSec = 0.19
  const length = Math.max(256, Math.floor(sampleRate * durSec))
  const buffer = ctx.createBuffer(1, length, sampleRate)
  const data = buffer.getChannelData(0)
  const rng = createRng(4242)

  let bp1 = 0
  let bp2 = 0

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate
    const u = t / durSec
    // Smooth bell envelope
    const env = Math.sin(Math.PI * u) * Math.exp(-u * 1.1)
    const raw = rng() * 2 - 1

    // Smoothly sweeping low/band-pass air texture
    const alpha = 0.08 + 0.18 * Math.sin(Math.PI * u)
    bp1 = bp1 + alpha * (raw - bp1)
    bp2 = bp2 + alpha * (bp1 - bp2)
    const filtered = bp1 - bp2 * 0.65

    const sub = Math.sin(2 * Math.PI * (140 + 180 * u) * t) * env * 0.14
    data[i] = Math.max(-0.95, Math.min(0.95, (filtered * 1.35 * env + sub) * 0.42))
  }

  return buffer
}

export function playClickSoundPreview(
  soundId: ClickSoundId = 'mac-trackpad',
  volumePct = 75
) {
  try {
    const vol = Math.max(0, Math.min(1, volumePct / 100))
    if (vol <= 0.005) return
    const ctx = getSharedAudioCtx()
    const key = `${soundId}_${ctx.sampleRate}`
    let buf = cachedBuffers.get(key)
    if (!buf) {
      buf = createClickSoundBuffer(ctx, soundId)
      cachedBuffers.set(key, buf)
    }
    const gain = ctx.createGain()
    gain.gain.value = vol
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(gain)
    gain.connect(ctx.destination)
    src.start()
  } catch {
    // ignore audio playback error
  }
}

export function playMechanicalClick() {
  playClickSoundPreview('mechanical-switch', 75)
}

export function playSwooshSound(volumePct = 55) {
  try {
    const vol = Math.max(0, Math.min(1, (volumePct / 100) * 0.6))
    if (vol <= 0.005) return
    const ctx = getSharedAudioCtx()
    if (!cachedSwoosh || cachedSwoosh.sampleRate !== ctx.sampleRate) {
      cachedSwoosh = createSwooshBuffer(ctx)
    }
    const gain = ctx.createGain()
    gain.gain.value = vol
    const src = ctx.createBufferSource()
    src.buffer = cachedSwoosh
    src.connect(gain)
    gain.connect(ctx.destination)
    src.start()
  } catch {
    // ignore audio playback error
  }
}

/**
 * Converts s16le interleaved PCM bytes (decoded safely by FFmpeg in main process)
 * directly into an AudioBuffer without touching Chromium's decodeAudioData.
 */
export function pcmBytesToAudioBuffer(
  ctx: BaseAudioContext,
  pcmBytes: Uint8Array,
  sampleRate: number,
  channels: number
): AudioBuffer | null {
  const safeChannels = Math.max(1, Math.min(2, channels))
  const totalSamples = Math.floor(pcmBytes.byteLength / (2 * safeChannels))
  if (totalSamples <= 0) return null

  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength)
  const buffer = ctx.createBuffer(safeChannels, totalSamples, sampleRate)

  for (let c = 0; c < safeChannels; c++) {
    const chData = buffer.getChannelData(c)
    for (let i = 0; i < totalSamples; i++) {
      const byteOffset = (i * safeChannels + c) * 2
      chData[i] = view.getInt16(byteOffset, true) / 32768
    }
  }
  return buffer
}

/**
 * Encodes an AudioBuffer into 16-bit PCM WAV bytes for FFmpeg muxing.
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): Uint8Array {
  const numChannels = Math.min(2, buffer.numberOfChannels)
  const sampleRate = buffer.sampleRate
  const numFrames = buffer.length
  const bytesPerSample = 2
  const blockAlign = numChannels * bytesPerSample
  const dataSize = numFrames * blockAlign
  const out = new ArrayBuffer(44 + dataSize)
  const view = new DataView(out)

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  const channels: Float32Array[] = []
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c))
  }

  let offset = 44
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }

  return new Uint8Array(out)
}

/**
 * Renders the edited recorded Mic/System audio track (skipping cuts & applying speed ramps)
 * into a 48kHz stereo WAV buffer for synchronized MP4 export.
 */
export async function buildEditedAudioWav(params: {
  pcmAudio: { pcm: Uint8Array; sampleRate: number; channels: number } | null
  segments: EditedSegment[]
  editedDurationMs: number
}): Promise<Uint8Array | null> {
  const { pcmAudio, segments, editedDurationMs } = params

  const hasPcm = pcmAudio !== null && pcmAudio.pcm.byteLength > 0
  if (!hasPcm || !pcmAudio) {
    return null
  }

  const sampleRate = pcmAudio.sampleRate || 48000
  const totalSamples = Math.max(1, Math.ceil((editedDurationMs / 1000) * sampleRate))
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate)

  const sourceAudio = pcmBytesToAudioBuffer(
    offline,
    pcmAudio.pcm,
    pcmAudio.sampleRate,
    pcmAudio.channels
  )

  if (sourceAudio && sourceAudio.duration > 0) {
    for (const seg of segments) {
      if (seg.isFreeze) continue
      const srcOffsetSec = seg.srcStartMs / 1000
      const srcDurSec = Math.max(0.01, (seg.srcEndMs - seg.srcStartMs) / 1000)
      if (srcOffsetSec >= sourceAudio.duration) continue

      const clampedSrcDur = Math.min(srcDurSec, sourceAudio.duration - srcOffsetSec)
      const outStartSec = seg.outStartMs / 1000
      const outDurSec = clampedSrcDur / seg.speed

      const srcNode = offline.createBufferSource()
      srcNode.buffer = sourceAudio
      srcNode.playbackRate.value = seg.speed

      const gain = offline.createGain()
      const fade = Math.min(0.006, outDurSec * 0.25)
      gain.gain.setValueAtTime(0.0001, outStartSec)
      gain.gain.linearRampToValueAtTime(1, outStartSec + fade)
      gain.gain.setValueAtTime(1, Math.max(outStartSec + fade, outStartSec + outDurSec - fade))
      gain.gain.linearRampToValueAtTime(0.0001, outStartSec + outDurSec)

      srcNode.connect(gain)
      gain.connect(offline.destination)
      srcNode.start(outStartSec, srcOffsetSec, clampedSrcDur)
    }
  }

  const rendered = await offline.startRendering()
  return encodeAudioBufferToWav(rendered)
}

/**
 * Renders a sample-accurate 48kHz stereo WAV containing Click FX, Zoom/Scroll Swooshes,
 * and looped/faded/auto-ducked Background Music aligned strictly to the edited timeline.
 */
export async function buildSfxTrackWav(params: {
  segments: EditedSegment[]
  editedDurationMs: number
  clicks: ClickPoint[]
  zoomSegments: ZoomSegment[]
  scrollNavEvents?: ScrollNavEvent[]
  clickSoundEnabled: boolean
  clickSoundId: ClickSoundId
  clickSoundVolume: number
  swooshSoundEnabled: boolean
  musicConfig?: BackgroundMusicConfig | null
  musicBuffer?: AudioBuffer | null
  duckCurve?: SpeechDuckCurve | null
}): Promise<Uint8Array | null> {
  const {
    segments,
    editedDurationMs,
    clicks,
    zoomSegments,
    scrollNavEvents = [],
    clickSoundEnabled,
    clickSoundId,
    clickSoundVolume,
    swooshSoundEnabled,
    musicConfig = null,
    musicBuffer = null,
    duckCurve = null,
  } = params

  const vol = Math.max(0, Math.min(1, clickSoundVolume / 100))
  const hasClicks = clickSoundEnabled && vol > 0.005 && clicks.length > 0
  const hasSwooshes =
    swooshSoundEnabled && vol > 0.005 && (zoomSegments.length > 0 || scrollNavEvents.length > 0)
  const hasMusic = Boolean(musicConfig && musicBuffer && (musicConfig.volume ?? 0) > 0.5)

  if (!hasClicks && !hasSwooshes && !hasMusic) return null

  const sampleRate = 48000
  const totalSamples = Math.max(1, Math.ceil((editedDurationMs / 1000) * sampleRate))
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate)

  if (hasMusic && musicConfig && musicBuffer) {
    const startMs = Math.max(0, musicConfig.startOffsetMs || 0)
    const endMs = Math.max(
      startMs + 50,
      Math.min(editedDurationMs, musicConfig.endOffsetMs ?? editedDurationMs)
    )
    const trackDurSec = (endMs - startMs) / 1000
    if (trackDurSec > 0.05) {
      const mSrc = offline.createBufferSource()
      mSrc.buffer = musicBuffer
      mSrc.loop = musicConfig.loop !== false

      const mGain = offline.createGain()
      const curve = duckCurve ?? { stepMs: 50, gains: [] }
      mGain.gain.setValueAtTime(0, 0)
      for (let tMs = startMs; tMs <= endMs; tMs += 50) {
        const g = evaluateMusicGainAtOutputTime(tMs, musicConfig, editedDurationMs, curve)
        mGain.gain.linearRampToValueAtTime(g, tMs / 1000)
      }
      mGain.gain.linearRampToValueAtTime(0, endMs / 1000)

      mSrc.connect(mGain)
      mGain.connect(offline.destination)
      mSrc.start(startMs / 1000, 0, musicConfig.loop !== false ? trackDurSec : Math.min(musicBuffer.duration, trackDurSec))
    }
  }

  if (hasClicks) {
    const clickBuf = createClickSoundBuffer(offline, clickSoundId)
    const clickGain = offline.createGain()
    clickGain.gain.value = vol
    clickGain.connect(offline.destination)

    let lastOutMs = -999
    for (const click of clicks) {
      const outMs = sourceTimeToOutputTime(click.ts, segments)
      if (outMs === null || outMs - lastOutMs < 45) continue
      const outSec = outMs / 1000
      if (outSec < 0 || outSec >= editedDurationMs / 1000) continue
      lastOutMs = outMs

      const src = offline.createBufferSource()
      src.buffer = clickBuf
      src.connect(clickGain)
      src.start(outSec)
    }
  }

  if (hasSwooshes) {
    const swooshBuf = createSwooshBuffer(offline)
    const swooshGain = offline.createGain()
    swooshGain.gain.value = vol * 0.55
    swooshGain.connect(offline.destination)

    const swooshTimesSrc: number[] = []
    for (const z of zoomSegments) {
      swooshTimesSrc.push(z.inStartMs)
    }
    for (const ev of scrollNavEvents) {
      swooshTimesSrc.push(ev.ts)
    }
    swooshTimesSrc.sort((a, b) => a - b)

    let lastSwooshOutMs = -999
    for (const ts of swooshTimesSrc) {
      const outMs = sourceTimeToOutputTime(ts, segments)
      if (outMs === null || outMs - lastSwooshOutMs < 650) continue
      const outSec = outMs / 1000
      if (outSec < 0 || outSec >= editedDurationMs / 1000) continue
      lastSwooshOutMs = outMs

      const src = offline.createBufferSource()
      src.buffer = swooshBuf
      src.connect(swooshGain)
      src.start(outSec)
    }
  }

  const rendered = await offline.startRendering()
  return encodeAudioBufferToWav(rendered)
}
