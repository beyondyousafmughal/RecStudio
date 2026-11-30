import React, { useEffect, useState } from 'react'
import { AspectRatioMode, ensureEvenDimension } from '../utils/autoZoom'

interface AspectRatioPopoverProps {
  activeMode: AspectRatioMode
  width: number
  height: number
  sourceDims: { w: number; h: number }
  onSelectPreset: (mode: AspectRatioMode) => void
  onCommitCustomDimensions: (w: number, h: number) => void
}

function TwitterBirdIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="#1DA1F2" aria-hidden="true">
      <path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z" />
    </svg>
  )
}

function YouTubePlayIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#FF0000"
        d="M23.498 6.186a3.016 3.016 0 00-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 00.502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 002.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 002.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
      />
      <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  )
}

function InstagramCameraIcon({
  idSuffix,
  className = 'w-4 h-4',
}: {
  idSuffix: string
  className?: string
}) {
  const gradId = `ig-grad-${idSuffix}`
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FD5949" />
          <stop offset="50%" stopColor="#D6249F" />
          <stop offset="100%" stopColor="#285AEB" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill={`url(#${gradId})`} />
      <rect
        x="5.5"
        y="5.5"
        width="13"
        height="13"
        rx="3.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="12" r="3" fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
      <circle cx="15.8" cy="8.2" r="1" fill="#FFFFFF" />
    </svg>
  )
}

function getProportionalBoxStyle(ratioW: number, ratioH: number): { width: number; height: number } {
  const safeW = Math.max(1, ratioW)
  const safeH = Math.max(1, ratioH)
  const maxW = 66
  const maxH = 42
  const scale = Math.min(maxW / safeW, maxH / safeH)
  return {
    width: Math.max(18, Math.round(safeW * scale)),
    height: Math.max(18, Math.round(safeH * scale)),
  }
}

export default function AspectRatioPopover({
  activeMode,
  width,
  height,
  sourceDims,
  onSelectPreset,
  onCommitCustomDimensions,
}: AspectRatioPopoverProps) {
  const [draftW, setDraftW] = useState(String(width))
  const [draftH, setDraftH] = useState(String(height))

  useEffect(() => {
    setDraftW(String(width))
    setDraftH(String(height))
  }, [width, height])

  const commitDims = () => {
    const parsedW = parseInt(draftW, 10)
    const parsedH = parseInt(draftH, 10)
    const nextW = Number.isFinite(parsedW) && parsedW > 0 ? ensureEvenDimension(parsedW) : width
    const nextH = Number.isFinite(parsedH) && parsedH > 0 ? ensureEvenDimension(parsedH) : height
    setDraftW(String(nextW))
    setDraftH(String(nextH))
    if (nextW !== width || nextH !== height) {
      onCommitCustomDimensions(nextW, nextH)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commitDims()
      e.currentTarget.blur()
    }
  }

  const renderRatioCard = ({
    mode,
    label,
    subLabel,
    ratioW,
    ratioH,
    icon,
  }: {
    mode: AspectRatioMode
    label: string
    subLabel?: string
    ratioW: number
    ratioH: number
    icon?: React.ReactNode
  }) => {
    const active = activeMode === mode
    const boxSize = getProportionalBoxStyle(ratioW, ratioH)
    return (
      <button
        key={mode}
        type="button"
        onClick={() => onSelectPreset(mode)}
        className="group flex flex-col items-center gap-1.5 focus:outline-none"
      >
        <div className="h-[44px] w-full flex items-end justify-center">
          <div
            style={{ width: `${boxSize.width}px`, height: `${boxSize.height}px` }}
            className={`theme-ratio-box rounded-lg bg-[#27272A] group-hover:brightness-110 flex items-center justify-center transition-all ${
              active ? 'theme-ratio-box-active ring-1 ring-white/80' : ''
            }`}
          >
            {icon}
          </div>
        </div>
        <div className="text-center leading-tight">
          <div
            className={`text-[11px] transition-colors ${
              active ? 'font-semibold text-white' : 'font-medium text-[#EBEBF5]/85 group-hover:text-white'
            }`}
          >
            {label}
          </div>
          {subLabel && (
            <div className="text-[10px] font-mono text-[#EBEBF5]/45 mt-0.5">{subLabel}</div>
          )}
        </div>
      </button>
    )
  }

  return (
    <div className="theme-aspect-popover absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[320px] max-h-[540px] overflow-y-auto rounded-2xl bg-[#161618] border border-white/[0.08] shadow-2xl p-4 z-50">
      {/* Top Custom W & H Editable Dimension Bar */}
      <div className="flex items-center gap-3 pb-3 mb-3.5 border-b border-white/[0.08]">
        <label className="flex-1 flex items-center gap-2 bg-[#1F1F23] border border-white/[0.07] rounded-lg px-2.5 py-1.5 focus-within:border-[#2580FF]">
          <span className="text-[11px] font-medium text-[#EBEBF5]/45 select-none">W</span>
          <input
            type="text"
            inputMode="numeric"
            value={draftW}
            onChange={(e) => setDraftW(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={commitDims}
            onKeyDown={handleKeyDown}
            aria-label="Canvas Width"
            className="w-full bg-transparent text-[12px] font-mono tabular-nums text-white focus:outline-none text-right"
          />
        </label>

        <label className="flex-1 flex items-center gap-2 bg-[#1F1F23] border border-white/[0.07] rounded-lg px-2.5 py-1.5 focus-within:border-[#2580FF]">
          <span className="text-[11px] font-medium text-[#EBEBF5]/45 select-none">H</span>
          <input
            type="text"
            inputMode="numeric"
            value={draftH}
            onChange={(e) => setDraftH(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={commitDims}
            onKeyDown={handleKeyDown}
            aria-label="Canvas Height"
            className="w-full bg-transparent text-[12px] font-mono tabular-nums text-white focus:outline-none text-right"
          />
        </label>
      </div>

      {/* Section 1: Primary Row (Auto, 16:10, 10:16) */}
      <div className="grid grid-cols-3 gap-3 items-end">
        {renderRatioCard({
          mode: 'auto',
          label: 'Auto',
          ratioW: sourceDims.w || 16,
          ratioH: sourceDims.h || 9,
        })}
        {renderRatioCard({ mode: '16:10', label: '16:10', ratioW: 16, ratioH: 10 })}
        {renderRatioCard({ mode: '10:16', label: '10:16', ratioW: 10, ratioH: 16 })}
      </div>

      <div className="my-3.5 h-px bg-white/[0.08]" />

      {/* Section 2: Standard Ratios (3x3 Grid) */}
      <div className="grid grid-cols-3 gap-x-3 gap-y-3.5 items-end">
        {renderRatioCard({ mode: '16:9', label: '16:9', ratioW: 16, ratioH: 9 })}
        {renderRatioCard({ mode: '3:2', label: '3:2', ratioW: 3, ratioH: 2 })}
        {renderRatioCard({ mode: '4:3', label: '4:3', ratioW: 4, ratioH: 3 })}

        {renderRatioCard({ mode: '5:4', label: '5:4', ratioW: 5, ratioH: 4 })}
        {renderRatioCard({ mode: '1:1', label: '1:1', ratioW: 1, ratioH: 1 })}
        {renderRatioCard({ mode: '4:5', label: '4:5', ratioW: 4, ratioH: 5 })}

        {renderRatioCard({ mode: '3:4', label: '3:4', ratioW: 3, ratioH: 4 })}
        {renderRatioCard({ mode: '2:3', label: '2:3', ratioW: 2, ratioH: 3 })}
        {renderRatioCard({ mode: '9:16', label: '9:16', ratioW: 9, ratioH: 16 })}
      </div>

      <div className="my-3.5 h-px bg-white/[0.08]" />

      {/* Section 3A: Twitter */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <TwitterBirdIcon className="w-4 h-4 shrink-0" />
          <span className="text-[12.5px] font-semibold text-white">Twitter</span>
        </div>
        <div className="grid grid-cols-3 gap-3 items-end">
          {renderRatioCard({
            mode: 'twitter-tweet',
            label: 'Tweet',
            subLabel: '16:9',
            ratioW: 16,
            ratioH: 9,
            icon: <TwitterBirdIcon className="w-4 h-4" />,
          })}
          {renderRatioCard({
            mode: 'twitter-cover',
            label: 'Cover',
            subLabel: '3:1',
            ratioW: 3,
            ratioH: 1,
            icon: <TwitterBirdIcon className="w-3.5 h-3.5" />,
          })}
        </div>
      </div>

      <div className="my-3.5 h-px bg-white/[0.08]" />

      {/* Section 3B: YouTube */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <YouTubePlayIcon className="w-4 h-4 shrink-0" />
          <span className="text-[12.5px] font-semibold text-white">YouTube</span>
        </div>
        <div className="grid grid-cols-3 gap-3 items-end">
          {renderRatioCard({
            mode: 'yt-banner',
            label: 'Banner',
            subLabel: '16:9',
            ratioW: 16,
            ratioH: 9,
            icon: <YouTubePlayIcon className="w-4 h-4" />,
          })}
          {renderRatioCard({
            mode: 'yt-thumb',
            label: 'Thumbnail',
            subLabel: '16:9',
            ratioW: 16,
            ratioH: 9,
            icon: <YouTubePlayIcon className="w-4 h-4" />,
          })}
          {renderRatioCard({
            mode: 'yt-video',
            label: 'Video',
            subLabel: '16:9',
            ratioW: 16,
            ratioH: 9,
            icon: <YouTubePlayIcon className="w-4 h-4" />,
          })}
        </div>
      </div>

      <div className="my-3.5 h-px bg-white/[0.08]" />

      {/* Section 3C: Instagram */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <InstagramCameraIcon idSuffix="hdr" className="w-4 h-4 shrink-0" />
          <span className="text-[12.5px] font-semibold text-white">Instagram</span>
        </div>
        <div className="grid grid-cols-3 gap-3 items-end">
          {renderRatioCard({
            mode: 'ig-post',
            label: 'Post',
            subLabel: '1:1',
            ratioW: 1,
            ratioH: 1,
            icon: <InstagramCameraIcon idSuffix="post" className="w-4 h-4" />,
          })}
          {renderRatioCard({
            mode: 'ig-portrait',
            label: 'Portrait',
            subLabel: '4:5',
            ratioW: 4,
            ratioH: 5,
            icon: <InstagramCameraIcon idSuffix="portrait" className="w-4 h-4" />,
          })}
          {renderRatioCard({
            mode: 'ig-story',
            label: 'Story',
            subLabel: '9:16',
            ratioW: 9,
            ratioH: 16,
            icon: <InstagramCameraIcon idSuffix="story" className="w-3.5 h-3.5" />,
          })}
        </div>
      </div>
    </div>
  )
}
