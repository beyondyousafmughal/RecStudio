import { Minus, Square, X, Search, Settings } from 'lucide-react'

interface TitleBarProps {
  title?: string
  isRecording?: boolean
  onOpenCommandPalette: () => void
  onOpenSettings?: () => void
}

export default function TitleBar({
  title = 'Library',
  isRecording = false,
  onOpenCommandPalette,
  onOpenSettings,
}: TitleBarProps) {
  const api = window.electronAPI

  return (
    <div className="h-[42px] flex items-center justify-between px-4 shrink-0 drag-region bg-[#09090B] border-b border-white/[0.05]">
      {/* Left — Clean Bold Title */}
      <div className="flex items-center gap-2.5 no-drag">
        <span className="text-[14px] font-bold text-[#F5F5F7] tracking-[-0.02em]">
          {title}
        </span>
        {isRecording && (
          <span className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums font-semibold text-[#FF453A] bg-[#FF453A]/12 border border-[#FF453A]/30 px-2 py-0.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF453A] animate-pulse-rec" />
            REC
          </span>
        )}
      </div>

      {/* Right — Command Palette, Settings/Shortcuts & Crisp Window Controls */}
      <div className="flex items-center gap-1.5 no-drag">
        <button
          onClick={onOpenCommandPalette}
          className="h-7 px-2.5 rounded-lg bg-[#141416] hover:bg-[#1C1C1F] border border-white/[0.07] flex items-center gap-2 text-[11px] text-[#EBEBF5]/55 hover:text-white transition-colors"
          title="Command Palette (Ctrl+K)"
        >
          <Search className="w-3 h-3" strokeWidth={1.6} />
          <span className="hidden sm:inline">Search</span>
          <kbd className="font-mono text-[10px] px-1 rounded bg-white/[0.06] text-[#EBEBF5]/50">
            Ctrl+K
          </kbd>
        </button>

        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white transition-colors"
            title="Settings & Shortcuts"
          >
            <Settings className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        )}

        <div className="h-3.5 w-px bg-white/[0.08] mx-0.5" />

        <button
          onClick={() => api?.minimize?.()}
          className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white transition-colors"
          title="Minimize"
        >
          <Minus className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>
        <button
          onClick={() => api?.maximize?.()}
          className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white transition-colors"
          title="Maximize"
        >
          <Square className="w-3 h-3" strokeWidth={1.6} />
        </button>
        <button
          onClick={() => api?.close?.()}
          className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#FF453A]/85 text-[#EBEBF5]/55 hover:text-white transition-colors"
          title="Close"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>
      </div>
    </div>
  )
}
