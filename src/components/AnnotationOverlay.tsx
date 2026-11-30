import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Circle,
  Eraser,
  Hash,
  Highlighter,
  PenTool,
  Sparkles,
  Square,
  Undo2,
} from 'lucide-react'
import type { LiveAnnotationTool } from '../utils/autoZoom'

interface ClientPoint {
  x: number
  y: number
}

interface CaptureMap {
  originX: number
  originY: number
  scaleX: number
  scaleY: number
}

interface LocalLiveShape {
  id: string
  tool: LiveAnnotationTool
  color: string
  strokeWidth: number
  mode: 'fade' | 'hold'
  createdAt: number
  points: ClientPoint[]
  startPt: ClientPoint
  endPt: ClientPoint
  stepNumber?: number
}

const PEN_COLORS = [
  { id: 'cyan', hex: '#22D3EE', label: 'Cyan' },
  { id: 'red', hex: '#FF453A', label: 'Red' },
  { id: 'yellow', hex: '#FFD60A', label: 'Yellow' },
  { id: 'green', hex: '#30D158', label: 'Green' },
  { id: 'purple', hex: '#A855F7', label: 'Purple' },
  { id: 'white', hex: '#FFFFFF', label: 'White' },
]

const STROKE_WIDTHS = [
  { label: 'Thin', value: 4 },
  { label: 'Medium', value: 7 },
  { label: 'Thick', value: 11 },
] as const

const TOOLS: Array<{
  id: LiveAnnotationTool
  label: string
  icon: typeof PenTool
}> = [
  { id: 'pen', label: 'Laser Pen', icon: PenTool },
  { id: 'highlighter', label: 'Highlighter', icon: Highlighter },
  { id: 'circle', label: 'Circle / Oval', icon: Circle },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'box', label: 'Rectangle / Box', icon: Square },
  { id: 'step', label: 'Step Stamp (1, 2, 3...)', icon: Hash },
]

const FADE_DURATION_MS = 3000
const FADE_START_MS = 2100

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y, x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x, y + h, rad)
  ctx.arcTo(x, y + h, x, y, rad)
  ctx.arcTo(x, y, x + w, y, rad)
  ctx.closePath()
}

export default function AnnotationOverlay() {
  const [active, setActive] = useState(false)
  const [activeTool, setActiveTool] = useState<LiveAnnotationTool>('pen')
  const [penColor, setPenColor] = useState(PEN_COLORS[0].hex)
  const [strokeWidthIdx, setStrokeWidthIdx] = useState(1) // Medium 7px default
  const [penMode, setPenMode] = useState<'fade' | 'hold'>('fade')
  const [nextStepNum, setNextStepNum] = useState(1)

  const strokeWidth = STROKE_WIDTHS[strokeWidthIdx].value

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const itemsRef = useRef<LocalLiveShape[]>([])
  const activeItemRef = useRef<LocalLiveShape | null>(null)
  const wakeRenderRef = useRef<(() => void) | null>(null)
  const nextStepRef = useRef(1)
  const captureMapRef = useRef<CaptureMap>({
    originX: 0,
    originY: 0,
    scaleX: 1 / Math.max(1, window.innerWidth),
    scaleY: 1 / Math.max(1, window.innerHeight),
  })

  const toNormalized = useCallback((clientX: number, clientY: number) => {
    const m = captureMapRef.current
    const normX = Math.max(0, Math.min(1, m.originX + clientX * m.scaleX))
    const normY = Math.max(0, Math.min(1, m.originY + clientY * m.scaleY))
    return { normX, normY }
  }, [])

  const exitDrawing = useCallback((clearHeld = false) => {
    activeItemRef.current = null
    if (clearHeld) {
      itemsRef.current = itemsRef.current.filter((s) => s.mode !== 'hold')
      window.electronAPI?.clearHeldLiveAnnotations?.().catch(() => {})
    }
    wakeRenderRef.current?.()
    window.electronAPI?.setAnnotationActive?.(false)
  }, [])

  const handleUndo = useCallback(() => {
    if (activeItemRef.current) {
      activeItemRef.current = null
      wakeRenderRef.current?.()
      return
    }
    const popped = itemsRef.current.pop()
    if (popped) {
      if (popped.tool === 'step' && popped.stepNumber === nextStepRef.current - 1) {
        nextStepRef.current = Math.max(1, nextStepRef.current - 1)
        setNextStepNum(nextStepRef.current)
      }
      wakeRenderRef.current?.()
      window.electronAPI?.undoLiveAnnotation?.(popped.id).catch(() => {})
    }
  }, [])

  const handleClearAll = useCallback(() => {
    itemsRef.current = []
    activeItemRef.current = null
    nextStepRef.current = 1
    setNextStepNum(1)
    wakeRenderRef.current?.()
    window.electronAPI?.clearHeldLiveAnnotations?.().catch(() => {})
  }, [])

  // Sync mode and DPI/capture rect transform from main process
  useEffect(() => {
    window.electronAPI
      ?.getAnnotationState?.()
      .then((res) => setActive(Boolean(res?.active)))
      .catch(() => {})

    window.electronAPI
      ?.getAnnotationCaptureMap?.()
      .then((m) => {
        if (m && typeof m.scaleX === 'number') captureMapRef.current = m
      })
      .catch(() => {})

    const unsubMode = window.electronAPI?.onAnnotationMode?.((payload) => {
      setActive(Boolean(payload.active))
      if (!payload.active) {
        activeItemRef.current = null
      }
    })
    const unsubMap = window.electronAPI?.onAnnotationTransform?.((m) => {
      if (m && typeof m.scaleX === 'number') captureMapRef.current = m
    })

    return () => {
      unsubMode?.()
      unsubMap?.()
    }
  }, [])

  // Keyboard shortcuts while annotating: Esc (exit & clear held), Ctrl+Z (undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!active) return
      if (e.key === 'Escape') {
        e.preventDefault()
        exitDrawing(true)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        handleUndo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, exitDrawing, handleUndo])

  // Continuous live canvas renderer (protected from screen capture via setContentProtection(true))
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr))
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    let rafId = 0
    let rafRunning = false

    const drawShape = (item: LocalLiveShape, alpha: number) => {
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'

      if (item.tool === 'pen' || item.tool === 'highlighter') {
        const pts = item.points
        if (pts.length === 0) {
          ctx.restore()
          return
        }
        const buildPath = () => {
          ctx.beginPath()
          if (pts.length === 1) {
            ctx.arc(pts[0].x, pts[0].y, item.strokeWidth * 0.45, 0, Math.PI * 2)
            return
          }
          ctx.moveTo(pts[0].x, pts[0].y)
          for (let i = 1; i < pts.length - 1; i++) {
            const mx = (pts[i].x + pts[i + 1].x) * 0.5
            const my = (pts[i].y + pts[i + 1].y) * 0.5
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my)
          }
          const last = pts[pts.length - 1]
          ctx.lineTo(last.x, last.y)
        }

        if (item.tool === 'highlighter') {
          ctx.globalAlpha = alpha * 0.42
          buildPath()
          ctx.strokeStyle = item.color
          ctx.lineWidth = item.strokeWidth * 3.2
          ctx.stroke()
        } else {
          buildPath()
          ctx.shadowColor = item.color
          ctx.shadowBlur = 16
          ctx.strokeStyle = item.color
          ctx.lineWidth = item.strokeWidth
          ctx.stroke()

          buildPath()
          ctx.shadowBlur = 5
          ctx.strokeStyle = '#FFFFFF'
          ctx.lineWidth = Math.max(1.8, item.strokeWidth * 0.34)
          ctx.stroke()
        }
      } else if (item.tool === 'circle') {
        const cx = (item.startPt.x + item.endPt.x) * 0.5
        const cy = (item.startPt.y + item.endPt.y) * 0.5
        const rx = Math.max(14, Math.abs(item.endPt.x - item.startPt.x) * 0.5)
        const ry = Math.max(14, Math.abs(item.endPt.y - item.startPt.y) * 0.5)

        ctx.shadowColor = item.color
        ctx.shadowBlur = 16
        ctx.strokeStyle = item.color
        ctx.lineWidth = item.strokeWidth
        ctx.beginPath()
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
        ctx.stroke()
      } else if (item.tool === 'box') {
        const left = Math.min(item.startPt.x, item.endPt.x)
        const top = Math.min(item.startPt.y, item.endPt.y)
        const w = Math.max(24, Math.abs(item.endPt.x - item.startPt.x))
        const h = Math.max(24, Math.abs(item.endPt.y - item.startPt.y))

        ctx.shadowColor = item.color
        ctx.shadowBlur = 14
        ctx.fillStyle = `${item.color}18`
        drawRoundedRectPath(ctx, left, top, w, h, 10)
        ctx.fill()

        ctx.strokeStyle = item.color
        ctx.lineWidth = item.strokeWidth
        ctx.stroke()
      } else if (item.tool === 'arrow') {
        const tx = item.startPt.x
        const ty = item.startPt.y
        const hx = item.endPt.x
        const hy = item.endPt.y
        const dx = hx - tx
        const dy = hy - ty
        const len = Math.hypot(dx, dy)
        if (len >= 8) {
          const angle = Math.atan2(dy, dx)
          const headLen = Math.min(28, Math.max(14, len * 0.28))

          ctx.shadowColor = item.color
          ctx.shadowBlur = 16
          ctx.strokeStyle = item.color
          ctx.fillStyle = item.color
          ctx.lineWidth = item.strokeWidth

          ctx.beginPath()
          ctx.moveTo(tx, ty)
          ctx.lineTo(
            hx - Math.cos(angle) * headLen * 0.65,
            hy - Math.sin(angle) * headLen * 0.65
          )
          ctx.stroke()

          ctx.beginPath()
          ctx.moveTo(hx, hy)
          ctx.lineTo(
            hx - headLen * Math.cos(angle - Math.PI / 6),
            hy - headLen * Math.sin(angle - Math.PI / 6)
          )
          ctx.lineTo(
            hx - headLen * Math.cos(angle + Math.PI / 6),
            hy - headLen * Math.sin(angle + Math.PI / 6)
          )
          ctx.closePath()
          ctx.fill()
        }
      } else if (item.tool === 'step') {
        const x = item.endPt.x
        const y = item.endPt.y
        const r = Math.max(15, item.strokeWidth * 2.3)

        ctx.shadowColor = item.color
        ctx.shadowBlur = 16
        ctx.fillStyle = item.color
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()

        ctx.shadowBlur = 0
        ctx.strokeStyle = '#0D0D0F'
        ctx.lineWidth = 2.5
        ctx.stroke()

        ctx.fillStyle =
          item.color.toUpperCase() === '#FFFFFF' || item.color.toUpperCase() === '#FFD60A'
            ? '#0D0D0F'
            : '#FFFFFF'
        ctx.font = `700 ${Math.round(r * 1.05)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(String(item.stepNumber ?? 1), x, y + 0.5)
      }

      ctx.restore()
    }

    const render = (now: number) => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)

      const remaining: LocalLiveShape[] = []
      for (const s of itemsRef.current) {
        if (s.mode === 'hold') {
          remaining.push(s)
          drawShape(s, 1)
        } else {
          const age = now - s.createdAt
          if (age < FADE_DURATION_MS) {
            const alpha =
              age <= FADE_START_MS
                ? 1
                : Math.max(0, 1 - (age - FADE_START_MS) / (FADE_DURATION_MS - FADE_START_MS))
            remaining.push(s)
            drawShape(s, alpha)
          }
        }
      }
      itemsRef.current = remaining

      if (activeItemRef.current) {
        drawShape(activeItemRef.current, 1)
      }

      if (remaining.length > 0 || activeItemRef.current) {
        rafId = requestAnimationFrame(render)
      } else {
        rafRunning = false
        rafId = 0
      }
    }

    const wakeLoop = () => {
      if (!rafRunning) {
        rafRunning = true
        rafId = requestAnimationFrame(render)
      }
    }
    wakeRenderRef.current = wakeLoop
    if (itemsRef.current.length > 0 || activeItemRef.current) {
      wakeLoop()
    }
    return () => {
      wakeRenderRef.current = null
      if (rafId) cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
    }
  }, [])

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active) return
    e.currentTarget.setPointerCapture(e.pointerId)

    const id = `live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const pt = { x: e.clientX, y: e.clientY }

    if (activeTool === 'step') {
      const stepNumber = nextStepRef.current
      nextStepRef.current += 1
      setNextStepNum(nextStepRef.current)

      const item: LocalLiveShape = {
        id,
        tool: 'step',
        color: penColor,
        strokeWidth,
        mode: penMode,
        createdAt: performance.now(),
        points: [],
        startPt: pt,
        endPt: pt,
        stepNumber,
      }
      itemsRef.current.push(item)
      wakeRenderRef.current?.()

      const norm = toNormalized(pt.x, pt.y)
      const rNorm = Math.max(0.025, strokeWidth * 2.3 * captureMapRef.current.scaleX)
      window.electronAPI
        ?.recordLiveAnnotation?.({
          id,
          tool: 'step',
          color: penColor,
          strokeWidth,
          mode: penMode,
          normX: norm.normX,
          normY: norm.normY,
          normW: rNorm * 2,
          normH: rNorm * 2 * (window.innerWidth / Math.max(1, window.innerHeight)),
          stepNumber,
        })
        .catch(() => {})
      return
    }

    activeItemRef.current = {
      id,
      tool: activeTool,
      color: penColor,
      strokeWidth,
      mode: penMode,
      createdAt: performance.now(),
      points: activeTool === 'pen' || activeTool === 'highlighter' ? [pt] : [],
      startPt: pt,
      endPt: pt,
    }
    wakeRenderRef.current?.()
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = activeItemRef.current
    if (!active || !cur) return

    cur.endPt = { x: e.clientX, y: e.clientY }
    if (cur.tool === 'pen' || cur.tool === 'highlighter') {
      const last = cur.points[cur.points.length - 1]
      if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 3) {
        cur.points.push({ x: e.clientX, y: e.clientY })
      }
    }
  }

  const finishShape = () => {
    const cur = activeItemRef.current
    if (!cur) return
    activeItemRef.current = null
    cur.createdAt = performance.now()

    // Ensure click-drag shapes still have sensible minimum size if barely dragged
    if (
      (cur.tool === 'circle' || cur.tool === 'box') &&
      Math.hypot(cur.endPt.x - cur.startPt.x, cur.endPt.y - cur.startPt.y) < 10
    ) {
      cur.startPt = { x: cur.endPt.x - 42, y: cur.endPt.y - 32 }
      cur.endPt = { x: cur.endPt.x + 42, y: cur.endPt.y + 32 }
    } else if (
      cur.tool === 'arrow' &&
      Math.hypot(cur.endPt.x - cur.startPt.x, cur.endPt.y - cur.startPt.y) < 12
    ) {
      cur.startPt = { x: cur.endPt.x - 70, y: cur.endPt.y - 45 }
    }

    itemsRef.current.push(cur)

    // Normalize & emit vector record to Electron main process for _events.json
    if (cur.tool === 'pen' || cur.tool === 'highlighter') {
      const normPts = cur.points.map((p) => toNormalized(p.x, p.y))
      let minX = 1
      let maxX = 0
      let minY = 1
      let maxY = 0
      for (const p of normPts) {
        minX = Math.min(minX, p.normX)
        maxX = Math.max(maxX, p.normX)
        minY = Math.min(minY, p.normY)
        maxY = Math.max(maxY, p.normY)
      }
      const normW = Math.max(0.02, maxX - minX)
      const normH = Math.max(0.02, maxY - minY)
      window.electronAPI
        ?.recordLiveAnnotation?.({
          id: cur.id,
          tool: cur.tool,
          color: cur.color,
          strokeWidth: cur.strokeWidth,
          mode: cur.mode,
          points: normPts,
          normX: (minX + maxX) * 0.5,
          normY: (minY + maxY) * 0.5,
          normW,
          normH,
        })
        .catch(() => {})
    } else if (cur.tool === 'arrow') {
      const tail = toNormalized(cur.startPt.x, cur.startPt.y)
      const tip = toNormalized(cur.endPt.x, cur.endPt.y)
      window.electronAPI
        ?.recordLiveAnnotation?.({
          id: cur.id,
          tool: 'arrow',
          color: cur.color,
          strokeWidth: cur.strokeWidth,
          mode: cur.mode,
          normX: tip.normX,
          normY: tip.normY,
          tailNormX: tail.normX,
          tailNormY: tail.normY,
          normW: Math.max(0.03, Math.abs(tip.normX - tail.normX)),
          normH: Math.max(0.03, Math.abs(tip.normY - tail.normY)),
        })
        .catch(() => {})
    } else if (cur.tool === 'circle' || cur.tool === 'box') {
      const a = toNormalized(cur.startPt.x, cur.startPt.y)
      const b = toNormalized(cur.endPt.x, cur.endPt.y)
      window.electronAPI
        ?.recordLiveAnnotation?.({
          id: cur.id,
          tool: cur.tool,
          color: cur.color,
          strokeWidth: cur.strokeWidth,
          mode: cur.mode,
          normX: (a.normX + b.normX) * 0.5,
          normY: (a.normY + b.normY) * 0.5,
          normW: Math.max(0.03, Math.abs(b.normX - a.normX)),
          normH: Math.max(0.03, Math.abs(b.normY - a.normY)),
        })
        .catch(() => {})
    }
  }

  return (
    <div
      className={`studio-light-root fixed inset-0 bg-transparent overflow-hidden ${
        active ? 'cursor-crosshair' : 'pointer-events-none'
      }`}
    >
      {/* Subtle Screen Frame Glow when Annotate Mode is Active (hidden from capture via setContentProtection) */}
      {active && (
        <div className="fixed inset-0 pointer-events-none border-2 border-[#22D3EE]/35 shadow-[inset_0_0_24px_rgba(34,211,238,0.12)]" />
      )}

      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishShape}
        onPointerCancel={finishShape}
        className="w-full h-full block"
      />

      {/* Hidden Presenter Annotation Toolkit Pill (excluded from video via setContentProtection(true)) */}
      {active && (
        <div
          data-annotate-ui="true"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 h-11 px-2.5 rounded-full bg-[#141416]/92 backdrop-blur-2xl border border-white/12 shadow-[0_16px_44px_rgba(0,0,0,0.65)] flex items-center gap-2 text-[#F5F5F7] select-none"
        >
          {/* 6 Drawing Tools */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-[#0D0D0F] border border-white/[0.08]">
            {TOOLS.map((t) => {
              const Icon = t.icon
              const selected = activeTool === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  title={
                    t.id === 'step' ? `${t.label} — Next: #${nextStepNum}` : t.label
                  }
                  onClick={() => setActiveTool(t.id)}
                  className={`h-7 px-2 rounded-full flex items-center gap-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? 'bg-[#2580FF] text-white shadow-sm'
                      : 'text-[#EBEBF5]/65 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.id === 'step' && (
                    <span className="text-[10px] font-bold tabular-nums">{nextStepNum}</span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="h-4 w-px bg-white/10" />

          {/* 6 Neon Color Swatches */}
          <div className="flex items-center gap-1.5">
            {PEN_COLORS.map((col) => {
              const selected = penColor === col.hex
              return (
                <button
                  key={col.id}
                  type="button"
                  title={col.label}
                  onClick={() => setPenColor(col.hex)}
                  className={`w-4.5 h-4.5 rounded-full border transition-transform ${
                    selected
                      ? 'border-[#2580FF] scale-115 ring-2 ring-[#2580FF]/45'
                      : 'border-white/25 hover:scale-105'
                  }`}
                  style={{
                    backgroundColor: col.hex,
                    boxShadow: selected ? `0 0 10px ${col.hex}` : undefined,
                  }}
                />
              )
            })}
          </div>

          <div className="h-4 w-px bg-white/10" />

          {/* Stroke Width Cycle */}
          <button
            type="button"
            onClick={() => setStrokeWidthIdx((idx) => (idx + 1) % STROKE_WIDTHS.length)}
            title={`Stroke Thickness: ${STROKE_WIDTHS[strokeWidthIdx].label} (${strokeWidth}px)`}
            className="h-7 px-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center gap-1.5 text-[10.5px] font-medium text-[#EBEBF5]/85 transition-colors"
          >
            <span
              className="inline-block rounded-full bg-current"
              style={{
                width: Math.min(12, strokeWidth + 1),
                height: Math.min(12, strokeWidth + 1),
              }}
            />
            <span>{STROKE_WIDTHS[strokeWidthIdx].label}</span>
          </button>

          {/* Fade (3s) vs Hold Toggle */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-[#0D0D0F] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setPenMode('fade')}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1 transition-colors ${
                penMode === 'fade'
                  ? 'bg-[#2580FF] text-white'
                  : 'text-[#EBEBF5]/60 hover:text-white'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              Fade 3s
            </button>
            <button
              type="button"
              onClick={() => setPenMode('hold')}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                penMode === 'hold'
                  ? 'bg-[#2580FF] text-white'
                  : 'text-[#EBEBF5]/60 hover:text-white'
              }`}
            >
              Hold
            </button>
          </div>

          {/* Undo (Ctrl+Z) & Clear All */}
          <button
            type="button"
            onClick={handleUndo}
            title="Undo Last (Ctrl+Z)"
            className="h-7 w-7 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[#EBEBF5]/80 hover:text-white flex items-center justify-center transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClearAll}
            title="Clear All"
            className="h-7 px-2 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[11px] text-[#EBEBF5]/80 hover:text-white flex items-center gap-1 transition-colors"
          >
            <Eraser className="w-3 h-3" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={() => exitDrawing(penMode === 'hold')}
            title="Done Annotating (Esc or Ctrl+D)"
            className="h-7 px-2.5 rounded-full bg-[#2580FF] hover:bg-[#3A8EFF] text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
          >
            <Check className="w-3 h-3" />
            <span>Done</span>
          </button>
        </div>
      )}
    </div>
  )
}
