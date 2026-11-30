import { useEffect, useState, useCallback } from 'react'

interface SourcePickerProps {
  selected: DesktopSource | null
  onSelect: (source: DesktopSource) => void
  disabled: boolean
}

export default function SourcePicker({ selected, onSelect, disabled }: SourcePickerProps) {
  const [sources, setSources] = useState<DesktopSource[]>([])
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!window.electronAPI?.getSources) {
        throw new Error('electronAPI bridge is not available (preload failed to load)')
      }
      const srcs = await window.electronAPI.getSources()
      setSources(srcs)
      // Auto-select first screen if nothing selected
      if (!selected && srcs.length > 0) {
        const screen = srcs.find((s) => s.id.startsWith('screen:')) ?? srcs[0]
        onSelect(screen)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('getSources failed:', err)
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [selected, onSelect])

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSelect = (src: DesktopSource) => {
    onSelect(src)
    setExpanded(false)
  }

  return (
    <div className={`relative ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
      {/* Selected display / trigger */}
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full apple-inset-group p-3 flex items-center gap-3 hover:border-[#0A84FF]/45 transition-colors group"
      >
        {selected ? (
          <>
            <img
              src={selected.thumbnail}
              alt={selected.name}
              className="w-20 h-12 object-cover rounded-[7px] bg-[#0D0D0F] shrink-0 border border-white/[0.08]"
            />
            <div className="flex-1 text-left min-w-0">
              <p className="text-[13px] font-medium text-[#F5F5F7] truncate">{selected.name}</p>
              <p className="text-[11px] text-[#EBEBF5]/45 mt-0.5 capitalize">{selected.id.split(':')[0]}</p>
            </div>
          </>
        ) : (
          <div className="flex-1 text-left">
            <p className="text-[13px] text-[#EBEBF5]/55">
              {loading ? 'Loading sources…' : 'Pick a screen or window'}
            </p>
          </div>
        )}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={(e) => { e.stopPropagation(); refresh() }}
            className="p-1.5 rounded-[7px] hover:bg-white/[0.08] text-[#EBEBF5]/45 hover:text-white transition-colors no-drag"
            title="Refresh sources"
          >
            <svg className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
          <svg
            className={`w-4 h-4 text-[#EBEBF5]/45 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
            fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>

      {/* Dropdown */}
      {expanded && (
        <div className="absolute z-50 top-full mt-2 left-0 right-0 glass-elevated rounded-[12px] p-2 max-h-72 overflow-y-auto animate-fade-in">
          {error ? (
            <p className="text-xs text-[#FF453A] text-center py-4 px-2">Error: {error}</p>
          ) : sources.length === 0 ? (
            <p className="text-xs text-[#EBEBF5]/40 text-center py-4">No sources found</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {sources.map((src) => (
                <button
                  key={src.id}
                  onClick={() => handleSelect(src)}
                  className={`flex flex-col gap-1.5 p-2 rounded-[9px] text-left hover:bg-white/[0.06] transition-colors border ${
                    selected?.id === src.id
                      ? 'border-[#0A84FF]/60 bg-[#0A84FF]/12'
                      : 'border-transparent'
                  }`}
                >
                  <img
                    src={src.thumbnail}
                    alt={src.name}
                    className="w-full h-16 object-cover rounded-[6px] bg-[#0D0D0F] border border-white/[0.08]"
                  />
                  <p className="text-xs font-medium text-[#F5F5F7] truncate">{src.name}</p>
                  <span className="text-[10px] text-[#EBEBF5]/45 capitalize">
                    {src.id.split(':')[0]}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
