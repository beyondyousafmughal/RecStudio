import { useEffect, useMemo, useState } from 'react'
import { AppWindow, Crop, Grid, Monitor, X } from 'lucide-react'

type PickerMode = 'window' | 'screen' | 'area' | 'grid'

export default function SourcePickerOverlay() {
  const [data, setData] = useState<VisualPickerData | null>(null)
  const [mode, setMode] = useState<PickerMode>('window')
  const [hoveredWin, setHoveredWin] = useState<VisualWindowMatch | null>(null)

  // Custom area drag state
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
  const [dragCur, setDragCur] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    window.electronAPI
      ?.getVisualPickerData?.()
      .then((res) => {
        setData(res)
        if (!res.windowItems || res.windowItems.length === 0) {
          setMode('grid')
        }
      })
      .catch(() => {
        setMode('grid')
      })
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        window.electronAPI?.completeVisualPicker?.(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const primaryScreenSource = useMemo(() => {
    if (!data?.allSources?.length) return null
    return (
      data.allSources.find((s) => s.id.startsWith('screen:')) ??
      data.allSources[0]
    )
  }, [data])

  const windowItems = data?.windowItems ?? []
  const allSources = data?.allSources ?? []
  const screenW = data?.primaryBounds?.width ?? window.innerWidth
  const screenH = data?.primaryBounds?.height ?? window.innerHeight

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode === 'area' && dragStart) {
      setDragCur({ x: e.clientX, y: e.clientY })
      return
    }
    if (mode !== 'window') return

    const px = e.clientX
    const py = e.clientY
    // Z-ordered hit-test: first visible window under cursor wins
    const match =
      windowItems.find(
        (w) =>
          px >= w.rect.x &&
          px <= w.rect.x + w.rect.width &&
          py >= w.rect.y &&
          py <= w.rect.y + w.rect.height
      ) ?? null
    setHoveredWin(match)
  }

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-picker-toolbar="true"]')) return

    if (mode === 'window' && hoveredWin) {
      window.electronAPI?.completeVisualPicker?.({
        source: hoveredWin.source,
        cropRect: null,
        displayLabel: hoveredWin.title,
      })
      return
    }

    if (mode === 'screen' && primaryScreenSource) {
      window.electronAPI?.completeVisualPicker?.({
        source: primaryScreenSource,
        cropRect: null,
        displayLabel: `Full Screen`,
      })
      return
    }

    if (mode === 'area') {
      setDragStart({ x: e.clientX, y: e.clientY })
      setDragCur({ x: e.clientX, y: e.clientY })
    }
  }

  const handleMouseUp = () => {
    if (mode !== 'area' || !dragStart || !dragCur) return
    const x1 = Math.min(dragStart.x, dragCur.x)
    const y1 = Math.min(dragStart.y, dragCur.y)
    const w = Math.abs(dragCur.x - dragStart.x)
    const h = Math.abs(dragCur.y - dragStart.y)
    setDragStart(null)
    setDragCur(null)

    if (w >= 48 && h >= 48 && primaryScreenSource) {
      window.electronAPI?.completeVisualPicker?.({
        source: primaryScreenSource,
        cropRect: {
          normX: Math.max(0, x1 / Math.max(1, screenW)),
          normY: Math.max(0, y1 / Math.max(1, screenH)),
          normW: Math.min(1, w / Math.max(1, screenW)),
          normH: Math.min(1, h / Math.max(1, screenH)),
          pixelW: Math.round(w),
          pixelH: Math.round(h),
        },
        displayLabel: `Area ${Math.round(w)}×${Math.round(h)}`,
      })
    }
  }

  const areaRect =
    dragStart && dragCur
      ? {
          x: Math.min(dragStart.x, dragCur.x),
          y: Math.min(dragStart.y, dragCur.y),
          w: Math.abs(dragCur.x - dragStart.x),
          h: Math.abs(dragCur.y - dragStart.y),
        }
      : null

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      className={`fixed inset-0 select-none overflow-hidden ${
        mode === 'area'
          ? 'cursor-crosshair bg-black/30'
          : mode === 'grid'
          ? 'bg-black/65 backdrop-blur-md'
          : 'bg-black/20 cursor-pointer'
      }`}
    >
      {/* Top Floating Mode Switcher Bar */}
      <div
        data-picker-toolbar="true"
        className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-2 py-1.5 rounded-full apple-dock-capsule flex items-center gap-1 text-xs"
      >
        {(
          [
            { id: 'window', label: 'Window', icon: <AppWindow className="w-3.5 h-3.5" strokeWidth={1.5} /> },
            { id: 'screen', label: 'Full Screen', icon: <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} /> },
            { id: 'area', label: 'Custom Area', icon: <Crop className="w-3.5 h-3.5" strokeWidth={1.5} /> },
            { id: 'grid', label: 'All Thumbnails', icon: <Grid className="w-3.5 h-3.5" strokeWidth={1.5} /> },
          ] as Array<{ id: PickerMode; label: string; icon: JSX.Element }>
        ).map((item) => {
          const active = mode === item.id
          return (
            <button
              key={item.id}
              onClick={() => {
                setMode(item.id)
                setHoveredWin(null)
              }}
              className={`px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium active:scale-[0.98] transition-all ${
                active
                  ? 'bg-[#0A84FF] text-white shadow-sm'
                  : 'text-[#EBEBF5]/75 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          )
        })}

        <div className="h-4 w-px bg-white/10 mx-1" />

        <button
          onClick={() => window.electronAPI?.completeVisualPicker?.(null)}
          className="px-2.5 py-1.5 rounded-full text-[#EBEBF5]/70 hover:text-white hover:bg-white/[0.08] flex items-center gap-1 transition-colors"
          title="Cancel (Esc)"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="text-[11px] font-mono">Esc</span>
        </button>
      </div>

      {/* Mode 1: Hover-to-Highlight Exact Window Rectangle */}
      {mode === 'window' && hoveredWin && (
        <div
          className="pointer-events-none fixed rounded-[10px] border-2 border-[#0A84FF] bg-[#0A84FF]/10 shadow-[0_0_28px_rgba(10,132,255,0.4)] transition-all duration-75"
          style={{
            left: hoveredWin.rect.x,
            top: hoveredWin.rect.y,
            width: hoveredWin.rect.width,
            height: hoveredWin.rect.height,
          }}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-br-[8px] rounded-tl-[8px] bg-[#0A84FF] text-white text-xs font-semibold shadow-lg max-w-[440px]">
            <span className="truncate">{hoveredWin.title}</span>
            <span className="font-mono tabular-nums text-[11px] text-white/85 shrink-0">
              · {hoveredWin.pixelWidth} × {hoveredWin.pixelHeight}
            </span>
          </div>
        </div>
      )}

      {/* Mode 2: Full Screen Highlight */}
      {mode === 'screen' && (
        <div className="pointer-events-none fixed inset-2 rounded-xl border-2 border-[#0A84FF] bg-[#0A84FF]/10 shadow-[0_0_32px_rgba(10,132,255,0.35)]">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-br-[8px] rounded-tl-lg bg-[#0A84FF] text-white text-xs font-semibold shadow-lg">
            <span>Full Screen</span>
            <span className="font-mono tabular-nums text-[11px] text-white/85">
              · {Math.round(screenW)} × {Math.round(screenH)}
            </span>
          </div>
        </div>
      )}

      {/* Mode 3: Custom Area Drag Marquee */}
      {mode === 'area' && (
        <>
          {!areaRect && (
            <div className="pointer-events-none fixed bottom-12 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full apple-dock-capsule text-xs text-[#F5F5F7]">
              Click and drag anywhere to select a custom recording region
            </div>
          )}
          {areaRect && areaRect.w > 4 && areaRect.h > 4 && (
            <div
              className="pointer-events-none fixed border-2 border-[#0A84FF] bg-[#0A84FF]/12 shadow-[0_0_24px_rgba(10,132,255,0.38)]"
              style={{
                left: areaRect.x,
                top: areaRect.y,
                width: areaRect.w,
                height: areaRect.h,
              }}
            >
              <div className="inline-block px-2.5 py-0.5 rounded-br bg-[#0A84FF] text-white font-mono tabular-nums text-[11px] font-semibold">
                {Math.round(areaRect.w)} × {Math.round(areaRect.h)}
              </div>
            </div>
          )}
        </>
      )}

      {/* Mode 4 / Fallback: Live Thumbnail Visual Grid */}
      {mode === 'grid' && (
        <div
          data-picker-toolbar="true"
          className="fixed inset-x-0 top-20 bottom-6 px-10 overflow-y-auto flex justify-center"
        >
          <div className="w-full max-w-5xl grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 content-start pb-8">
            {allSources.map((src) => (
              <button
                key={src.id}
                onClick={() =>
                  window.electronAPI?.completeVisualPicker?.({
                    source: src,
                    cropRect: null,
                    displayLabel: src.name,
                  })
                }
                className="group rounded-[12px] glass overflow-hidden text-left transition-all hover:border-[#0A84FF] hover:scale-[1.015] active:scale-[0.98]"
              >
                <div className="aspect-video bg-[#0D0D0F] overflow-hidden relative">
                  <img
                    src={src.thumbnail}
                    alt={src.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 text-[10px] font-mono text-[#F5F5F7]">
                    {src.id.startsWith('screen:') ? 'Screen' : 'Window'}
                  </span>
                </div>
                <div className="p-2.5 flex items-center gap-2">
                  {src.appIcon && (
                    <img src={src.appIcon} alt="" className="w-4 h-4 rounded shrink-0" />
                  )}
                  <span className="text-xs font-medium text-[#F5F5F7] truncate">{src.name}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
