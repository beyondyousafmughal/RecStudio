import { useEffect, useState } from 'react'
import { FileText, Flag, Mic, MicOff, Pause, PenTool, Play, Square, GripVertical, Video } from 'lucide-react'

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function FloatingHud() {
  const [hudState, setHudState] = useState<HudStatePayload>({
    elapsed: 0,
    isPaused: false,
    micEnabled: false,
    micLevels: [0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15],
    markerCount: 0,
    webcamEnabled: false,
    fullCamActive: false,
  })
  const [markerFlash, setMarkerFlash] = useState(false)
  const [teleprompterOpen, setTeleprompterOpen] = useState(false)
  const [annotateActive, setAnnotateActive] = useState(false)
  const [fullCamActive, setFullCamActive] = useState(false)

  useEffect(() => {
    window.electronAPI?.getTeleprompterState?.().then((s) => setTeleprompterOpen(Boolean(s?.open))).catch(() => {})
    window.electronAPI?.getAnnotationState?.().then((s) => setAnnotateActive(Boolean(s?.active))).catch(() => {})

    const offTp = window.electronAPI?.onTeleprompterState?.((p) => setTeleprompterOpen(Boolean(p.open)))
    const offAnn = window.electronAPI?.onAnnotationMode?.((p) => setAnnotateActive(Boolean(p.active)))
    const offHud = window.electronAPI?.onHudState?.((next) => {
      setHudState(next)
      if (typeof next.fullCamActive === 'boolean') {
        setFullCamActive(next.fullCamActive)
      }
    })
    const offFullCam = window.electronAPI?.onFullCamState?.((p) => {
      setFullCamActive(Boolean(p.isFullCam))
    })

    return () => {
      offTp?.()
      offAnn?.()
      offHud?.()
      offFullCam?.()
    }
  }, [])

  const triggerMarker = () => {
    window.electronAPI?.sendHudCommand?.('drop-marker')
    setMarkerFlash(true)
    setTimeout(() => setMarkerFlash(false), 380)
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'm') {
        e.preventDefault()
        triggerMarker()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const levels = hudState.micLevels?.length === 8
    ? hudState.micLevels
    : [0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15]

  return (
    <div className="studio-light-root h-screen w-screen flex items-center justify-center p-2 bg-transparent">
      <div className="h-12 px-3.5 rounded-full apple-dock-capsule flex items-center gap-3 text-[#F5F5F7]">
        {/* Drag handle */}
        <div className="drag-region flex items-center text-[#EBEBF5]/30 hover:text-[#EBEBF5]/70 cursor-grab pr-0.5 transition-colors" title="Drag HUD">
          <GripVertical className="w-3.5 h-3.5" strokeWidth={1.5} />
        </div>

        {/* Live Pulse + Timer */}
        <div className="flex items-center gap-2 no-drag">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              hudState.isPaused
                ? 'bg-[#FF9F0A]'
                : 'bg-[#FF453A] animate-pulse-rec recording-glow'
            }`}
          />
          <span className="font-mono text-[13px] font-semibold tabular-nums tracking-tight text-white min-w-[46px]">
            {formatTimer(hudState.elapsed)}
          </span>
        </div>

        <div className="h-5 w-px bg-white/[0.08]" />

        {/* Mini Live Mic Waveform */}
        <div className="flex items-center gap-1.5 no-drag" title={hudState.micEnabled ? 'Mic live' : 'Mic muted'}>
          {hudState.micEnabled ? (
            <Mic className="w-3.5 h-3.5 text-[#30D158] shrink-0" strokeWidth={1.5} />
          ) : (
            <MicOff className="w-3.5 h-3.5 text-[#EBEBF5]/30 shrink-0" strokeWidth={1.5} />
          )}
          <div className="flex items-center gap-[3px] h-5 w-11 justify-center">
            {levels.map((lvl, idx) => {
              const hPct = hudState.micEnabled && !hudState.isPaused
                ? Math.max(18, Math.min(100, Math.round(lvl * 100)))
                : 18
              return (
                <div
                  key={idx}
                  className={`w-[2.5px] rounded-full transition-all duration-75 ${
                    hudState.micEnabled && !hudState.isPaused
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

        {/* Controls */}
        <div className="flex items-center gap-1.5 no-drag">
          <button
            onClick={() => window.electronAPI?.sendHudCommand?.('toggle-pause')}
            title={hudState.isPaused ? 'Resume recording' : 'Pause recording'}
            className="h-8 px-2.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.12] active:scale-[0.98] border border-white/[0.08] text-[#F5F5F7] flex items-center gap-1.5 text-xs font-medium transition-all"
          >
            {hudState.isPaused ? (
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
            onClick={triggerMarker}
            title="Drop Highlight Marker (M or Ctrl+Shift+M)"
            className={`h-8 px-2.5 rounded-[8px] border text-xs font-medium flex items-center gap-1.5 active:scale-[0.98] transition-all ${
              markerFlash
                ? 'bg-[#0A84FF]/25 border-[#0A84FF] text-white scale-105'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#F5F5F7]'
            }`}
          >
            <Flag className="w-3.5 h-3.5 text-[#0A84FF]" strokeWidth={1.5} />
            <span>M</span>
            {hudState.markerCount > 0 && (
              <span className="font-mono tabular-nums text-[10px] px-1.5 rounded-full bg-[#0A84FF]/25 text-white">
                {hudState.markerCount}
              </span>
            )}
          </button>

          <button
            onClick={() => window.electronAPI?.toggleAnnotation?.()}
            title="Live Screen Pen (Ctrl+D)"
            className={`h-8 w-8 rounded-[8px] border flex items-center justify-center active:scale-[0.98] transition-all ${
              annotateActive
                ? 'bg-[#22D3EE]/25 border-[#22D3EE] text-[#22D3EE]'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#EBEBF5]/80 hover:text-white'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>

          <button
            onClick={() => window.electronAPI?.toggleTeleprompter?.()}
            title="Invisible Teleprompter"
            className={`h-8 w-8 rounded-[8px] border flex items-center justify-center active:scale-[0.98] transition-all ${
              teleprompterOpen
                ? 'bg-[#0A84FF]/25 border-[#0A84FF] text-[#60A5FA]'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#EBEBF5]/80 hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>

          {hudState.webcamEnabled && (
            <button
              onClick={() => window.electronAPI?.toggleFullCam?.()}
              title="Toggle Full-Screen Camera (Alt+C)"
              className={`h-8 px-2.5 rounded-[8px] border text-xs font-medium flex items-center gap-1.5 active:scale-[0.98] transition-all ${
                fullCamActive
                  ? 'bg-[#2580FF] border-[#60A5FA] text-white shadow-[0_0_12px_rgba(37,128,255,0.45)]'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-[#EBEBF5]/85 hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5" strokeWidth={1.7} />
              <span>Full Cam</span>
            </button>
          )}

          <button
            onClick={() => window.electronAPI?.sendHudCommand?.('stop')}
            title="Stop Recording"
            className="h-8 px-3 rounded-[8px] bg-[#FF453A] hover:bg-[#FF5B52] active:scale-[0.98] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
          >
            <Square className="w-3 h-3 fill-white" strokeWidth={1.5} />
            <span>Stop</span>
          </button>
        </div>
      </div>
    </div>
  )
}
