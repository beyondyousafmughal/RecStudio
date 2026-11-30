import { useEffect, useRef, useState } from 'react'
import { EyeOff, GripHorizontal, Pause, Play, RotateCcw, X } from 'lucide-react'

interface TeleprompterPrefs {
  script: string
  speed: number // px/sec
  fontSize: number // px
  opacity: number // 0.35..0.98
}

const STORAGE_KEY = 'recstudio_teleprompter_v1'
const LEGACY_STORAGE_KEY = 'recodely_teleprompter_v1'

const DEFAULT_PREFS: TeleprompterPrefs = {
  script:
    'Welcome to this demo!\n\nToday I want to show you how fast and effortless our new workflow is.\n\n1. Start by opening the dashboard.\n2. Trigger the action and highlight the key results.\n3. Wrap up with a clear call to action.',
  speed: 36,
  fontSize: 20,
  opacity: 0.9,
}

function loadPrefs(): TeleprompterPrefs {
  try {
    let raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY)
      if (raw) {
        try {
          localStorage.setItem(STORAGE_KEY, raw)
        } catch {
          // ignore
        }
      }
    }
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<TeleprompterPrefs>
    return {
      script: typeof parsed.script === 'string' ? parsed.script : DEFAULT_PREFS.script,
      speed:
        typeof parsed.speed === 'number' && Number.isFinite(parsed.speed)
          ? Math.max(10, Math.min(120, parsed.speed))
          : DEFAULT_PREFS.speed,
      fontSize:
        typeof parsed.fontSize === 'number' && Number.isFinite(parsed.fontSize)
          ? Math.max(14, Math.min(34, parsed.fontSize))
          : DEFAULT_PREFS.fontSize,
      opacity:
        typeof parsed.opacity === 'number' && Number.isFinite(parsed.opacity)
          ? Math.max(0.35, Math.min(0.98, parsed.opacity))
          : DEFAULT_PREFS.opacity,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export default function TeleprompterWindow() {
  const [prefs, setPrefs] = useState<TeleprompterPrefs>(() => loadPrefs())
  const [scrolling, setScrolling] = useState(false)
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollAccumRef = useRef(0)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      // ignore storage quota errors
    }
  }, [prefs])

  // Smooth auto-scroll via requestAnimationFrame
  useEffect(() => {
    if (!scrolling) return
    let rafId = 0
    let last = performance.now()
    scrollAccumRef.current = textAreaRef.current?.scrollTop ?? 0

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const el = textAreaRef.current
      if (el) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
        if (maxScroll > 0) {
          scrollAccumRef.current = Math.min(maxScroll, scrollAccumRef.current + prefs.speed * dt)
          el.scrollTop = scrollAccumRef.current
          if (scrollAccumRef.current >= maxScroll - 0.5) {
            setScrolling(false)
            return
          }
        }
      }
      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [scrolling, prefs.speed])

  const handleResetTop = () => {
    setScrolling(false)
    scrollAccumRef.current = 0
    if (textAreaRef.current) {
      textAreaRef.current.scrollTop = 0
    }
  }

  return (
    <div className="studio-light-root h-screen w-screen p-1.5 bg-transparent select-none">
      <div
        style={
          {
            '--teleprompter-alpha': String(prefs.opacity),
            '--teleprompter-alpha-light': String(Math.min(0.98, Math.max(0.84, prefs.opacity))),
          } as React.CSSProperties
        }
        className="theme-teleprompter-card h-full w-full backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#F5F5F7]"
      >
        {/* Top Draggable Bar */}
        <div className="h-10 px-3 border-b border-white/[0.08] flex items-center justify-between gap-2 drag-region shrink-0">
          <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#EBEBF5]/80">
            <GripHorizontal className="w-3.5 h-3.5 text-[#EBEBF5]/40" />
            <span>Teleprompter</span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#30D158]/15 border border-[#30D158]/30 text-[10px] text-[#30D158]">
              <EyeOff className="w-2.5 h-2.5" />
              Hidden in Capture
            </span>
          </div>

          <div className="flex items-center gap-1 no-drag">
            <button
              type="button"
              onClick={() => setScrolling((v) => !v)}
              title={scrolling ? 'Pause Auto-Scroll' : 'Start Auto-Scroll'}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1 border transition-colors ${
                scrolling
                  ? 'bg-[#2580FF] border-[#3B82F6] text-white'
                  : 'bg-white/[0.07] hover:bg-white/[0.12] border-white/[0.08] text-[#F5F5F7]'
              }`}
            >
              {scrolling ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{scrolling ? 'Pause' : 'Scroll'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetTop}
              title="Reset Scroll to Top"
              className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#EBEBF5]/75 hover:text-white flex items-center justify-center transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => window.electronAPI?.closeTeleprompter?.()}
              title="Close Teleprompter"
              className="w-7 h-7 rounded-lg hover:bg-[#FF453A]/85 text-[#EBEBF5]/60 hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Controls Strip */}
        <div className="px-3 py-2 border-b border-white/[0.06] flex items-center gap-4 text-[10.5px] text-[#EBEBF5]/70 shrink-0">
          <label className="flex items-center gap-2 flex-1 min-w-0">
            <span className="shrink-0">Speed</span>
            <input
              type="range"
              min={10}
              max={120}
              step={2}
              value={prefs.speed}
              onChange={(e) => setPrefs((p) => ({ ...p, speed: parseInt(e.target.value, 10) }))}
              className="apple-slider w-full bg-white/15"
            />
            <span className="font-mono tabular-nums w-7 text-right text-white/80">
              {prefs.speed}
            </span>
          </label>

          <label className="flex items-center gap-2 flex-1 min-w-0">
            <span className="shrink-0">Size</span>
            <input
              type="range"
              min={14}
              max={34}
              step={1}
              value={prefs.fontSize}
              onChange={(e) => setPrefs((p) => ({ ...p, fontSize: parseInt(e.target.value, 10) }))}
              className="apple-slider w-full bg-white/15"
            />
            <span className="font-mono tabular-nums w-7 text-right text-white/80">
              {prefs.fontSize}
            </span>
          </label>

          <label className="flex items-center gap-2 flex-1 min-w-0">
            <span className="shrink-0">Glass</span>
            <input
              type="range"
              min={35}
              max={98}
              step={1}
              value={Math.round(prefs.opacity * 100)}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, opacity: parseInt(e.target.value, 10) / 100 }))
              }
              className="apple-slider w-full bg-white/15"
            />
            <span className="font-mono tabular-nums w-8 text-right text-white/80">
              {Math.round(prefs.opacity * 100)}%
            </span>
          </label>
        </div>

        {/* Editable Script Area */}
        <textarea
          ref={textAreaRef}
          value={prefs.script}
          onChange={(e) => setPrefs((p) => ({ ...p, script: e.target.value }))}
          onWheel={() => {
            if (textAreaRef.current) {
              scrollAccumRef.current = textAreaRef.current.scrollTop
            }
          }}
          placeholder="Paste or type your talking points here…"
          style={{ fontSize: `${prefs.fontSize}px` }}
          className="flex-1 w-full bg-transparent px-4 py-3 text-white/95 leading-[1.55] resize-none focus:outline-none select-text placeholder:text-white/25"
        />
      </div>
    </div>
  )
}
