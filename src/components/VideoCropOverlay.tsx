import React, { useEffect, useRef, useState } from 'react'
import { Check, RotateCcw, X } from 'lucide-react'
import { SourceCropInsets, normalizeSourceCrop } from '../utils/autoZoom'

interface VideoCropOverlayProps {
  sourceVideo: HTMLVideoElement | null
  videoDims: { w: number; h: number }
  crop: SourceCropInsets
  currentTimeMs: number
  onChangeCrop: (next: SourceCropInsets) => void
  onReset: () => void
  onCancel: () => void
  onDone: () => void
}

type CropHandleMode = 'move' | 't' | 'b' | 'l' | 'r' | 'nw' | 'ne' | 'sw' | 'se'

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export default function VideoCropOverlay({
  sourceVideo,
  videoDims,
  crop,
  currentTimeMs,
  onChangeCrop,
  onReset,
  onCancel,
  onDone,
}: VideoCropOverlayProps) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 640, h: 360 })
  const [isDragging, setIsDragging] = useState(false)

  const dragRef = useRef<{
    mode: CropHandleMode
    startX: number
    startY: number
    orig: SourceCropInsets
    aspectRatio: number
  } | null>(null)

  const safeCrop = normalizeSourceCrop(crop)
  const keptW = Math.max(0.15, 1 - safeCrop.left - safeCrop.right)
  const keptH = Math.max(0.15, 1 - safeCrop.top - safeCrop.bottom)
  const srcW = Math.max(1, videoDims.w)
  const srcH = Math.max(1, videoDims.h)
  const outPxW = Math.max(2, Math.round(keptW * srcW))
  const outPxH = Math.max(2, Math.round(keptH * srcH))

  // Compute pixel-exact uncropped preview dimensions fitting inside viewport
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      const availW = Math.max(120, rect.width - 16)
      const availH = Math.max(90, rect.height - 12)
      const scale = Math.min(availW / srcW, availH / srcH)
      setStageSize({
        w: Math.max(120, Math.floor(srcW * scale)),
        h: Math.max(90, Math.floor(srcH * scale)),
      })
    }
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [srcW, srcH])

  // Render full 1.0x uncropped video frame synchronized with playhead & seeked events
  useEffect(() => {
    const canvas = previewCanvasRef.current
    if (!canvas || !sourceVideo) return
    const drawFrame = () => {
      if (sourceVideo.readyState < 2) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, srcW, srcH)
      ctx.drawImage(sourceVideo, 0, 0, srcW, srcH)
    }
    drawFrame()
    sourceVideo.addEventListener('seeked', drawFrame)
    return () => sourceVideo.removeEventListener('seeked', drawFrame)
  }, [sourceVideo, currentTimeMs, srcW, srcH])

  const startDrag = (e: React.PointerEvent, mode: CropHandleMode) => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setIsDragging(true)
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: safeCrop,
      aspectRatio: (keptW * srcW) / Math.max(1, keptH * srcH),
    }
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = (e.clientX - drag.startX) / Math.max(1, stageSize.w)
    const dy = (e.clientY - drag.startY) / Math.max(1, stageSize.h)
    const { orig, mode } = drag

    let { top, bottom, left, right } = orig

    if (mode === 'move') {
      const w = 1 - orig.left - orig.right
      const h = 1 - orig.top - orig.bottom
      const nextLeft = clamp(orig.left + dx, 0, Math.min(0.45, 1 - w))
      const nextRight = clamp(1 - w - nextLeft, 0, 0.45)
      const finalLeft = 1 - w - nextRight
      const nextTop = clamp(orig.top + dy, 0, Math.min(0.45, 1 - h))
      const nextBottom = clamp(1 - h - nextTop, 0, 0.45)
      const finalTop = 1 - h - nextBottom
      onChangeCrop(
        normalizeSourceCrop({
          top: finalTop,
          bottom: nextBottom,
          left: finalLeft,
          right: nextRight,
        })
      )
      return
    }

    if (mode === 't' || mode === 'nw' || mode === 'ne') {
      top = clamp(orig.top + dy, 0, Math.min(0.45, 1 - 0.15 - orig.bottom))
    }
    if (mode === 'b' || mode === 'sw' || mode === 'se') {
      bottom = clamp(orig.bottom - dy, 0, Math.min(0.45, 1 - 0.15 - orig.top))
    }
    if (mode === 'l' || mode === 'nw' || mode === 'sw') {
      left = clamp(orig.left + dx, 0, Math.min(0.45, 1 - 0.15 - orig.right))
    }
    if (mode === 'r' || mode === 'ne' || mode === 'se') {
      right = clamp(orig.right - dx, 0, Math.min(0.45, 1 - 0.15 - orig.left))
    }

    // Hold Shift while dragging any corner handle to lock aspect ratio
    if (e.shiftKey && (mode === 'nw' || mode === 'ne' || mode === 'sw' || mode === 'se')) {
      const targetRatio = drag.aspectRatio
      const newW = Math.max(0.15, 1 - left - right)
      const targetNormH = clamp((newW * srcW) / Math.max(1, targetRatio * srcH), 0.15, 1)
      if (mode === 'nw' || mode === 'ne') {
        const candidateTop = 1 - bottom - targetNormH
        if (candidateTop >= 0 && candidateTop <= 0.45) {
          top = candidateTop
        }
      } else {
        const candidateBottom = 1 - top - targetNormH
        if (candidateBottom >= 0 && candidateBottom <= 0.45) {
          bottom = candidateBottom
        }
      }
    }

    onChangeCrop(normalizeSourceCrop({ top, bottom, left, right }))
  }

  const endDrag = () => {
    dragRef.current = null
    setIsDragging(false)
  }

  const handlePxEdgeChange = (edge: keyof SourceCropInsets, pxVal: number) => {
    if (!Number.isFinite(pxVal)) return
    const denom = edge === 'top' || edge === 'bottom' ? srcH : srcW
    const frac = clamp(pxVal / denom, 0, 0.45)
    const next = { ...safeCrop, [edge]: frac }
    if (edge === 'top' && 1 - next.top - next.bottom < 0.15) {
      next.top = clamp(0.85 - next.bottom, 0, 0.45)
    } else if (edge === 'bottom' && 1 - next.top - next.bottom < 0.15) {
      next.bottom = clamp(0.85 - next.top, 0, 0.45)
    } else if (edge === 'left' && 1 - next.left - next.right < 0.15) {
      next.left = clamp(0.85 - next.right, 0, 0.45)
    } else if (edge === 'right' && 1 - next.left - next.right < 0.15) {
      next.right = clamp(0.85 - next.left, 0, 0.45)
    }
    onChangeCrop(normalizeSourceCrop(next))
  }

  const taskbarTrimmed = Math.abs(safeCrop.bottom - 0.045) < 0.008
  const topBarTrimmed = Math.abs(safeCrop.top - 0.08) < 0.008

  return (
    <div className="w-full h-full flex flex-col items-center justify-between gap-2.5 min-h-0 select-none">
      {/* Uncropped 1.0x Source Recording Frame with 4-Side Crop Mask & 8 Handles */}
      <div ref={stageRef} className="flex-1 min-h-0 w-full flex items-center justify-center">
        <div
          style={{ width: `${stageSize.w}px`, height: `${stageSize.h}px` }}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative rounded-xl overflow-hidden shadow-2xl border border-white/[0.12] bg-black"
        >
          <canvas
            ref={previewCanvasRef}
            width={srcW}
            height={srcH}
            className="w-full h-full block pointer-events-none"
          />

          {/* 4 Semi-Transparent Outer Dark Masks over Cropped-Out Margins */}
          <div
            className="absolute top-0 left-0 right-0 pointer-events-none"
            style={{
              height: `${safeCrop.top * 100}%`,
              backgroundColor: 'rgba(0, 0, 0, 0.62)',
            }}
          />
          <div
            className="absolute bottom-0 left-0 right-0 pointer-events-none"
            style={{
              height: `${safeCrop.bottom * 100}%`,
              backgroundColor: 'rgba(0, 0, 0, 0.62)',
            }}
          />
          <div
            className="absolute left-0 pointer-events-none"
            style={{
              top: `${safeCrop.top * 100}%`,
              bottom: `${safeCrop.bottom * 100}%`,
              width: `${safeCrop.left * 100}%`,
              backgroundColor: 'rgba(0, 0, 0, 0.62)',
            }}
          />
          <div
            className="absolute right-0 pointer-events-none"
            style={{
              top: `${safeCrop.top * 100}%`,
              bottom: `${safeCrop.bottom * 100}%`,
              width: `${safeCrop.right * 100}%`,
              backgroundColor: 'rgba(0, 0, 0, 0.62)',
            }}
          />

          {/* Bright Kept Crop Rectangle + Rule-of-Thirds + 8 Draggable Handles */}
          <div
            onPointerDown={(e) => startDrag(e, 'move')}
            style={{
              left: `${safeCrop.left * 100}%`,
              top: `${safeCrop.top * 100}%`,
              width: `${keptW * 100}%`,
              height: `${keptH * 100}%`,
              boxShadow: 'inset 0 0 0 2px #2580FF',
            }}
            className="absolute cursor-move"
          >
            {/* Rule-of-Thirds Grid (Crisp while dragging) */}
            <div
              className={`absolute inset-0 pointer-events-none transition-opacity duration-150 ${
                isDragging ? 'opacity-85' : 'opacity-20'
              }`}
            >
              <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/45" />
              <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/45" />
              <div className="absolute top-1/3 left-0 right-0 h-px bg-white/45" />
              <div className="absolute top-2/3 left-0 right-0 h-px bg-white/45" />
            </div>

            {/* 4 Edge Handles (Centered Pill Bars) */}
            <div
              onPointerDown={(e) => startDrag(e, 't')}
              title="Drag to crop Top edge"
              className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-14 h-5 flex items-center justify-center cursor-ns-resize z-10"
            >
              <div className="w-9 h-1.5 rounded-full bg-white border border-[#2580FF] shadow-md" />
            </div>
            <div
              onPointerDown={(e) => startDrag(e, 'b')}
              title="Drag to crop Bottom edge"
              className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-14 h-5 flex items-center justify-center cursor-ns-resize z-10"
            >
              <div className="w-9 h-1.5 rounded-full bg-white border border-[#2580FF] shadow-md" />
            </div>
            <div
              onPointerDown={(e) => startDrag(e, 'l')}
              title="Drag to crop Left edge"
              className="absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-14 flex items-center justify-center cursor-ew-resize z-10"
            >
              <div className="h-9 w-1.5 rounded-full bg-white border border-[#2580FF] shadow-md" />
            </div>
            <div
              onPointerDown={(e) => startDrag(e, 'r')}
              title="Drag to crop Right edge"
              className="absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-14 flex items-center justify-center cursor-ew-resize z-10"
            >
              <div className="h-9 w-1.5 rounded-full bg-white border border-[#2580FF] shadow-md" />
            </div>

            {/* 4 Corner Handles (Hold Shift to Lock Aspect Ratio) */}
            <div
              onPointerDown={(e) => startDrag(e, 'nw')}
              title="Drag corner to crop (hold Shift to lock aspect ratio)"
              className="absolute -top-3 -left-3 w-6 h-6 flex items-center justify-center cursor-nwse-resize z-20"
            >
              <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#2580FF] shadow-md" />
            </div>
            <div
              onPointerDown={(e) => startDrag(e, 'ne')}
              title="Drag corner to crop (hold Shift to lock aspect ratio)"
              className="absolute -top-3 -right-3 w-6 h-6 flex items-center justify-center cursor-nesw-resize z-20"
            >
              <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#2580FF] shadow-md" />
            </div>
            <div
              onPointerDown={(e) => startDrag(e, 'sw')}
              title="Drag corner to crop (hold Shift to lock aspect ratio)"
              className="absolute -bottom-3 -left-3 w-6 h-6 flex items-center justify-center cursor-nesw-resize z-20"
            >
              <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#2580FF] shadow-md" />
            </div>
            <div
              onPointerDown={(e) => startDrag(e, 'se')}
              title="Drag corner to crop (hold Shift to lock aspect ratio)"
              className="absolute -bottom-3 -right-3 w-6 h-6 flex items-center justify-center cursor-nwse-resize z-20"
            >
              <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#2580FF] shadow-md" />
            </div>
          </div>
        </div>
      </div>

      {/* Floating Crop Action Bar (Dark & Light Mode themed cleanly) */}
      <div className="shrink-0 w-fit max-w-full rounded-2xl bg-[#161618] border border-white/[0.09] shadow-2xl px-3 py-2 flex flex-wrap items-center justify-center gap-2.5">
        {/* Live Cropped Output Pixels */}
        <span className="px-2 py-1 rounded-lg bg-[#0D0D0F] border border-white/[0.07] text-[11px] font-mono tabular-nums text-[#F5F5F7]">
          {outPxW} × {outPxH}
        </span>

        <div className="w-px h-4 bg-white/[0.08]" />

        {/* 1-Click Quick Trim Pills */}
        <button
          type="button"
          onClick={() =>
            onChangeCrop(
              normalizeSourceCrop({
                ...safeCrop,
                bottom: taskbarTrimmed ? 0 : 0.045,
              })
            )
          }
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
            taskbarTrimmed
              ? 'bg-[#163159] border-[#3B82F6] text-white'
              : 'bg-[#1F1F24] hover:bg-[#27272E] border-white/[0.08] text-[#EBEBF5]/85'
          }`}
        >
          Hide Taskbar
        </button>

        <button
          type="button"
          onClick={() =>
            onChangeCrop(
              normalizeSourceCrop({
                ...safeCrop,
                top: topBarTrimmed ? 0 : 0.08,
              })
            )
          }
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
            topBarTrimmed
              ? 'bg-[#163159] border-[#3B82F6] text-white'
              : 'bg-[#1F1F24] hover:bg-[#27272E] border-white/[0.08] text-[#EBEBF5]/85'
          }`}
        >
          Hide Top Bar
        </button>

        <div className="w-px h-4 bg-white/[0.08]" />

        {/* Fine-Tune Pixel Inputs (Top, Bottom, Left, Right) */}
        <div className="flex items-center gap-1.5 text-[10.5px]">
          {(
            [
              { key: 'top', label: 'T', denom: srcH },
              { key: 'bottom', label: 'B', denom: srcH },
              { key: 'left', label: 'L', denom: srcW },
              { key: 'right', label: 'R', denom: srcW },
            ] as Array<{ key: keyof SourceCropInsets; label: string; denom: number }>
          ).map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-1 bg-[#1F1F24] border border-white/[0.07] rounded-lg px-1.5 py-0.5 focus-within:border-[#2580FF]"
              title={`${item.key.toUpperCase()} trim in source pixels`}
            >
              <span className="font-semibold text-[#EBEBF5]/45">{item.label}</span>
              <input
                type="number"
                min={0}
                max={Math.floor(item.denom * 0.45)}
                step={2}
                value={Math.round(safeCrop[item.key] * item.denom)}
                onChange={(e) =>
                  handlePxEdgeChange(item.key, parseInt(e.target.value || '0', 10) || 0)
                }
                className="w-11 bg-transparent text-[11px] font-mono tabular-nums text-white text-right focus:outline-none"
              />
            </label>
          ))}
        </div>

        <div className="w-px h-4 bg-white/[0.08]" />

        {/* Reset / Cancel / Done */}
        <button
          type="button"
          onClick={onReset}
          title="Reset crop to full frame"
          className="px-2.5 py-1 rounded-lg bg-[#1F1F24] hover:bg-[#27272E] border border-white/[0.08] text-[11px] font-medium text-[#EBEBF5]/80 flex items-center gap-1 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>

        <button
          type="button"
          onClick={onCancel}
          title="Cancel Crop (Esc)"
          className="px-2.5 py-1 rounded-lg bg-[#2C2C2E] hover:bg-[#3A3A3C] text-[11px] font-medium text-[#EBEBF5]/85 flex items-center gap-1 transition-colors"
        >
          <X className="w-3 h-3" />
          <span>Cancel</span>
        </button>

        <button
          type="button"
          onClick={onDone}
          title="Apply Crop (Enter)"
          className="keep-white-text px-3 py-1 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm transition-colors"
        >
          <Check className="w-3 h-3" />
          <span>Done</span>
        </button>
      </div>
    </div>
  )
}
