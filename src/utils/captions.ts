export interface CaptionWord {
  word: string
  start: number // ms
  end: number // ms
}

export interface CaptionSegment {
  id: string
  startTime: number // ms
  endTime: number // ms
  text: string
  words: CaptionWord[]
}

export type CaptionDirection = 'auto' | 'ltr' | 'rtl'

/**
 * Detects RTL scripts (Arabic, Urdu, Persian, Hebrew) using Unicode block ranges.
 */
export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  return /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/.test(text) ? 'rtl' : 'ltr'
}

export function resolveEffectiveDirection(
  text: string,
  mode?: CaptionDirection
): 'rtl' | 'ltr' {
  if (mode === 'rtl') return 'rtl'
  if (mode === 'ltr') return 'ltr'
  return detectTextDirection(text)
}

/**
 * Splits a caption phrase into evenly weighted word timestamps across [startMs, endMs].
 */
export function rebuildWordsFromText(
  text: string,
  startMs: number,
  endMs: number
): CaptionWord[] {
  const cleanTokens = text.trim().split(/\s+/).filter(Boolean)
  if (cleanTokens.length === 0) return []
  const safeStart = Math.max(0, startMs)
  const safeEnd = Math.max(safeStart + 180, endMs)
  const span = safeEnd - safeStart

  const weights = cleanTokens.map((t) => Math.max(2, t.length))
  const totalWeight = weights.reduce((a, b) => a + b, 0) || cleanTokens.length

  const words: CaptionWord[] = []
  let cursor = safeStart
  for (let i = 0; i < cleanTokens.length; i++) {
    const share = (weights[i] / totalWeight) * span
    const wEnd = i === cleanTokens.length - 1 ? safeEnd : Math.round(cursor + share)
    words.push({
      word: cleanTokens[i],
      start: Math.round(cursor),
      end: Math.max(Math.round(cursor) + 40, wEnd),
    })
    cursor = wEnd
  }
  return words
}

/**
 * Rescales an existing caption segment's word timestamps cleanly when trimmed or shifted.
 */
export function rescaleCaptionSegment(
  seg: CaptionSegment,
  nextStartMs: number,
  nextEndMs: number
): CaptionSegment {
  const safeStart = Math.max(0, Math.round(nextStartMs))
  const safeEnd = Math.max(safeStart + 220, Math.round(nextEndMs))
  const oldStart = seg.startTime
  const oldSpan = Math.max(1, seg.endTime - oldStart)
  const newSpan = safeEnd - safeStart

  if (!Array.isArray(seg.words) || seg.words.length === 0) {
    return {
      ...seg,
      startTime: safeStart,
      endTime: safeEnd,
      words: rebuildWordsFromText(seg.text, safeStart, safeEnd),
    }
  }

  return {
    ...seg,
    startTime: safeStart,
    endTime: safeEnd,
    words: seg.words.map((w) => ({
      word: w.word,
      start: Math.round(safeStart + ((w.start - oldStart) / oldSpan) * newSpan),
      end: Math.round(safeStart + ((w.end - oldStart) / oldSpan) * newSpan),
    })),
  }
}

function parseSrtTimestampToMs(raw: string): number {
  const m = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/.exec(raw.trim())
  if (!m) {
    // Support MM:SS.mmm VTT shorthand
    const shortM = /(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(raw.trim())
    if (!shortM) return 0
    const mins = parseInt(shortM[1], 10)
    const secs = parseInt(shortM[2], 10)
    const ms = parseInt(shortM[3].padEnd(3, '0'), 10)
    return (mins * 60 + secs) * 1000 + ms
  }
  const hrs = parseInt(m[1], 10)
  const mins = parseInt(m[2], 10)
  const secs = parseInt(m[3], 10)
  const ms = parseInt(m[4].padEnd(3, '0'), 10)
  return (hrs * 3600 + mins * 60 + secs) * 1000 + ms
}

/**
 * Parses standard .srt or .vtt subtitle text into timed CaptionSegments with word timing.
 */
export function parseSrtToCaptions(srtText: string): CaptionSegment[] {
  const blocks = srtText
    .replace(/\r\n/g, '\n')
    .replace(/^WEBVTT[^\n]*\n*/i, '')
    .trim()
    .split(/\n\s*\n/)

  const out: CaptionSegment[] = []
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) continue

    const arrowIdx = lines.findIndex((l) => l.includes('-->'))
    if (arrowIdx === -1) continue

    const [startRaw, endRaw] = lines[arrowIdx].split('-->')
    const startTime = parseSrtTimestampToMs(startRaw)
    const endTime = Math.max(startTime + 250, parseSrtTimestampToMs(endRaw))
    const text = lines
      .slice(arrowIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim()
    if (!text) continue

    out.push({
      id: `cap-srt-${Date.now()}-${i}`,
      startTime,
      endTime,
      text,
      words: rebuildWordsFromText(text, startTime, endTime),
    })
  }
  return out
}

function formatMsToSrtTimestamp(msInput: number): string {
  const safeMs = Math.max(0, Math.round(msInput))
  const hrs = Math.floor(safeMs / 3600000)
  const mins = Math.floor((safeMs % 3600000) / 60000)
  const secs = Math.floor((safeMs % 60000) / 1000)
  const ms = safeMs % 1000
  return (
    String(hrs).padStart(2, '0') +
    ':' +
    String(mins).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    ',' +
    String(ms).padStart(3, '0')
  )
}

export function formatSecTimestampShort(secInput: number): string {
  const safeSec = Math.max(0, secInput)
  const hrs = Math.floor(safeSec / 3600)
  const mins = Math.floor((safeSec % 3600) / 60)
  const secs = Math.floor(safeSec % 60)
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

/**
 * Formats transcript segments (seconds or ms) into standard SubRip (.srt) text.
 */
export function formatTranscriptToSrt(
  segments: Array<{ start: number; end: number; text: string }>
): string {
  return segments
    .filter((s) => s.text && s.text.trim())
    .map((seg, idx) => {
      const startTs = formatMsToSrtTimestamp(seg.start * 1000)
      const endTs = formatMsToSrtTimestamp(Math.max(seg.start + 0.25, seg.end) * 1000)
      return `${idx + 1}\n${startTs} --> ${endTs}\n${seg.text.trim()}`
    })
    .join('\n\n')
}

export function formatCaptionsToSrt(captions: CaptionSegment[]): string {
  return formatTranscriptToSrt(
    captions.map((c) => ({
      start: c.startTime / 1000,
      end: c.endTime / 1000,
      text: c.text,
    }))
  )
}

/**
 * Finds active speech intervals from 50ms RMS waveform energy windows.
 */
export function detectSpeechIntervalsFromRms(
  rmsWindows: number[],
  windowMs: number,
  durationMs: number
): Array<{ startMs: number; endMs: number }> {
  const safeDur = Math.max(1000, durationMs)
  if (!Array.isArray(rmsWindows) || rmsWindows.length === 0) {
    // Even 3.5s chunks if no waveform is present
    const segs: Array<{ startMs: number; endMs: number }> = []
    for (let t = 0; t < safeDur; t += 3200) {
      segs.push({ startMs: t, endMs: Math.min(safeDur, t + 2900) })
    }
    return segs
  }

  let peak = 0
  for (let i = 0; i < rmsWindows.length; i++) {
    if (rmsWindows[i] > peak) peak = rmsWindows[i]
  }
  const threshold = Math.max(0.012, peak * 0.14)

  const intervals: Array<{ startMs: number; endMs: number }> = []
  let activeStart: number | null = null
  let quietRunMs = 0

  for (let i = 0; i < rmsWindows.length; i++) {
    const tMs = i * windowMs
    const isVoice = rmsWindows[i] >= threshold
    if (isVoice) {
      if (activeStart === null) activeStart = Math.max(0, tMs - 80)
      quietRunMs = 0
    } else if (activeStart !== null) {
      quietRunMs += windowMs
      if (quietRunMs >= 420) {
        const endMs = Math.min(safeDur, tMs - quietRunMs + 140)
        if (endMs - activeStart >= 350) {
          intervals.push({ startMs: activeStart, endMs })
        }
        activeStart = null
        quietRunMs = 0
      }
    }
  }
  if (activeStart !== null) {
    const endMs = safeDur
    if (endMs - activeStart >= 300) {
      intervals.push({ startMs: activeStart, endMs })
    }
  }

  if (intervals.length === 0) {
    const segs: Array<{ startMs: number; endMs: number }> = []
    for (let t = 0; t < safeDur; t += 3200) {
      segs.push({ startMs: t, endMs: Math.min(safeDur, t + 2900) })
    }
    return segs
  }

  // Split any very long speech block (> 4.5s) cleanly into natural ~3.5s phrasing chunks
  const chunked: Array<{ startMs: number; endMs: number }> = []
  for (const iv of intervals) {
    const span = iv.endMs - iv.startMs
    if (span <= 4600) {
      chunked.push(iv)
    } else {
      const parts = Math.ceil(span / 3400)
      const step = span / parts
      for (let p = 0; p < parts; p++) {
        chunked.push({
          startMs: Math.round(iv.startMs + p * step),
          endMs: Math.round(iv.startMs + (p + 1) * step),
        })
      }
    }
  }
  return chunked
}

/**
 * Generates editable timed speech-activity caption placeholders when local ASR CLI is absent.
 */
export function buildSpeechActivityPlaceholders(
  rmsWindows: number[],
  windowMs: number,
  durationMs: number
): CaptionSegment[] {
  const intervals = detectSpeechIntervalsFromRms(rmsWindows, windowMs, durationMs)
  return intervals.map((iv, idx) => {
    const text = `Caption ${idx + 1} (click to edit)`
    return {
      id: `cap-auto-${Date.now()}-${idx}`,
      startTime: iv.startMs,
      endTime: iv.endMs,
      text,
      words: rebuildWordsFromText(text, iv.startMs, iv.endMs),
    }
  })
}

/**
 * Distributes pasted script sentences/phrases proportionally across detected speech intervals.
 */
export function distributeScriptAcrossSpeech(
  scriptText: string,
  rmsWindows: number[],
  windowMs: number,
  durationMs: number
): CaptionSegment[] {
  const cleaned = scriptText.replace(/\s+/g, ' ').trim()
  if (!cleaned) return []

  const wordsAll = cleaned.split(' ').filter(Boolean)
  const phrases: string[] = []
  let buf: string[] = []
  for (const w of wordsAll) {
    buf.push(w)
    if (buf.length >= 6 || /[.!?]$/.test(w)) {
      phrases.push(buf.join(' '))
      buf = []
    }
  }
  if (buf.length > 0) phrases.push(buf.join(' '))

  const speechIntervals = detectSpeechIntervalsFromRms(rmsWindows, windowMs, durationMs)
  const totalSpeechMs = speechIntervals.reduce((acc, s) => acc + (s.endMs - s.startMs), 0)
  const totalChars = phrases.reduce((acc, p) => acc + Math.max(4, p.length), 0)

  const out: CaptionSegment[] = []
  let phraseIdx = 0
  let speechUsedMs = 0

  // Flatten speech timeline virtual axis [0..totalSpeechMs] -> map back to real intervals
  const mapSpeechPosToRealMs = (virtualMs: number): number => {
    let acc = 0
    for (const iv of speechIntervals) {
      const len = iv.endMs - iv.startMs
      if (virtualMs <= acc + len) {
        return Math.round(iv.startMs + (virtualMs - acc))
      }
      acc += len
    }
    return speechIntervals[speechIntervals.length - 1]?.endMs ?? durationMs
  }

  for (const phrase of phrases) {
    const weight = Math.max(4, phrase.length) / Math.max(1, totalChars)
    const sliceMs = weight * totalSpeechMs
    const startTime = mapSpeechPosToRealMs(speechUsedMs)
    const endTime = Math.max(startTime + 260, mapSpeechPosToRealMs(speechUsedMs + sliceMs))
    speechUsedMs += sliceMs
    out.push({
      id: `cap-script-${Date.now()}-${phraseIdx++}`,
      startTime,
      endTime,
      text: phrase,
      words: rebuildWordsFromText(phrase, startTime, endTime),
    })
  }
  return out
}
