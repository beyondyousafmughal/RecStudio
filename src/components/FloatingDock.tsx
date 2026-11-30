import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Check,
  FileText,
  Flag,
  GripVertical,
  Home,
  Mic,
  MicOff,
  Monitor,
  Pause,
  PenTool,
  Play,
  Square,
  Timer,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react'
import { useRecorder } from '../hooks/useRecorder'
import { loadStudioPreferences } from '../utils/libraryStore'
import { APP_NAME } from '../constants/brand'

type PopoverKind = 'audio' | 'webcam' | null
type CountdownOption = 0 | 3 | 5

interface MicMeterEntry {
  deviceId: string
  label: string
}

interface CamEntry {
  deviceId: string
  label: string
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function FloatingDock() {
  const {
    state,
    elapsed,
    isPaused,
    markerCount,
    isFullCam,
    webcamActive,
    micLevels,
    warning,
    clearWarning,
    startRecording,
    stopRecording,
    togglePause,
    dropMarker,
    toggleFullCam,
  } = useRecorder({ fromDock: true })

  const [selectedSource, setSelectedSource] = useState<DesktopSource | null>(null)
  const [selectedCrop, setSelectedCrop] = useState<PickerCropRect | null>(null)
  const [sourceLabel, setSourceLabel] = useState<string>('Pick source')

  const [micEnabled, setMicEnabled] = useState(() => loadStudioPreferences().defaultMicEnabled)
  const [micDeviceId, setMicDeviceId] = useState('')
  const [sysAudioEnabled, setSysAudioEnabled] = useState(
    () => loadStudioPreferences().defaultSysAudioEnabled
  )

  const [webcamEnabled, setWebcamEnabled] = useState(false)
  const [webcamDeviceId, setWebcamDeviceId] = useState('')

  const [countdownOption, setCountdownOption] = useState<CountdownOption>(
    () => loadStudioPreferences().defaultCountdown
  )
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null)
  const [activePopover, setActivePopover] = useState<PopoverKind>(null)

  useEffect(() => {
    const syncPrefs = () => {
      const p = loadStudioPreferences()
      setCountdownOption(p.defaultCountdown)
      setMicEnabled(p.defaultMicEnabled)
      setSysAudioEnabled(p.defaultSysAudioEnabled)
    }
    window.addEventListener('storage', syncPrefs)
    window.addEventListener('recstudio:prefs-updated', syncPrefs)
    return () => {
      window.removeEventListener('storage', syncPrefs)
      window.removeEventListener('recstudio:prefs-updated', syncPrefs)
    }
  }, [])

  // Multi-mic live meter state
  const [mics, setMics] = useState<MicMeterEntry[]>([])
  const [micMeterMap, setMicMeterMap] = useState<Record<string, number>>({})
  const meterStreamsRef = useRef<MediaStream[]>([])
  const meterCtxRef = useRef<AudioContext | null>(null)
  const meterRafRef = useRef<number | null>(null)

  // Webcam popover live preview state
  const [cams, setCams] = useState<CamEntry[]>([])
  const [camPreviewReady, setCamPreviewReady] = useState(false)
  const camPreviewVideoRef = useRef<HTMLVideoElement | null>(null)
  const camPreviewStreamRef = useRef<MediaStream | null>(null)

  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [markerFlash, setMarkerFlash] = useState(false)
  const [teleprompterOpen, setTeleprompterOpen] = useState(false)
  const [annotateActive, setAnnotateActive] = useState(false)

  useEffect(() => {
    window.electronAPI?.getTeleprompterState?.().then((s) => setTeleprompterOpen(Boolean(s?.open))).catch(() => {})
    window.electronAPI?.getAnnotationState?.().then((s) => setAnnotateActive(Boolean(s?.active))).catch(() => {})
    const offTp = window.electronAPI?.onTeleprompterState?.((p) => setTeleprompterOpen(Boolean(p.open)))
    const offAnn = window.electronAPI?.onAnnotationMode?.((p) => setAnnotateActive(Boolean(p.active)))
    return () => {
      offTp?.()
      offAnn?.()
    }
  }, [])

  const lastIgnoreMouseRef = useRef<boolean | null>(null)
  const isPointerDownRef = useRef(false)

  const stopAllMeterResources = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current)
      meterRafRef.current = null
    }
    for (const s of meterStreamsRef.current) {
      s.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {
          // ignore
        }
      })
    }
    meterStreamsRef.current = []
    if (meterCtxRef.current) {
      meterCtxRef.current.close().catch(() => {})
      meterCtxRef.current = null
    }
    setMicMeterMap({})
  }, [])

  const stopCamPreview = useCallback(() => {
    setCamPreviewReady(false)
    if (camPreviewStreamRef.current) {
      camPreviewStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {
          // ignore
        }
      })
      camPreviewStreamRef.current = null
    }
    if (camPreviewVideoRef.current) {
      camPreviewVideoRef.current.srcObject = null
    }
  }, [])

  // Smart click-through for empty transparent overlay area (only sends IPC when state changes)
  useEffect(() => {
    const syncIgnoreForPoint = (clientX: number, clientY: number, target?: EventTarget | null) => {
      if (isPointerDownRef.current) {
        if (lastIgnoreMouseRef.current !== false) {
          lastIgnoreMouseRef.current = false
          window.electronAPI?.setDockIgnoreMouse?.(false)
        }
        return
      }
      const directHit =
        target instanceof Element && Boolean(target.closest('[data-dock-interactive="true"]'))
      const pointHit = Boolean(
        document.elementFromPoint(clientX, clientY)?.closest('[data-dock-interactive="true"]')
      )
      const nextIgnore = !(directHit || pointHit)
      if (nextIgnore !== lastIgnoreMouseRef.current) {
        lastIgnoreMouseRef.current = nextIgnore
        window.electronAPI?.setDockIgnoreMouse?.(nextIgnore)
      }
    }

    const onMouseMove = (e: MouseEvent) => {
      syncIgnoreForPoint(e.clientX, e.clientY, e.target)
    }

    const onMouseDown = (e: MouseEvent) => {
      const hit =
        (e.target instanceof Element && Boolean(e.target.closest('[data-dock-interactive="true"]'))) ||
        Boolean(document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-dock-interactive="true"]'))
      if (hit) {
        isPointerDownRef.current = true
        if (lastIgnoreMouseRef.current !== false) {
          lastIgnoreMouseRef.current = false
          window.electronAPI?.setDockIgnoreMouse?.(false)
        }
      }
    }

    const onMouseUp = (e: MouseEvent) => {
      isPointerDownRef.current = false
      syncIgnoreForPoint(e.clientX, e.clientY, e.target)
    }

    window.addEventListener('mousemove', onMouseMove, { passive: true })
    window.addEventListener('mousedown', onMouseDown, { passive: true })
    window.addEventListener('mouseup', onMouseUp, { passive: true })
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  // Close open popover smoothly when user clicks outside onto another app
  useEffect(() => {
    if (!window.electronAPI?.onDockBlur) return
    return window.electronAPI.onDockBlur(() => {
      setActivePopover(null)
      isPointerDownRef.current = false
      lastIgnoreMouseRef.current = true
      window.electronAPI?.setDockIgnoreMouse?.(true)
    })
  }, [])

  // Listen to selection completed by the fullscreen Visual Source Picker
  useEffect(() => {
    if (!window.electronAPI?.onVisualPickerSelected) return
    return window.electronAPI.onVisualPickerSelected((payload) => {
      setSelectedSource(payload.source)
      setSelectedCrop(payload.cropRect ?? null)
      setSourceLabel(payload.displayLabel || payload.source.name)
    })
  }, [])

  // Live Multi-Mic enumeration + per-mic AnalyserNode stream lifecycle (deferred 120ms so opening spring stays 60fps)
  useEffect(() => {
    if (activePopover !== 'audio' || state !== 'idle' || countdownRemaining !== null) {
      stopAllMeterResources()
      return
    }

    let cancelled = false
    let deferTimer: ReturnType<typeof setTimeout> | null = null

    async function initLiveMultiMicMeters() {
      try {
        let list = await navigator.mediaDevices.enumerateDevices()
        let audioInputs = list.filter((d) => d.kind === 'audioinput')
        const needsPerm = audioInputs.some((d) => !d.label)
        if (needsPerm) {
          try {
            const temp = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
            temp.getTracks().forEach((t) => t.stop())
            list = await navigator.mediaDevices.enumerateDevices()
            audioInputs = list.filter((d) => d.kind === 'audioinput')
          } catch {
            // proceed cleanly with fallback labels
          }
        }
        if (cancelled) return

        const entries: MicMeterEntry[] = audioInputs.map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${i + 1}`,
        }))
        setMics(entries)

        if (entries.length === 0) return

        const ctx = new AudioContext()
        meterCtxRef.current = ctx
        const analysers: Array<{
          deviceId: string
          analyser: AnalyserNode
          buf: Uint8Array<ArrayBuffer>
        }> = []

        for (const dev of entries.slice(0, 8)) {
          if (cancelled) break
          try {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                deviceId: dev.deviceId ? { exact: dev.deviceId } : undefined,
                echoCancellation: false,
                noiseSuppression: false,
              },
              video: false,
            })
            if (cancelled) {
              stream.getTracks().forEach((t) => t.stop())
              continue
            }
            meterStreamsRef.current.push(stream)
            const src = ctx.createMediaStreamSource(stream)
            const analyser = ctx.createAnalyser()
            analyser.fftSize = 128
            analyser.smoothingTimeConstant = 0.65
            src.connect(analyser)
            analysers.push({
              deviceId: dev.deviceId,
              analyser,
              buf: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
            })
          } catch {
            // Skip any virtual/busy device without breaking remaining meters
          }
        }

        if (cancelled) {
          stopAllMeterResources()
          return
        }

        let lastMeterCommitAt = 0
        const sample = () => {
          if (cancelled) return
          const now = performance.now()
          if (lastMeterCommitAt === 0 || now - lastMeterCommitAt >= 66) {
            lastMeterCommitAt = now
            const nextMap: Record<string, number> = {}
            for (const item of analysers) {
              item.analyser.getByteTimeDomainData(item.buf)
              let sum = 0
              for (let i = 0; i < item.buf.length; i++) {
                const v = (item.buf[i] - 128) / 128
                sum += v * v
              }
              const rms = Math.sqrt(sum / item.buf.length)
              nextMap[item.deviceId] = Math.min(1, Math.max(0, rms * 3.8))
            }
            setMicMeterMap(nextMap)
          }
          meterRafRef.current = requestAnimationFrame(sample)
        }
        meterRafRef.current = requestAnimationFrame(sample)
      } catch (err) {
        console.warn('[Dock Audio Popover] Mic metering unavailable:', err)
      }
    }

    deferTimer = setTimeout(() => {
      if (!cancelled) initLiveMultiMicMeters()
    }, 120)

    return () => {
      cancelled = true
      if (deferTimer) clearTimeout(deferTimer)
      stopAllMeterResources()
    }
  }, [activePopover, state, countdownRemaining, stopAllMeterResources])

  // Webcam popover enumeration & deferred live preview (ONLY streams when a camera is active)
  useEffect(() => {
    if (activePopover !== 'webcam' || state !== 'idle' || countdownRemaining !== null) {
      stopCamPreview()
      return
    }

    let cancelled = false
    let deferTimer: ReturnType<typeof setTimeout> | null = null

    async function initWebcamPopover() {
      try {
        let list = await navigator.mediaDevices.enumerateDevices()
        let videoInputs = list.filter((d) => d.kind === 'videoinput')
        if (videoInputs.some((d) => !d.label)) {
          try {
            const temp = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
            temp.getTracks().forEach((t) => t.stop())
            list = await navigator.mediaDevices.enumerateDevices()
            videoInputs = list.filter((d) => d.kind === 'videoinput')
          } catch {
            // ignore
          }
        }
        if (cancelled) return

        const entries: CamEntry[] = videoInputs.map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${i + 1}`,
        }))
        setCams(entries)

        // Only open a live preview stream when webcam is actually enabled/selected
        if (!webcamEnabled) {
          stopCamPreview()
          return
        }

        const targetId = webcamDeviceId || entries[0]?.deviceId || ''
        if (!targetId) return

        stopCamPreview()
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: targetId }, width: { ideal: 640 }, height: { ideal: 360 } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        camPreviewStreamRef.current = stream
        if (camPreviewVideoRef.current) {
          camPreviewVideoRef.current.srcObject = stream
          camPreviewVideoRef.current.play().catch(() => {})
        }
      } catch {
        // camera busy or denied
      }
    }

    deferTimer = setTimeout(() => {
      if (!cancelled) initWebcamPopover()
    }, 120)

    return () => {
      cancelled = true
      if (deferTimer) clearTimeout(deferTimer)
      stopCamPreview()
    }
  }, [activePopover, webcamEnabled, webcamDeviceId, state, countdownRemaining, stopCamPreview])

  const beginCaptureNow = useCallback(
    async (src: DesktopSource, crop: PickerCropRect | null) => {
      stopAllMeterResources()
      stopCamPreview()
      setActivePopover(null)
      await window.electronAPI?.setDockProtection?.(true)
      await startRecording(
        src,
        micEnabled,
        sysAudioEnabled,
        webcamEnabled,
        webcamDeviceId,
        micDeviceId,
        crop
      )
    },
    [
      stopAllMeterResources,
      stopCamPreview,
      startRecording,
      micEnabled,
      sysAudioEnabled,
      webcamEnabled,
      webcamDeviceId,
      micDeviceId,
    ]
  )

  const stopInFlightRef = useRef(false)
  const handleStopAndOpenEditor = useCallback(async () => {
    if (stopInFlightRef.current) return
    stopInFlightRef.current = true
    try {
      const saved = await stopRecording()
      await window.electronAPI?.setDockProtection?.(false)?.catch?.(() => {})
      if (saved) {
        await window.electronAPI?.openStudioEditor?.(saved.videoPath, saved.eventsPath)
      }
    } catch (err) {
      console.error('[FloatingDock] Stop & open Editor failed:', err)
    } finally {
      stopInFlightRef.current = false
    }
  }, [stopRecording])

  const handleRecordClick = useCallback(async () => {
    if (state === 'recording' || state === 'saving') return
    if (countdownRemaining !== null) return

    let targetSource = selectedSource
    let targetCrop = selectedCrop

    if (!targetSource) {
      await window.electronAPI?.openVisualSourcePicker?.()
      return
    }

    stopAllMeterResources()
    stopCamPreview()
    setActivePopover(null)

    if (countdownOption === 0) {
      await beginCaptureNow(targetSource, targetCrop)
      return
    }

    await window.electronAPI?.setDockProtection?.(true)
    setCountdownRemaining(countdownOption)
    let left: number = countdownOption
    countdownTimerRef.current = setInterval(() => {
      left -= 1
      if (left <= 0) {
        if (countdownTimerRef.current) {
          clearInterval(countdownTimerRef.current)
          countdownTimerRef.current = null
        }
        setCountdownRemaining(null)
        beginCaptureNow(targetSource!, targetCrop)
      } else {
        setCountdownRemaining(left)
      }
    }, 1000)
  }, [
    state,
    countdownRemaining,
    selectedSource,
    selectedCrop,
    stopAllMeterResources,
    stopCamPreview,
    countdownOption,
    beginCaptureNow,
  ])

  const handleCancelCountdown = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current)
      countdownTimerRef.current = null
    }
    setCountdownRemaining(null)
    window.electronAPI?.setDockProtection?.(false)
  }, [])

  // Global hotkey Ctrl+Shift+R relayed to Dock
  const hotkeyRef = useRef({
    state,
    countdownRemaining,
    handleRecordClick,
    handleStopAndOpenEditor,
  })
  hotkeyRef.current = {
    state,
    countdownRemaining,
    handleRecordClick,
    handleStopAndOpenEditor,
  }

  useEffect(() => {
    if (!window.electronAPI?.onToggleRecordingHotkey) return
    return window.electronAPI.onToggleRecordingHotkey(() => {
      const cur = hotkeyRef.current
      if (cur.state === 'recording') {
        cur.handleStopAndOpenEditor()
      } else if (cur.state === 'idle' && cur.countdownRemaining === null) {
        cur.handleRecordClick()
      }
    })
  }, [])

  // M key in Recording HUD drops a Highlight Marker
  useEffect(() => {
    if (state !== 'recording') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'm') {
        e.preventDefault()
        dropMarker()
        setMarkerFlash(true)
        setTimeout(() => setMarkerFlash(false), 380)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [state, dropMarker])

  const cycleCountdown = () => {
    setCountdownOption((prev) => (prev === 0 ? 3 : prev === 3 ? 5 : 0))
  }

  const levels = micLevels?.length === 8 ? micLevels : [0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15]

  // ── Recording / Saving HUD State (Invisible in screen capture) ────────────────
  if (state === 'recording' || state === 'saving') {
    return (
      <div className="studio-light-root h-screen w-screen flex flex-col justify-end items-center pt-6 pb-5 bg-transparent">
        <motion.div
          data-dock-interactive="true"
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
          style={{ transformOrigin: 'bottom center' }}
          className="h-12 px-3.5 rounded-full apple-dock-capsule flex items-center gap-3 text-[#F5F5F7]"
        >
          <div className="drag-region flex items-center text-[#EBEBF5]/30 hover:text-[#EBEBF5]/70 cursor-grab pr-0.5 transition-colors" title="Drag HUD">
            <GripVertical className="w-3.5 h-3.5" strokeWidth={1.5} />
          </div>

          <div className="flex items-center gap-2 no-drag">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                state === 'saving'
                  ? 'bg-[#0A84FF] animate-pulse'
                  : isPaused
                  ? 'bg-[#FF9F0A]'
                  : 'bg-[#FF453A] animate-pulse-rec recording-glow'
              }`}
            />
            <span className="font-mono text-[13px] font-semibold tabular-nums tracking-tight text-white min-w-[48px]">
              {state === 'saving' ? 'Saving…' : formatTimer(elapsed)}
            </span>
          </div>

          <div className="h-5 w-px bg-white/[0.08]" />

          {/* Live Mic Wave */}
          <div className="flex items-center gap-1.5 no-drag" title={micEnabled ? 'Mic live' : 'Mic muted'}>
            {micEnabled ? (
              <Mic className="w-3.5 h-3.5 text-[#30D158] shrink-0" strokeWidth={1.5} />
            ) : (
              <MicOff className="w-3.5 h-3.5 text-[#EBEBF5]/30 shrink-0" strokeWidth={1.5} />
            )}
            <div className="flex items-center gap-[3px] h-5 w-11 justify-center">
              {levels.map((lvl, idx) => {
                const hPct =
                  micEnabled && !isPaused && state === 'recording'
                    ? Math.max(18, Math.min(100, Math.round(lvl * 100)))
                    : 18
                return (
                  <div
                    key={idx}
                    className={`w-[2.5px] rounded-full transition-all duration-75 ${
                      micEnabled && !isPaused
                        ? lvl > 0.65
                          ? 'bg-[#FF9F0A]'
                          : 'bg-[#30D158]'
                        : 'bg-white/15'
                    }`}
                    style={{ height: `${hPct}%` }}
                  />
                )
              })}
            </div>
          </div>

          <div className="h-5 w-px bg-white/[0.08]" />

          <div className="flex items-center gap-1.5 no-drag">
            <button
              onClick={togglePause}
              disabled={state === 'saving'}
              title={isPaused ? 'Resume recording' : 'Pause recording'}
              className="h-8 px-2.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.12] active:scale-[0.98] border border-white/[0.08] text-[#F5F5F7] flex items-center gap-1.5 text-xs font-medium transition-all disabled:opacity-40"
            >
              {isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5 text-[#30D158] fill-[#30D158]" strokeWidth={1.5} />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5 text-[#FF9F0A]" strokeWidth={1.5} />
                  <span>Pause</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                dropMarker()
                setMarkerFlash(true)
                setTimeout(() => setMarkerFlash(false), 380)
              }}
              disabled={state === 'saving'}
              title="Drop Highlight Marker (M or Ctrl+Shift+M)"
              className={`h-8 px-2.5 rounded-[8px] border text-xs font-medium flex items-center gap-1.5 active:scale-[0.98] transition-all disabled:opacity-40 ${
                markerFlash
                  ? 'bg-[#0A84FF]/25 border-[#0A84FF] text-white scale-105'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#F5F5F7]'
              }`}
            >
              <Flag className="w-3.5 h-3.5 text-[#0A84FF]" strokeWidth={1.5} />
              <span>M</span>
              {markerCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] px-1.5 rounded-full bg-[#0A84FF]/25 text-white">
                  {markerCount}
                </span>
              )}
            </button>

            <button
              onClick={() => window.electronAPI?.toggleAnnotation?.()}
              disabled={state === 'saving'}
              title="Live Screen Laser Pen (Ctrl+D)"
              className={`h-8 w-8 rounded-[8px] border flex items-center justify-center active:scale-[0.98] transition-all disabled:opacity-40 ${
                annotateActive
                  ? 'bg-[#22D3EE]/25 border-[#22D3EE] text-[#22D3EE]'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>

            <button
              onClick={() => window.electronAPI?.toggleTeleprompter?.()}
              disabled={state === 'saving'}
              title="Toggle Invisible Teleprompter"
              className={`h-8 w-8 rounded-[8px] border flex items-center justify-center active:scale-[0.98] transition-all disabled:opacity-40 ${
                teleprompterOpen
                  ? 'bg-[#0A84FF]/25 border-[#0A84FF] text-[#60A5FA]'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>

            {webcamActive && (
              <button
                onClick={toggleFullCam}
                disabled={state === 'saving'}
                title="Toggle Full-Screen Camera (Alt+C)"
                className={`h-8 px-2.5 rounded-[8px] border text-xs font-medium flex items-center gap-1.5 active:scale-[0.98] transition-all disabled:opacity-40 ${
                  isFullCam
                    ? 'bg-[#2580FF] border-[#60A5FA] text-white shadow-[0_0_12px_rgba(37,128,255,0.45)]'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white'
                }`}
              >
                <Video className="w-3.5 h-3.5" strokeWidth={1.7} />
                <span>Full Cam</span>
              </button>
            )}

            <button
              onClick={handleStopAndOpenEditor}
              disabled={state === 'saving'}
              title="Stop Recording & Open in Editor"
              className="h-8 px-3 rounded-[8px] bg-[#FF453A] hover:bg-[#FF5B52] active:scale-[0.98] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <Square className="w-3 h-3 fill-white" strokeWidth={1.5} />
              <span>Stop</span>
            </button>
          </div>
        </motion.div>
      </div>
    )
  }

  // ── Countdown Pill ───────────────────────────────────────────────────────────
  if (countdownRemaining !== null) {
    return (
      <div className="studio-light-root h-screen w-screen flex flex-col justify-end items-center pt-6 pb-5 bg-transparent">
        <motion.div
          data-dock-interactive="true"
          initial={{ scale: 0.94, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
          style={{ transformOrigin: 'bottom center' }}
          className="h-12 px-4 rounded-full apple-dock-capsule flex items-center gap-3 text-[#F5F5F7]"
        >
          <span className="w-7 h-7 rounded-full bg-[#FF453A]/20 border border-[#FF453A]/60 text-[#FF453A] font-mono tabular-nums text-sm font-bold flex items-center justify-center animate-pulse">
            {countdownRemaining}
          </span>
          <span className="text-xs font-medium text-[#EBEBF5]/90">
            Recording starts in {countdownRemaining}s…
          </span>
          <button
            onClick={handleCancelCountdown}
            className="no-drag px-2.5 py-1 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.14] active:scale-[0.98] text-[11px] font-medium text-[#F5F5F7] transition-all"
          >
            Cancel
          </button>
        </motion.div>
      </div>
    )
  }

  // ── Launcher Dock Pill + Upward Popovers ─────────────────────────────────────
  return (
    <div className="studio-light-root h-screen w-screen flex flex-col justify-end items-center pt-6 pb-5 bg-transparent">
      {/* Upward Popovers (GPU-composited spring animation anchored from bottom center) */}
      <AnimatePresence mode="wait">
        {activePopover === 'audio' && (
          <motion.div
            key="audio-popover"
            data-dock-interactive="true"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
            style={{ transformOrigin: 'bottom center' }}
            className="no-drag mb-3 w-[356px] rounded-[14px] glass-elevated p-2.5 text-[#F5F5F7]"
          >
            {/* Computer Audio Toggle Row */}
            <div className="flex items-center justify-between px-2.5 py-2 rounded-[10px] bg-white/[0.04] border border-white/[0.06] mb-2.5">
              <div className="flex items-center gap-2.5">
                <Volume2
                  className={`w-4 h-4 ${sysAudioEnabled ? 'text-[#0A84FF]' : 'text-[#EBEBF5]/60'}`}
                  strokeWidth={1.5}
                />
                <span className="text-[13px] font-medium text-[#F5F5F7]">Computer audio</span>
              </div>
              <button
                role="switch"
                aria-checked={sysAudioEnabled}
                onClick={() => setSysAudioEnabled((v) => !v)}
                className={`toggle ${sysAudioEnabled ? 'bg-[#0A84FF]' : 'bg-[#3A3A3C]'}`}
              >
                <span className={`toggle-thumb ${sysAudioEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </div>

            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#EBEBF5]/35 px-2 mb-1.5">
              MICROPHONE
            </div>

            {/* Turn Off Microphone */}
            <button
              onClick={() => setMicEnabled(false)}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[12px] transition-colors mb-1 ${
                !micEnabled
                  ? 'bg-white/[0.09] text-white font-medium'
                  : 'text-[#EBEBF5]/75 hover:bg-white/[0.06]'
              }`}
            >
              <span className="flex items-center gap-2">
                <MicOff className="w-3.5 h-3.5 text-[#EBEBF5]/50" strokeWidth={1.5} />
                Turn Off Microphone
              </span>
              {!micEnabled && <Check className="w-3.5 h-3.5 text-[#0A84FF]" strokeWidth={2} />}
            </button>

            {/* All Available Microphones + Live Real-Time Blue Level Meters */}
            <div className="space-y-0.5 max-h-[180px] overflow-y-auto pr-0.5">
              {mics.length === 0 ? (
                <div className="px-2.5 py-2 text-[12px] text-[#EBEBF5]/40">
                  No microphone inputs detected
                </div>
              ) : (
                mics.map((dev) => {
                  const isSelected =
                    micEnabled && (micDeviceId === dev.deviceId || (!micDeviceId && dev === mics[0]))
                  const level = micMeterMap[dev.deviceId] ?? 0
                  return (
                    <button
                      key={dev.deviceId}
                      onClick={() => {
                        setMicDeviceId(dev.deviceId)
                        setMicEnabled(true)
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-[8px] text-left transition-colors ${
                        isSelected
                          ? 'bg-[#0A84FF]/15 border border-[#0A84FF]/35 text-white'
                          : 'border border-transparent text-[#EBEBF5]/80 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <Mic
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-[#0A84FF]' : 'text-[#EBEBF5]/50'
                          }`}
                          strokeWidth={1.5}
                        />
                        <span className="text-[12px] truncate">{dev.label}</span>
                      </div>

                      {/* Thin Apple Blue live audio meter */}
                      <div className="w-16 h-[3px] rounded-full bg-white/10 overflow-hidden shrink-0">
                        <div
                          className="h-full rounded-full bg-[#0A84FF] transition-[width] duration-75"
                          style={{ width: `${Math.round(level * 100)}%` }}
                        />
                      </div>

                      {isSelected && <Check className="w-3.5 h-3.5 text-[#0A84FF] shrink-0" strokeWidth={2} />}
                    </button>
                  )
                })
              )}
            </div>
          </motion.div>
        )}

        {activePopover === 'webcam' && (
          <motion.div
            key="webcam-popover"
            data-dock-interactive="true"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
            style={{ transformOrigin: 'bottom center' }}
            className="no-drag mb-3 w-[332px] rounded-[14px] glass-elevated p-2.5 text-[#F5F5F7] space-y-2.5"
          >
            {/* Live Camera Preview ONLY when Webcam is enabled; sleek muted state when Off */}
            {webcamEnabled ? (
              <div className="w-full h-[136px] rounded-xl bg-[#0D0D0F] border border-white/[0.08] overflow-hidden relative flex items-center justify-center">
                <video
                  ref={camPreviewVideoRef}
                  muted
                  playsInline
                  onLoadedData={() => setCamPreviewReady(true)}
                  className={`w-full h-full object-cover transition-opacity duration-200 ${
                    camPreviewReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                {!camPreviewReady && (
                  <span className="absolute text-[11px] text-[#EBEBF5]/40">
                    {cams.length === 0 ? 'No camera detected' : 'Starting camera…'}
                  </span>
                )}
              </div>
            ) : (
              <div className="w-full h-10 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-center gap-2 text-[12px] text-[#EBEBF5]/45">
                <VideoOff className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Camera Off</span>
              </div>
            )}

            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#EBEBF5]/35 px-1.5">
              CAMERA
            </div>

            <button
              onClick={() => setWebcamEnabled(false)}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[12px] transition-colors ${
                !webcamEnabled
                  ? 'bg-white/[0.09] text-white font-medium'
                  : 'text-[#EBEBF5]/75 hover:bg-white/[0.06]'
              }`}
            >
              <span className="flex items-center gap-2">
                <VideoOff className="w-3.5 h-3.5 text-[#EBEBF5]/50" strokeWidth={1.5} />
                Turn Off Webcam
              </span>
              {!webcamEnabled && <Check className="w-3.5 h-3.5 text-[#0A84FF]" strokeWidth={2} />}
            </button>

            <div className="space-y-0.5 max-h-[180px] overflow-y-auto pr-0.5">
              {cams.map((cam) => {
                const isSelected =
                  webcamEnabled &&
                  (webcamDeviceId === cam.deviceId || (!webcamDeviceId && cam === cams[0]))
                return (
                  <button
                    key={cam.deviceId}
                    onClick={() => {
                      setWebcamDeviceId(cam.deviceId)
                      setWebcamEnabled(true)
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-[12px] text-left transition-colors ${
                      isSelected
                        ? 'bg-[#0A84FF]/15 border border-[#0A84FF]/35 text-white'
                        : 'border border-transparent text-[#EBEBF5]/80 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      <Video
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isSelected ? 'text-[#0A84FF]' : 'text-[#EBEBF5]/50'
                        }`}
                        strokeWidth={1.5}
                      />
                      <span className="truncate">{cam.label}</span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#0A84FF] shrink-0" strokeWidth={2} />}
                  </button>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {warning && (
        <div
          data-dock-interactive="true"
          className="no-drag mb-2 px-3 py-1 rounded-full bg-[#FF9F0A]/15 border border-[#FF9F0A]/40 text-[11px] text-[#FFD60A] flex items-center gap-2 max-w-[540px]"
        >
          <span className="truncate">{warning}</span>
          <button onClick={clearWarning} className="text-[#FFD60A] hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* Main Frosted Capsule Dock */}
      <motion.div
        data-dock-interactive="true"
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
        style={{ transformOrigin: 'bottom center' }}
        className="h-14 px-3 rounded-full apple-dock-capsule flex items-center gap-2 text-[#F5F5F7]"
      >
        {/* Subtle Drag Edge */}
        <div
          data-dock-interactive="true"
          className="drag-region flex items-center text-[#EBEBF5]/25 hover:text-[#EBEBF5]/60 cursor-grab pl-0.5 pr-0.5 transition-colors"
          title="Drag Floating Dock"
        >
          <GripVertical className="w-3.5 h-3.5" strokeWidth={1.5} />
        </div>

        {/* Big Circular Apple Red Record Button */}
        <button
          onClick={handleRecordClick}
          title={selectedSource ? 'Start Recording (Ctrl+Shift+R)' : 'Pick a source & Start Recording'}
          className="no-drag group relative w-10 h-10 rounded-full bg-[#FF453A] hover:bg-[#FF5B52] active:scale-[0.95] flex items-center justify-center shadow-[0_4px_16px_rgba(255,69,58,0.4)] hover:shadow-[0_6px_22px_rgba(255,69,58,0.6)] border border-white/20 transition-all shrink-0"
        >
          <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm group-hover:scale-105 transition-transform" />
        </button>

        {/* Pick Source Rounded Button */}
        <button
          onClick={() => {
            setActivePopover(null)
            window.electronAPI?.openVisualSourcePicker?.()
          }}
          title={selectedSource ? `Selected: ${sourceLabel}` : 'Choose Window, Screen, or Custom Area'}
          className={`no-drag h-9 px-3.5 rounded-full border flex items-center gap-2 text-[12px] font-medium max-w-[180px] active:scale-[0.98] transition-all shrink-0 ${
            selectedSource
              ? 'bg-[#0A84FF]/15 border-[#0A84FF]/45 text-white hover:bg-[#0A84FF]/22'
              : 'bg-white/[0.06] hover:bg-white/[0.11] border-white/[0.08] text-[#F5F5F7]'
          }`}
        >
          <Monitor
            className={`w-3.5 h-3.5 shrink-0 ${selectedSource ? 'text-[#0A84FF]' : 'text-[#EBEBF5]/70'}`}
            strokeWidth={1.5}
          />
          <span className="truncate">{sourceLabel}</span>
        </button>

        <div className="h-6 w-px bg-white/[0.08] mx-0.5 shrink-0" />

        {/* Microphone Popover Button */}
        <button
          onClick={() => setActivePopover((prev) => (prev === 'audio' ? null : 'audio'))}
          title="Audio & Live Microphones"
          className={`no-drag w-9 h-9 rounded-full border flex items-center justify-center active:scale-[0.97] transition-all shrink-0 ${
            micEnabled || sysAudioEnabled
              ? 'bg-[#0A84FF]/18 border-[#0A84FF]/50 text-[#0A84FF] shadow-[0_0_14px_rgba(10,132,255,0.28)]'
              : activePopover === 'audio'
              ? 'bg-white/[0.14] border-white/20 text-white'
              : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#EBEBF5]/70 hover:text-white'
          }`}
        >
          {micEnabled || sysAudioEnabled ? (
            <Mic className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <MicOff className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>

        {/* Webcam Popover Button */}
        <button
          onClick={() => setActivePopover((prev) => (prev === 'webcam' ? null : 'webcam'))}
          title="Webcam Overlay"
          className={`no-drag w-9 h-9 rounded-full border flex items-center justify-center active:scale-[0.97] transition-all shrink-0 ${
            webcamEnabled
              ? 'bg-[#0A84FF]/18 border-[#0A84FF]/50 text-[#0A84FF] shadow-[0_0_14px_rgba(10,132,255,0.28)]'
              : activePopover === 'webcam'
              ? 'bg-white/[0.14] border-white/20 text-white'
              : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#EBEBF5]/55 hover:text-white'
          }`}
        >
          {webcamEnabled ? (
            <Video className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <VideoOff className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>

        {/* Countdown Stopwatch Button (0 -> 3 -> 5) */}
        <button
          onClick={cycleCountdown}
          title={`Countdown Timer: ${countdownOption}s (click to cycle 0 -> 3 -> 5)`}
          className={`no-drag h-9 px-2.5 rounded-full border flex items-center gap-1 text-[12px] font-mono tabular-nums font-medium active:scale-[0.97] transition-all shrink-0 ${
            countdownOption > 0
              ? 'bg-[#0A84FF]/15 border-[#0A84FF]/45 text-[#0A84FF]'
              : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#EBEBF5]/75 hover:text-white'
          }`}
        >
          <Timer className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>{countdownOption}</span>
        </button>

        {/* Invisible Teleprompter Button */}
        <button
          onClick={() => {
            setActivePopover(null)
            window.electronAPI?.toggleTeleprompter?.()
          }}
          title="Invisible Teleprompter (Hidden in Screen Capture)"
          className={`no-drag w-9 h-9 rounded-full border flex items-center justify-center active:scale-[0.97] transition-all shrink-0 ${
            teleprompterOpen
              ? 'bg-[#0A84FF]/20 border-[#0A84FF]/55 text-[#60A5FA] shadow-[0_0_14px_rgba(10,132,255,0.28)]'
              : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#EBEBF5]/70 hover:text-white'
          }`}
        >
          <FileText className="w-4 h-4" strokeWidth={1.5} />
        </button>

        {/* Home / Studio Library Button */}
        <button
          onClick={() => {
            setActivePopover(null)
            window.electronAPI?.openStudioLibrary?.()
          }}
          title={`Open ${APP_NAME} Studio & Recent Recordings Library`}
          className="no-drag w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.12] active:scale-[0.97] border border-white/[0.08] text-[#EBEBF5]/70 hover:text-white flex items-center justify-center transition-all shrink-0"
        >
          <Home className="w-4 h-4" strokeWidth={1.5} />
        </button>

        {/* Close (X) Button */}
        <button
          onClick={() => window.electronAPI?.closeDock?.()}
          title={`Close ${APP_NAME}`}
          className="no-drag w-9 h-9 rounded-full bg-white/[0.04] hover:bg-[#FF453A]/20 active:scale-[0.97] border border-white/[0.08] hover:border-[#FF453A]/45 text-[#EBEBF5]/55 hover:text-[#FF453A] flex items-center justify-center transition-all shrink-0"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </motion.div>
    </div>
  )
}
