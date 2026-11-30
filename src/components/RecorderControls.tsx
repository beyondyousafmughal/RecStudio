import { Flag, Pause, Play, Square, Loader2 } from 'lucide-react'
import type { RecordingState } from '../hooks/useRecorder'

interface RecorderControlsProps {
  state: RecordingState
  elapsed: number
  isPaused?: boolean
  markerCount?: number
  canStart: boolean
  onStart: () => void
  onStop: () => void
  onTogglePause?: () => void
  onDropMarker?: () => void
}

function formatTime(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function RecorderControls({
  state,
  elapsed,
  isPaused = false,
  markerCount = 0,
  canStart,
  onStart,
  onStop,
  onTogglePause,
  onDropMarker,
}: RecorderControlsProps) {
  const isRecording = state === 'recording'
  const isSaving = state === 'saving'

  return (
    <div className="flex flex-col gap-3">
      {/* Timer display */}
      {(isRecording || isSaving) && (
        <div className="flex items-center justify-center gap-3 py-1.5 animate-fade-in">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isSaving
                ? 'bg-[#0A84FF] animate-pulse'
                : isPaused
                ? 'bg-[#FF9F0A]'
                : 'bg-[#FF453A] animate-pulse-rec'
            }`}
          />
          <span className="text-2xl font-mono font-semibold text-white tabular-nums tracking-tight">
            {formatTime(elapsed)}
          </span>
          {isPaused && isRecording && (
            <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded-full bg-[#FF9F0A]/15 text-[#FF9F0A] border border-[#FF9F0A]/30">
              Paused
            </span>
          )}
          {isSaving && (
            <span className="text-xs text-[#0A84FF] font-medium">Saving…</span>
          )}
        </div>
      )}

      {/* Action Buttons */}
      {isRecording ? (
        <div className="flex items-center gap-2.5">
          {onTogglePause && (
            <button
              onClick={onTogglePause}
              className="h-12 px-4 rounded-[10px] apple-inset-group hover:bg-white/[0.08] active:scale-[0.98] text-[#F5F5F7] font-medium text-xs flex items-center justify-center gap-2 transition-all"
            >
              {isPaused ? (
                <>
                  <Play className="w-4 h-4 text-[#30D158] fill-[#30D158]" strokeWidth={1.5} />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4 text-[#FF9F0A]" strokeWidth={1.5} />
                  Pause
                </>
              )}
            </button>
          )}

          {onDropMarker && (
            <button
              onClick={onDropMarker}
              className="h-12 px-4 rounded-[10px] apple-inset-group hover:border-[#0A84FF]/45 active:scale-[0.98] text-[#F5F5F7] font-medium text-xs flex items-center justify-center gap-2 transition-all"
              title="Drop Highlight Marker (M / Ctrl+Shift+M)"
            >
              <Flag className="w-4 h-4 text-[#0A84FF]" strokeWidth={1.5} />
              <span>Marker</span>
              {markerCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded-full bg-[#0A84FF]/20 text-[#0A84FF]">
                  {markerCount}
                </span>
              )}
            </button>
          )}

          <button
            onClick={onStop}
            className="flex-1 h-12 flex items-center justify-center gap-2.5 rounded-[10px]
                       bg-[#FF453A] hover:bg-[#FF5B52] active:scale-[0.98]
                       text-white font-semibold text-sm border border-white/15
                       transition-all duration-150 recording-glow"
          >
            <Square className="w-3.5 h-3.5 fill-white" strokeWidth={1.5} />
            Stop Recording
          </button>
        </div>
      ) : (
        <button
          onClick={onStart}
          disabled={!canStart || isSaving}
          className="w-full h-12 flex items-center justify-center gap-2.5 rounded-[10px]
                     btn-primary text-sm"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
              Saving…
            </>
          ) : (
            <>
              <span className="w-2.5 h-2.5 rounded-full bg-[#FF453A]" />
              {canStart ? 'Start Recording' : 'Select a source first'}
            </>
          )}
        </button>
      )}

      {!canStart && state === 'idle' && (
        <p className="text-center text-xs text-[#EBEBF5]/40">
          Choose a screen or window above to begin
        </p>
      )}
    </div>
  )
}
