import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Search, Command } from 'lucide-react'
import { APP_NAME } from '../constants/brand'

export interface CommandAction {
  id: string
  label: string
  category: string
  shortcut?: string
  icon?: React.ReactNode
  disabled?: boolean
  onRun: () => void
}

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  actions: CommandAction[]
}

export default function CommandPalette({ open, onClose, actions }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const visible = actions.filter((a) => !a.disabled)
    if (!q) return visible
    return visible.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    )
  }, [actions, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIndex(0)
      setTimeout(() => inputRef.current?.focus(), 20)
    }
  }, [open])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
        )
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault()
        const target = filtered[activeIndex]
        onClose()
        target.onRun()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, filtered, activeIndex, onClose])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-20 px-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[14px] glass-elevated overflow-hidden"
          >
            {/* Spotlight Search bar */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
              <Search className="w-4 h-4 text-[#EBEBF5]/55 shrink-0" strokeWidth={1.5} />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${APP_NAME} commands…`}
                className="flex-1 bg-transparent text-sm text-[#F5F5F7] placeholder-[#EBEBF5]/35 focus:outline-none"
              />
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#EBEBF5]/50 border border-white/[0.08]">
                ESC
              </kbd>
            </div>

            {/* Action list */}
            <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
              {filtered.length === 0 ? (
                <p className="text-xs text-[#EBEBF5]/40 text-center py-8">
                  No matching commands found.
                </p>
              ) : (
                filtered.map((action, idx) => {
                  const selected = idx === activeIndex
                  return (
                    <button
                      key={action.id}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onClose()
                        action.onRun()
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[9px] text-left transition-colors ${
                        selected
                          ? 'bg-[#0A84FF]/20 text-white border border-[#0A84FF]/40'
                          : 'text-[#EBEBF5]/85 hover:bg-white/[0.05] border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={selected ? 'text-[#0A84FF]' : 'text-[#EBEBF5]/55'}>
                          {action.icon ?? <Command className="w-4 h-4" strokeWidth={1.5} />}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium truncate">{action.label}</p>
                          <p className="text-[10px] text-[#EBEBF5]/40">{action.category}</p>
                        </div>
                      </div>
                      {action.shortcut && (
                        <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#EBEBF5]/60 border border-white/[0.08] shrink-0">
                          {action.shortcut}
                        </kbd>
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
