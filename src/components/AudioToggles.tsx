import { useEffect, useState, useCallback, useRef } from 'react'

interface AudioTogglesProps {
  mic: boolean
  micDeviceId: string
  sysAudio: boolean
  onMicToggle: (v: boolean) => void
  onMicDeviceChange: (deviceId: string) => void
  onSysAudioToggle: (v: boolean) => void
  disabled: boolean
}

const METER_SEGMENTS = 24

function Toggle({
  enabled,
  onChange,
  disabled,
}: {
  enabled: boolean
  onChange: (v: boolean) => void
  disabled: boolean
}) {
  return (
    <button
      role="switch"
      aria-checked={enabled}
      disabled={disabled}
      onClick={() => onChange(!enabled)}
      className={`toggle ${enabled ? 'bg-[#0A84FF]' : 'bg-[#3A3A3C]'}`}
    >
      <span
        className={`toggle-thumb ${enabled ? 'translate-x-4' : 'translate-x-0'}`}
      />
    </button>
  )
}

export default function AudioToggles({
  mic,
  micDeviceId,
  sysAudio,
  onMicToggle,
  onMicDeviceChange,
  onSysAudioToggle,
  disabled,
}: AudioTogglesProps) {
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([])
  const [micError, setMicError] = useState<string | null>(null)
  const [isSpeaking, setIsSpeaking] = useState(false)

  const segmentRefs = useRef<Array<HTMLDivElement | null>>([])
  const holdUntilRef = useRef(0)

  const loadMics = useCallback(
    async (requestPermIfNeeded = false) => {
      setMicError(null)
      try {
        let list = await navigator.mediaDevices.enumerateDevices()
        let mics = list.filter((d) => d.kind === 'audioinput')

        if (requestPermIfNeeded && (mics.length === 0 || mics.every((m) => !m.label))) {
          const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
          tempStream.getTracks().forEach((t) => t.stop())
          list = await navigator.mediaDevices.enumerateDevices()
          mics = list.filter((d) => d.kind === 'audioinput')
        }

        setMicDevices(mics)
        if (!micDeviceId && mics.length > 0) {
          onMicDeviceChange(mics[0].deviceId)
        }
      } catch (err) {
        setMicError(err instanceof Error ? err.message : 'Microphone access denied')
        onMicToggle(false)
      }
    },
    [micDeviceId, onMicDeviceChange, onMicToggle]
  )

  useEffect(() => {
    loadMics(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Live Microphone Audio Level Meter (Web Audio API AnalyserNode + rAF)
  useEffect(() => {
    if (!mic) {
      setIsSpeaking(false)
      return
    }

    let cancelled = false
    let rafId = 0
    let stream: MediaStream | null = null
    let audioCtx: AudioContext | null = null
    let sourceNode: MediaStreamAudioSourceNode | null = null
    let smoothedLevel = 0
    let lastSpeakingState = false

    const resetBars = () => {
      for (let i = 0; i < METER_SEGMENTS; i++) {
        const el = segmentRefs.current[i]
        if (el) el.style.opacity = '0.16'
      }
    }

    async function startMeter() {
      try {
        const candidateStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: micDeviceId ? { ideal: micDeviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
          },
          video: false,
        })

        if (cancelled) {
          candidateStream.getTracks().forEach((t) => t.stop())
          return
        }

        stream = candidateStream
        audioCtx = new AudioContext()
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {})
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          await audioCtx.close().catch(() => {})
          return
        }

        const analyser = audioCtx.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.72

        sourceNode = audioCtx.createMediaStreamSource(stream)
        sourceNode.connect(analyser)

        const dataArray = new Uint8Array(analyser.fftSize)

        const tick = (now: number) => {
          if (cancelled) return

          analyser.getByteTimeDomainData(dataArray)
          let sumSq = 0
          for (let i = 0; i < dataArray.length; i++) {
            const norm = (dataArray[i] - 128) / 128
            sumSq += norm * norm
          }
          const rms = Math.sqrt(sumSq / dataArray.length)
          // Boost sensitivity naturally for typical speech RMS (~0.02 - 0.25)
          const instant = Math.min(1, rms * 4.2)
          smoothedLevel =
            instant > smoothedLevel
              ? smoothedLevel + (instant - smoothedLevel) * 0.45
              : smoothedLevel + (instant - smoothedLevel) * 0.16

          const activeSegments = Math.round(smoothedLevel * METER_SEGMENTS)
          for (let i = 0; i < METER_SEGMENTS; i++) {
            const el = segmentRefs.current[i]
            if (!el) continue
            el.style.opacity = i < activeSegments ? '1' : '0.16'
          }

          if (smoothedLevel > 0.085) {
            holdUntilRef.current = now + 380
          }
          const speakingNow = now < holdUntilRef.current
          if (speakingNow !== lastSpeakingState) {
            lastSpeakingState = speakingNow
            setIsSpeaking(speakingNow)
          }

          rafId = requestAnimationFrame(tick)
        }

        rafId = requestAnimationFrame(tick)
      } catch (err) {
        if (!cancelled) {
          console.warn('[MicMeter] Unable to open microphone preview:', err)
          resetBars()
        }
      }
    }

    startMeter()

    return () => {
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      if (sourceNode) {
        try {
          sourceNode.disconnect()
        } catch {
          // ignore
        }
      }
      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop()
          } catch {
            // ignore
          }
        })
      }
      if (audioCtx) {
        audioCtx.close().catch(() => {})
      }
      setIsSpeaking(false)
      resetBars()
    }
  }, [mic, micDeviceId])

  const handleMicToggle = async (next: boolean) => {
    onMicToggle(next)
    if (next) {
      await loadMics(true)
    }
  }

  return (
    <div className={`apple-inset-group divide-y divide-white/[0.06] ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
      {/* Microphone */}
      <div>
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors ${mic ? 'bg-[#0A84FF]/15 text-[#0A84FF]' : 'bg-[#2C2C2E] text-[#EBEBF5]/45'}`}>
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 1a4 4 0 014 4v6a4 4 0 01-8 0V5a4 4 0 014-4zm0 2a2 2 0 00-2 2v6a2 2 0 004 0V5a2 2 0 00-2-2zm-7 9h2a5 5 0 0010 0h2a7 7 0 01-6 6.92V21h3v2H8v-2h3v-2.08A7 7 0 015 12z" />
              </svg>
            </div>
            <div>
              <p className="text-[13px] font-medium text-[#F5F5F7]">Microphone</p>
              <p className="text-[11px] text-[#EBEBF5]/45">
                {micError
                  ? micError
                  : mic
                  ? 'Recording mic audio'
                  : 'No mic audio'}
              </p>
            </div>
          </div>
          <Toggle enabled={mic} onChange={handleMicToggle} disabled={disabled} />
        </div>

        {mic && (
          <div className="px-4 py-2.5 space-y-2.5 bg-white/[0.02] border-t border-white/[0.06]">
            {/* Device selector */}
            <div className="flex items-center gap-2.5">
              <span className="text-xs text-[#EBEBF5]/55 shrink-0">Input:</span>
              <select
                value={micDeviceId}
                disabled={disabled || micDevices.length === 0}
                onChange={(e) => onMicDeviceChange(e.target.value)}
                className="flex-1 bg-[#161618] border border-white/[0.08] rounded-[8px] px-2.5 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF]"
              >
                {micDevices.length === 0 ? (
                  <option value="">No microphones detected</option>
                ) : (
                  micDevices.map((m, idx) => (
                    <option key={m.deviceId || idx} value={m.deviceId}>
                      {m.label || `Microphone ${idx + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Real-time Audio Level Meter */}
            <div className="flex items-center gap-3">
              <div className="flex-1 flex items-center gap-1 h-2">
                {Array.from({ length: METER_SEGMENTS }).map((_, i) => {
                  const colorClass =
                    i >= METER_SEGMENTS - 3
                      ? 'bg-[#FF453A]'
                      : i >= METER_SEGMENTS - 8
                      ? 'bg-[#FF9F0A]'
                      : 'bg-[#30D158]'
                  return (
                    <div
                      key={i}
                      ref={(el) => {
                        segmentRefs.current[i] = el
                      }}
                      className={`flex-1 h-full rounded-full transition-opacity duration-75 ${colorClass}`}
                      style={{ opacity: 0.16 }}
                    />
                  )
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0 min-w-[96px] justify-end">
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    isSpeaking ? 'bg-[#30D158] animate-pulse' : 'bg-[#EBEBF5]/30'
                  }`}
                />
                <span
                  className={`text-[11px] font-medium transition-colors ${
                    isSpeaking ? 'text-[#30D158]' : 'text-[#EBEBF5]/45'
                  }`}
                >
                  {isSpeaking ? 'Voice detected' : 'Listening…'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* System Audio */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors ${sysAudio ? 'bg-[#0A84FF]/15 text-[#0A84FF]' : 'bg-[#2C2C2E] text-[#EBEBF5]/45'}`}>
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
            </svg>
          </div>
          <div>
            <p className="text-[13px] font-medium text-[#F5F5F7]">System Audio</p>
            <p className="text-[11px] text-[#EBEBF5]/45">{sysAudio ? 'Capturing desktop audio' : 'No system audio'}</p>
          </div>
        </div>
        <Toggle enabled={sysAudio} onChange={onSysAudioToggle} disabled={disabled} />
      </div>
    </div>
  )
}
