// Core recording hook — handles MediaRecorder (screen + optional webcam + mic),
// pause/resume, highlight markers, live mic waveform telemetry, and Floating HUD sync.

import { useState, useRef, useCallback, useEffect } from 'react'
import { loadStudioPreferences } from '../utils/libraryStore'
import type { FullCamSegment } from '../utils/autoZoom'

export type RecordingState = 'idle' | 'recording' | 'saving'

export interface SavedResult {
  videoPath: string
  eventsPath: string
  camPath?: string | null
  folder: string
}

const DEFAULT_LEVELS = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]

function timestamp() {
  const now = new Date()
  const pad = (n: number, len = 2) => String(n).padStart(len, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_` +
    `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
  )
}

export function useRecorder(options?: { fromDock?: boolean }) {
  const fromDock = Boolean(options?.fromDock)
  const [state, setState] = useState<RecordingState>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [markerCount, setMarkerCount] = useState(0)
  const [isFullCam, setIsFullCam] = useState(false)
  const [webcamActive, setWebcamActive] = useState(false)
  const [micLevels, setMicLevels] = useState<number[]>(DEFAULT_LEVELS)
  const [savedResult, setSavedResult] = useState<SavedResult | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const camRecorderRef = useRef<MediaRecorder | null>(null)
  const extraStreamsRef = useRef<MediaStream[]>([])
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const cropTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const cropVideoRef = useRef<HTMLVideoElement | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const camChunksRef = useRef<Blob[]>([])
  const chunkQueueRef = useRef<Promise<void>>(Promise.resolve())
  const camChunkQueueRef = useRef<Promise<void>>(Promise.resolve())
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const hudSyncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stateRef = useRef<RecordingState>('idle')
  const stopPromiseRef = useRef<Promise<SavedResult | null> | null>(null)
  const isPausedRef = useRef(false)
  const micActiveRef = useRef(false)
  const webcamActiveRef = useRef(false)
  const isFullCamRef = useRef(false)
  const fullCamOpenStartRef = useRef<number | null>(null)
  const fullCamSegmentsRef = useRef<FullCamSegment[]>([])
  const nativeCursorHiddenRef = useRef(false)
  const markerCountRef = useRef(0)
  const activeMsRef = useRef(0)
  const lastTickAtRef = useRef(0)

  stateRef.current = state
  isPausedRef.current = isPaused
  markerCountRef.current = markerCount

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (hudSyncTimerRef.current) {
      clearInterval(hudSyncTimerRef.current)
      hudSyncTimerRef.current = null
    }
  }, [])

  const clearWarning = useCallback(() => setWarning(null), [])

  const cleanupStreams = useCallback(() => {
    if (cropTimerRef.current) {
      clearInterval(cropTimerRef.current)
      cropTimerRef.current = null
    }
    if (cropVideoRef.current) {
      try {
        cropVideoRef.current.pause()
        cropVideoRef.current.srcObject = null
      } catch {
        // ignore
      }
      cropVideoRef.current = null
    }
    for (const s of extraStreamsRef.current) {
      s.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {
          // ignore
        }
      })
    }
    extraStreamsRef.current = []
    analyserRef.current = null
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    setMicLevels(DEFAULT_LEVELS)
  }, [])

  const sampleMicLevels = useCallback((): number[] => {
    const analyser = analyserRef.current
    if (!analyser || !micActiveRef.current || isPausedRef.current) {
      return DEFAULT_LEVELS
    }
    const bins = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteFrequencyData(bins)
    const out: number[] = []
    const step = Math.max(1, Math.floor(bins.length / 8))
    for (let i = 0; i < 8; i++) {
      let peak = 0
      for (let j = 0; j < step; j++) {
        const idx = Math.min(bins.length - 1, i * step + j)
        if (bins[idx] > peak) peak = bins[idx]
      }
      out.push(Math.min(1, (peak / 255) * 1.45))
    }
    return out
  }, [])

  const pushHudState = useCallback(() => {
    if (stateRef.current !== 'recording') return
    const levels = sampleMicLevels()
    if (fromDock) {
      setMicLevels(levels)
      return
    }
    window.electronAPI
      ?.syncHudState?.({
        elapsed: Math.floor(activeMsRef.current / 1000),
        isPaused: isPausedRef.current,
        micEnabled: micActiveRef.current,
        micLevels: levels,
        markerCount: markerCountRef.current,
        webcamEnabled: webcamActiveRef.current,
        fullCamActive: isFullCamRef.current,
      })
      .catch(() => {})
  }, [sampleMicLevels, fromDock])

  const getCurrentActiveRecordingMs = useCallback((): number => {
    if (isPausedRef.current || lastTickAtRef.current <= 0) {
      return activeMsRef.current
    }
    return activeMsRef.current + Math.max(0, Date.now() - lastTickAtRef.current)
  }, [])

  const startRecording = useCallback(
    async (
      source: DesktopSource,
      micEnabled: boolean,
      sysAudioEnabled: boolean,
      webcamEnabled = false,
      webcamDeviceId = '',
      micDeviceId = '',
      cropRect?: PickerCropRect | null
    ) => {
      const warnings: string[] = []
      try {
        setState('recording')
        setIsPaused(false)
        setMarkerCount(0)
        setSavedResult(null)
        setWarning(null)
        setElapsed(0)
        isPausedRef.current = false
        markerCountRef.current = 0
        activeMsRef.current = 0
        extraStreamsRef.current = []
        micActiveRef.current = false
        webcamActiveRef.current = false
        isFullCamRef.current = false
        fullCamOpenStartRef.current = null
        fullCamSegmentsRef.current = []
        setIsFullCam(false)
        setWebcamActive(false)

        const outputDir = await window.electronAPI.getRecordingsPath()
        const studioPrefs = loadStudioPreferences()

        // Try FFmpeg cursor-free screen capture first (Windows gdigrab -draw_mouse 0)
        const startRes = await window.electronAPI.startRecording(outputDir, fromDock, {
          sourceId: source.id,
          displayId: source.display_id,
          cropRect: cropRect ?? null,
          preferFfmpegCapture: studioPrefs.preferFfmpegCapture,
          captureFps: studioPrefs.captureFps,
          webcamEnabled,
        })
        const usingFfmpegVideo = startRes?.mode === 'ffmpeg'
        const nativeCursorHidden = Boolean(startRes?.nativeCursorHidden)
        nativeCursorHiddenRef.current = nativeCursorHidden

        let desktopAudioStream: MediaStream | null = null
        let desktopScreenStream: MediaStream | null = null

        if (usingFfmpegVideo) {
          // Only grab tiny low-cost loopback stream if System Audio is enabled; FFmpeg handles 100% of video
          if (sysAudioEnabled) {
            try {
              const stream: MediaStream = await (navigator.mediaDevices as any).getUserMedia({
                audio: {
                  mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: source.id,
                  },
                } as any,
                video: {
                  mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: source.id,
                    minWidth: 16,
                    maxWidth: 64,
                    minHeight: 16,
                    maxHeight: 64,
                    maxFrameRate: 5,
                  },
                } as any,
              })
              desktopAudioStream = stream
              extraStreamsRef.current.push(stream)
            } catch (sysErr) {
              console.warn('System loopback audio capture unavailable:', sysErr)
              warnings.push('System audio could not be captured for this source.')
            }
          }
        } else {
          // Fallback Chromium capture (e.g. non-Windows or gdigrab unavailable)
          const stream: MediaStream = await (navigator.mediaDevices as any).getUserMedia({
            audio: sysAudioEnabled
              ? ({
                  mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: source.id,
                  },
                } as any)
              : false,
            video: {
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: source.id,
                maxWidth: 1920,
                maxHeight: 1080,
                maxFrameRate: 30,
              },
            } as any,
          })
          desktopScreenStream = stream
          extraStreamsRef.current.push(stream)
          nativeCursorHiddenRef.current = false
        }

        // Optional Custom Area cropping only needed in Chromium fallback mode
        let videoSourceStream: MediaStream | null = desktopScreenStream
        if (!usingFfmpegVideo && desktopScreenStream && cropRect && cropRect.normW > 0.02 && cropRect.normH > 0.02) {
          try {
            const vid = document.createElement('video')
            vid.muted = true
            vid.playsInline = true
            vid.srcObject = desktopScreenStream
            cropVideoRef.current = vid
            await vid.play()
            await new Promise<void>((resolve) => {
              if (vid.videoWidth > 0) resolve()
              else vid.onloadedmetadata = () => resolve()
              setTimeout(resolve, 800)
            })

            const fullW = vid.videoWidth || 1920
            const fullH = vid.videoHeight || 1080
            const sx = Math.max(0, Math.round(cropRect.normX * fullW))
            const sy = Math.max(0, Math.round(cropRect.normY * fullH))
            const sw = Math.max(64, Math.min(fullW - sx, Math.round(cropRect.normW * fullW)))
            const sh = Math.max(64, Math.min(fullH - sy, Math.round(cropRect.normH * fullH)))

            const canvas = document.createElement('canvas')
            canvas.width = sw % 2 === 0 ? sw : sw - 1
            canvas.height = sh % 2 === 0 ? sh : sh - 1
            const ctx = canvas.getContext('2d')
            if (ctx) {
              ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
              cropTimerRef.current = setInterval(() => {
                if (vid.readyState >= 2) {
                  ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
                }
              }, 33)
              const croppedStream = canvas.captureStream(30)
              extraStreamsRef.current.push(croppedStream)
              videoSourceStream = new MediaStream([
                ...croppedStream.getVideoTracks(),
                ...desktopScreenStream.getAudioTracks(),
              ])
            }
          } catch (cropErr) {
            console.warn('Custom area crop failed, falling back to full stream:', cropErr)
          }
        }

        // Mix Microphone + System Audio via Web Audio AudioContext
        let mixedAudioStream: MediaStream | null = null
        const sysAudioTracks =
          (usingFfmpegVideo ? desktopAudioStream : videoSourceStream)?.getAudioTracks() ?? []

        if (micEnabled || (sysAudioEnabled && sysAudioTracks.length > 0)) {
          try {
            const ctx = new AudioContext()
            audioCtxRef.current = ctx
            const dest = ctx.createMediaStreamDestination()

            if (micEnabled) {
              try {
                const micStream = await navigator.mediaDevices.getUserMedia({
                  audio: {
                    deviceId: micDeviceId ? { ideal: micDeviceId } : undefined,
                    echoCancellation: true,
                    noiseSuppression: true,
                  },
                  video: false,
                })
                extraStreamsRef.current.push(micStream)
                micActiveRef.current = true
                const micSource = ctx.createMediaStreamSource(micStream)
                micSource.connect(dest)

                const analyser = ctx.createAnalyser()
                analyser.fftSize = 64
                analyser.smoothingTimeConstant = 0.65
                micSource.connect(analyser)
                analyserRef.current = analyser
              } catch (micErr) {
                const reason = micErr instanceof Error ? micErr.message : 'unavailable'
                console.warn('Microphone failed to start:', micErr)
                warnings.push(`Microphone could not start (${reason}). Recording without mic.`)
              }
            }

            if (sysAudioEnabled && sysAudioTracks.length > 0) {
              const sysOnly = new MediaStream(sysAudioTracks)
              ctx.createMediaStreamSource(sysOnly).connect(dest)
            }

            if (dest.stream.getAudioTracks().length > 0 && (micActiveRef.current || sysAudioEnabled)) {
              mixedAudioStream = dest.stream
            }
          } catch (audioMixErr) {
            console.warn('Audio mix failed:', audioMixErr)
          }
        }

        let camRecorder: MediaRecorder | null = null
        camChunksRef.current = []
        camChunkQueueRef.current = Promise.resolve()
        if (webcamEnabled) {
          try {
            const camStream = await navigator.mediaDevices.getUserMedia({
              video: {
                deviceId: webcamDeviceId ? { ideal: webcamDeviceId } : undefined,
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 },
              },
              audio: false,
            })
            extraStreamsRef.current.push(camStream)

            const camMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
              ? 'video/webm;codecs=vp9'
              : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
              ? 'video/webm;codecs=vp8'
              : 'video/webm'

            camRecorder = new MediaRecorder(camStream, {
              mimeType: camMime,
              videoBitsPerSecond: 3_000_000,
            })
            camRecorder.ondataavailable = (e) => {
              const data = e.data
              if (!data || data.size <= 0) return
              camChunkQueueRef.current = camChunkQueueRef.current.then(() => {
                camChunksRef.current.push(data)
              })
            }
            camRecorderRef.current = camRecorder
          } catch (camErr) {
            const reason = camErr instanceof Error ? camErr.message : 'unavailable'
            console.warn('Webcam capture failed, continuing screen-only:', camErr)
            camRecorderRef.current = null
            warnings.push(`Webcam could not start (${reason}). Continuing screen-only.`)
          }
        } else {
          camRecorderRef.current = null
        }

        if (warnings.length > 0) {
          setWarning(warnings.join(' '))
        }

        chunksRef.current = []
        chunkQueueRef.current = Promise.resolve()
        let mr: MediaRecorder | null = null

        if (usingFfmpegVideo) {
          // Record audio-only WebM if audio exists (FFmpeg handles video natively)
          if (mixedAudioStream) {
            const audMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : 'audio/webm'
            mr = new MediaRecorder(mixedAudioStream, {
              mimeType: audMime,
              audioBitsPerSecond: 192_000,
            })
          }
        } else if (videoSourceStream) {
          const finalStream = mixedAudioStream
            ? new MediaStream([
                ...videoSourceStream.getVideoTracks(),
                ...mixedAudioStream.getAudioTracks(),
              ])
            : videoSourceStream

          const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
            ? 'video/webm;codecs=vp9'
            : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
            ? 'video/webm;codecs=vp8'
            : 'video/webm'

          mr = new MediaRecorder(finalStream, {
            mimeType,
            videoBitsPerSecond: 8_000_000,
          })
        }

        if (mr) {
          mr.ondataavailable = (e) => {
            const data = e.data
            if (!data || data.size <= 0) return
            chunkQueueRef.current = chunkQueueRef.current.then(() => {
              chunksRef.current.push(data)
            })
          }
          mediaRecorderRef.current = mr
          mr.start(500)
        } else {
          mediaRecorderRef.current = null
        }

        if (camRecorder) {
          camRecorder.start(500)
          webcamActiveRef.current = true
          setWebcamActive(true)
        } else {
          webcamActiveRef.current = false
          setWebcamActive(false)
        }

        window.electronAPI?.notifyRecordingStarted?.().catch(() => {})

        lastTickAtRef.current = Date.now()
        timerRef.current = setInterval(() => {
          const now = Date.now()
          if (!isPausedRef.current) {
            activeMsRef.current += now - lastTickAtRef.current
            setElapsed(Math.floor(activeMsRef.current / 1000))
          }
          lastTickAtRef.current = now
        }, 250)

        hudSyncTimerRef.current = setInterval(() => {
          pushHudState()
        }, 85)
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to start recording'
        console.error('Start recording failed:', err)
        cleanupStreams()
        clearTimers()
        window.electronAPI?.abortRecording?.(fromDock).catch(() => {})
        setWarning(msg)
        setState('idle')
      }
    },
    [clearTimers, cleanupStreams, pushHudState, fromDock]
  )

  const togglePause = useCallback(async () => {
    if (stateRef.current !== 'recording') return
    const mr = mediaRecorderRef.current
    const camMr = camRecorderRef.current
    const nextPaused = !isPausedRef.current

    try {
      if (nextPaused) {
        const now = Date.now()
        activeMsRef.current += Math.max(0, now - lastTickAtRef.current)
        lastTickAtRef.current = now
        if (mr && mr.state === 'recording') mr.pause()
        if (camMr && camMr.state === 'recording') camMr.pause()
      } else {
        lastTickAtRef.current = Date.now()
        if (mr && mr.state === 'paused') mr.resume()
        if (camMr && camMr.state === 'paused') camMr.resume()
      }
      isPausedRef.current = nextPaused
      setIsPaused(nextPaused)
      await window.electronAPI?.setRecordingPaused?.(nextPaused)
      pushHudState()
    } catch (err) {
      console.warn('Pause/resume failed:', err)
    }
  }, [pushHudState])

  const toggleFullCam = useCallback(async () => {
    if (stateRef.current !== 'recording' || !webcamActiveRef.current) return
    if (window.electronAPI?.toggleFullCam) {
      try {
        const res = await window.electronAPI.toggleFullCam()
        if (res?.ok) {
          isFullCamRef.current = res.isFullCam
          setIsFullCam(res.isFullCam)
          if (Array.isArray(res.segments)) {
            fullCamSegmentsRef.current = res.segments
          }
          pushHudState()
          return
        }
      } catch {
        // fall through to local toggle if IPC fails
      }
    }
    const nowMs = Math.max(0, Math.round(getCurrentActiveRecordingMs()))
    if (!isFullCamRef.current) {
      isFullCamRef.current = true
      fullCamOpenStartRef.current = nowMs
      setIsFullCam(true)
    } else {
      const startTime = fullCamOpenStartRef.current ?? nowMs
      if (nowMs > startTime + 50) {
        fullCamSegmentsRef.current = [
          ...fullCamSegmentsRef.current,
          {
            id: `fullcam-${Date.now()}-${fullCamSegmentsRef.current.length}`,
            startTime,
            endTime: nowMs,
          },
        ]
      }
      isFullCamRef.current = false
      fullCamOpenStartRef.current = null
      setIsFullCam(false)
    }
    pushHudState()
  }, [getCurrentActiveRecordingMs, pushHudState])

  const dropMarker = useCallback(async () => {
    if (stateRef.current !== 'recording') return
    try {
      const res = await window.electronAPI?.dropHighlightMarker?.()
      if (res?.ok) {
        markerCountRef.current += 1
        setMarkerCount(markerCountRef.current)
        pushHudState()
      }
    } catch (err) {
      console.warn('Drop marker failed:', err)
    }
  }, [pushHudState])

  const stopMediaRecorderSafely = useCallback(
    async (
      recorder: MediaRecorder | null,
      queueRef: React.MutableRefObject<Promise<void>>,
      timeoutMs = 15000
    ): Promise<void> => {
      if (!recorder || recorder.state === 'inactive') {
        await queueRef.current
        return
      }
      await new Promise<void>((resolve) => {
        let settled = false
        let onStopSeen = false
        let finalDataSeen = false
        const prevOnData = recorder.ondataavailable

        const cleanup = () => {
          recorder.removeEventListener('dataavailable', onFinalData)
          recorder.removeEventListener('stop', onStopEvt)
          recorder.removeEventListener('error', onErrEvt)
          clearTimeout(timer)
          clearTimeout(graceAfterStopTimer)
        }

        let graceAfterStopTimer: ReturnType<typeof setTimeout> | undefined
        const done = () => {
          if (settled) return
          settled = true
          cleanup()
          resolve()
        }

        const maybeFinish = () => {
          if (onStopSeen && finalDataSeen) done()
        }

        const onFinalData = (e: BlobEvent) => {
          // Ensure any data event delivered during stop finishes enqueueing before resolving
          if (e.data && e.data.size > 0 && !prevOnData) {
            queueRef.current = queueRef.current.then(() => {})
          }
          finalDataSeen = true
          maybeFinish()
        }

        const onStopEvt = () => {
          onStopSeen = true
          if (finalDataSeen) {
            done()
          } else {
            // Allow final queued dataavailable event to deliver cleanly if triggered around stop
            graceAfterStopTimer = setTimeout(done, 120)
          }
        }

        const onErrEvt = () => done()

        const timer = setTimeout(() => {
          console.warn('[Recorder] MediaRecorder.stop() timed out; continuing finalization.')
          done()
        }, timeoutMs)

        recorder.addEventListener('dataavailable', onFinalData)
        recorder.addEventListener('stop', onStopEvt)
        recorder.addEventListener('error', onErrEvt)

        try {
          if (recorder.state === 'recording' || recorder.state === 'paused') {
            if (recorder.state === 'recording') {
              try {
                recorder.requestData()
              } catch {
                // ignore flush error before stop
              }
            }
            recorder.stop()
          } else {
            done()
          }
        } catch (err) {
          console.warn('[Recorder] MediaRecorder.stop() threw:', err)
          done()
        }
      })
      // Strictly wait for all queued ondataavailable pushes to complete in order
      await queueRef.current
    },
    []
  )

  const stopRecording = useCallback(async (): Promise<SavedResult | null> => {
    if (stopPromiseRef.current) return stopPromiseRef.current
    if (stateRef.current !== 'recording') return null

    clearTimers()
    const mr = mediaRecorderRef.current
    const camMr = camRecorderRef.current

    const finalActiveMs = Math.max(0, Math.round(getCurrentActiveRecordingMs()))
    if (isFullCamRef.current && fullCamOpenStartRef.current !== null) {
      const startTime = fullCamOpenStartRef.current
      if (finalActiveMs > startTime + 50) {
        fullCamSegmentsRef.current = [
          ...fullCamSegmentsRef.current,
          {
            id: `fullcam-${Date.now()}-${fullCamSegmentsRef.current.length}`,
            startTime,
            endTime: finalActiveMs,
          },
        ]
      }
    }
    isFullCamRef.current = false
    fullCamOpenStartRef.current = null
    setIsFullCam(false)
    const recordedFullCamSegments = [...fullCamSegmentsRef.current]
    fullCamSegmentsRef.current = []
    webcamActiveRef.current = false
    setWebcamActive(false)

    stateRef.current = 'saving'
    setState('saving')
    setIsPaused(false)
    isPausedRef.current = false

    const run = (async (): Promise<SavedResult | null> => {
      let saved: SavedResult | null = null

      try {
        const outputDir = await window.electronAPI.getRecordingsPath()

        await Promise.all([
          stopMediaRecorderSafely(mr, chunkQueueRef, 15000),
          stopMediaRecorderSafely(camMr, camChunkQueueRef, 15000),
        ])
        await Promise.all([chunkQueueRef.current, camChunkQueueRef.current])

        if (mr) {
          try {
            mr.stream.getTracks().forEach((t) => {
              try { t.stop() } catch { /* ignore */ }
            })
          } catch {
            // ignore
          }
          mediaRecorderRef.current = null
        }

        if (camMr) {
          try {
            camMr.stream.getTracks().forEach((t) => {
              try { t.stop() } catch { /* ignore */ }
            })
          } catch {
            // ignore
          }
          camRecorderRef.current = null
        }
        cleanupStreams()

        let arrayBuffer: ArrayBuffer = new ArrayBuffer(0)
        if (chunksRef.current.length > 0) {
          try {
            const blob = new Blob(chunksRef.current, { type: 'video/webm' })
            arrayBuffer = await blob.arrayBuffer()
          } catch (blobErr) {
            console.warn('[Recorder] Failed to assemble audio/video chunks:', blobErr)
          }
        }
        chunksRef.current = []

        let camBuffer: ArrayBuffer | null = null
        if (camChunksRef.current.length > 0) {
          try {
            const camBlob = new Blob(camChunksRef.current, { type: 'video/webm' })
            if (camBlob.size > 0) {
              camBuffer = await camBlob.arrayBuffer()
            }
          } catch (camBlobErr) {
            console.warn('[Recorder] Failed to assemble webcam chunks:', camBlobErr)
          }
        }
        camChunksRef.current = []

        let mainFullCamSegments: Array<{ id: string; startTime: number; endTime: number }> = []
        try {
          if (window.electronAPI?.getFullCamSegments) {
            mainFullCamSegments = await window.electronAPI.getFullCamSegments()
          }
        } catch {
          // ignore
        }
        const finalFullCamSegments =
          mainFullCamSegments.length > 0 ? mainFullCamSegments : recordedFullCamSegments

        const basename = `rec_${timestamp()}`
        const result = await window.electronAPI.stopRecording(
          arrayBuffer,
          outputDir,
          basename,
          camBuffer,
          fromDock,
          nativeCursorHiddenRef.current,
          finalFullCamSegments
        )
        const folder = result.videoPath.replace(/[\\/][^\\/]+$/, '')
        saved = { ...result, folder }
        setSavedResult(saved)
      } catch (err) {
        console.error('Save failed:', err)
        setWarning(err instanceof Error ? err.message : 'Failed to save recording')
      } finally {
        stopPromiseRef.current = null
        stateRef.current = 'idle'
        setState('idle')
        setElapsed(0)
        setMarkerCount(0)
      }

      return saved
    })()

    stopPromiseRef.current = run
    return run
  }, [clearTimers, cleanupStreams, fromDock, getCurrentActiveRecordingMs, stopMediaRecorderSafely])

  // Listen to Electron authoritative Full Cam state broadcasts (Alt+C / Dock / HUD)
  useEffect(() => {
    if (!window.electronAPI?.onFullCamState) return
    return window.electronAPI.onFullCamState((payload) => {
      if (stateRef.current !== 'recording') return
      isFullCamRef.current = Boolean(payload.isFullCam)
      setIsFullCam(Boolean(payload.isFullCam))
      if (Array.isArray(payload.segments)) {
        fullCamSegmentsRef.current = payload.segments
      }
      pushHudState()
    })
  }, [pushHudState])

  // Listen to Floating HUD commands
  useEffect(() => {
    if (!window.electronAPI?.onHudCommand) return
    return window.electronAPI.onHudCommand((cmd) => {
      if (cmd === 'stop') stopRecording()
      else if (cmd === 'toggle-pause') togglePause()
      else if (cmd === 'drop-marker') dropMarker()
    })
  }, [stopRecording, togglePause, dropMarker])

  // Guarantee hardware streams, AudioContext, and timers release if hook unmounts cleanly
  useEffect(() => {
    return () => {
      clearTimers()
      cleanupStreams()
    }
  }, [clearTimers, cleanupStreams])

  return {
    state,
    elapsed,
    isPaused,
    markerCount,
    isFullCam,
    webcamActive,
    micLevels,
    savedResult,
    warning,
    clearWarning,
    startRecording,
    stopRecording,
    togglePause,
    dropMarker,
    toggleFullCam,
  }
}
