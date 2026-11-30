import { useEffect, useState, useCallback } from 'react'

interface RecordingsLibraryProps {
  refreshTrigger: unknown
  disabled: boolean
  onOpenEditor: (videoPath: string, eventsPath: string) => void
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00'
  const totalSec = Math.round(ms / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function formatDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function RecordingsLibrary({
  refreshTrigger,
  disabled,
  onOpenEditor,
}: RecordingsLibraryProps) {
  const [items, setItems] = useState<RecordingLibraryItem[]>([])
  const [loading, setLoading] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const loadLibrary = useCallback(async () => {
    if (!window.electronAPI?.listRecordings) return
    setLoading(true)
    try {
      const list = await window.electronAPI.listRecordings()
      setItems(Array.isArray(list) ? list : [])
    } catch (err) {
      console.warn('[Library] Failed to list recordings:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadLibrary()
  }, [loadLibrary, refreshTrigger])

  const handleDelete = async (item: RecordingLibraryItem) => {
    if (confirmDeleteId !== item.id) {
      setConfirmDeleteId(item.id)
      return
    }
    try {
      await window.electronAPI.deleteRecording(item.videoPath, item.eventsPath, item.camPath)
      setConfirmDeleteId(null)
      await loadLibrary()
    } catch (err) {
      console.error('[Library] Delete failed:', err)
    }
  }

  return (
    <section className={`space-y-2.5 ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-[#EBEBF5]/40">
            Recent Recordings
          </label>
          {items.length > 0 && (
            <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#1C1C1E] text-[#EBEBF5]/60 border border-white/[0.07]">
              {items.length}
            </span>
          )}
        </div>
        <button
          onClick={loadLibrary}
          className="text-[11px] text-[#EBEBF5]/60 hover:text-white flex items-center gap-1 transition-colors"
          title="Refresh recordings list"
        >
          <svg className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Refresh
        </button>
      </div>

      {items.length === 0 ? (
        <div className="apple-inset-group p-5 text-center text-xs text-[#EBEBF5]/40">
          {loading ? 'Scanning recordings folder…' : 'No recordings yet. Launch the Floating Dock or press Ctrl+Shift+R.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {items.map((item) => {
            const confirming = confirmDeleteId === item.id
            return (
              <div
                key={item.id}
                className="apple-inset-group p-3.5 flex flex-col gap-2.5 hover:border-white/[0.14] transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[#F5F5F7] truncate" title={item.name}>
                      {item.name}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#EBEBF5]/45 mt-0.5">
                      {formatDate(item.createdAtMs)} · {formatDuration(item.durationMs)} · {formatBytes(item.sizeBytes)}
                    </p>
                  </div>
                  {item.hasWebcam && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#30D158]/15 text-[#30D158] border border-[#30D158]/30 shrink-0">
                      CAM
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    onClick={() => onOpenEditor(item.videoPath, item.eventsPath)}
                    className="flex-1 py-1.5 px-2.5 rounded-[8px] bg-[#0A84FF] hover:bg-[#1E8EFF] active:scale-[0.98] text-white text-[11px] font-semibold transition-all flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                    Open in Editor
                  </button>

                  <button
                    onClick={() => window.electronAPI.openFolder(item.folder)}
                    className="p-1.5 rounded-[8px] bg-[#2C2C2E] hover:bg-[#3A3A3C] active:scale-[0.98] text-[#EBEBF5]/75 hover:text-white border border-white/[0.06] transition-all"
                    title="Open Folder"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                    </svg>
                  </button>

                  <button
                    onClick={() => handleDelete(item)}
                    onBlur={() => {
                      if (confirming) setConfirmDeleteId(null)
                    }}
                    className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium border active:scale-[0.98] transition-all ${
                      confirming
                        ? 'bg-[#FF453A] border-[#FF453A] text-white'
                        : 'bg-[#2C2C2E] hover:bg-[#FF453A]/20 text-[#EBEBF5]/60 hover:text-[#FF453A] border-white/[0.06]'
                    }`}
                    title={confirming ? 'Click again to permanently delete' : 'Delete recording'}
                  >
                    {confirming ? 'Confirm?' : 'Delete'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
