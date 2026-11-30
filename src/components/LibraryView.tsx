import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Download,
  Film,
  Folder,
  FolderPlus,
  Home,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  LibraryFolder,
  ProjectMeta,
  createFolder,
  deleteFolder,
  enqueueThumbnailExtraction,
  loadFolders,
  loadProjectMetaMap,
  removeProjectMetaIds,
  updateProjectMeta,
} from '../utils/libraryStore'

type SidebarSection = 'home' | 'exports' | 'folder'
type DateFilter = 'all' | '7d' | '30d'
type SortKey = 'lastEdited' | 'created' | 'name' | 'duration'

interface LibraryViewProps {
  onOpenEditor: (videoPath: string, eventsPath: string) => void
  onRecordNew: () => void
  onOpenSettings: () => void
}

function formatCompactDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00'
  const totalSec = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function formatShortDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface ExportGridCardProps {
  ex: ExportedVideoItem
  thumb: string | undefined
  onPreview: (ex: ExportedVideoItem) => void
  onOpenFolder: (folder: string) => void
  onDelete: (ex: ExportedVideoItem) => void
}

const ExportGridCard = memo(function ExportGridCard({
  ex,
  thumb,
  onPreview,
  onOpenFolder,
  onDelete,
}: ExportGridCardProps) {
  return (
    <div className="flex flex-col gap-2">
      <div
        onClick={() => onPreview(ex)}
        className="theme-media-dark aspect-video rounded-xl overflow-hidden bg-[#0A0A0C] border border-white/[0.08] hover:border-white/25 relative group cursor-pointer transition-colors"
      >
        {thumb ? (
          <img
            src={thumb}
            alt={ex.name}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#EBEBF5]/20">
            <Film className="w-8 h-8" strokeWidth={1.25} />
          </div>
        )}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 flex items-center justify-center transition-colors">
          <div className="keep-white-text w-10 h-10 rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition-all">
            <Play className="w-4 h-4 text-white fill-white translate-x-0.5" />
          </div>
        </div>
        <span className="thumb-badge keep-white-text absolute bottom-2 right-2 bg-black/75 backdrop-blur-md text-[11px] font-medium px-1.5 py-0.5 rounded-md tabular-nums text-white">
          {formatBytes(ex.sizeBytes)}
        </span>
      </div>

      <div className="flex items-start justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-[#F5F5F7] truncate" title={ex.name}>
            {ex.name}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[11px] text-[#EBEBF5]/45">
              {formatShortDate(ex.createdAtMs)}
            </span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#1C1C1F] text-[#EBEBF5]/55 border border-white/[0.06]">
              MP4 Export
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => onOpenFolder(ex.folder)}
            title="Open Folder"
            className="p-1.5 rounded-lg text-[#EBEBF5]/45 hover:text-white hover:bg-white/[0.06]"
          >
            <Folder className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onDelete(ex)}
            title="Delete Export"
            className="p-1.5 rounded-lg text-[#EBEBF5]/45 hover:text-[#FF453A] hover:bg-[#FF453A]/10"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
})

interface ProjectGridCardProps {
  item: RecordingLibraryItem
  title: string
  thumb: string | undefined
  selectMode: boolean
  isSelected: boolean
  menuOpen: boolean
  moveMenuOpen: boolean
  isRenaming: boolean
  renameDraft: string
  folderName: string | undefined
  folders: LibraryFolder[]
  onCardClick: (item: RecordingLibraryItem) => void
  onOpenEditor: (videoPath: string, eventsPath: string) => void
  onToggleMenu: (id: string) => void
  onCloseMenu: () => void
  onToggleMoveMenu: (id: string) => void
  onMoveToFolder: (id: string, folderId: string | null) => void
  onStartRename: (id: string, currentTitle: string) => void
  onRenameDraftChange: (val: string) => void
  onCommitRename: (id: string) => void
  onCancelRename: () => void
  onOpenFolder: (folder: string) => void
  onDeleteOne: (item: RecordingLibraryItem) => void
}

const ProjectGridCard = memo(function ProjectGridCard({
  item,
  title,
  thumb,
  selectMode,
  isSelected,
  menuOpen,
  moveMenuOpen,
  isRenaming,
  renameDraft,
  folderName,
  folders,
  onCardClick,
  onOpenEditor,
  onToggleMenu,
  onCloseMenu,
  onToggleMoveMenu,
  onMoveToFolder,
  onStartRename,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
  onOpenFolder,
  onDeleteOne,
}: ProjectGridCardProps) {
  return (
    <div className="flex flex-col gap-2 relative">
      {/* 16:9 Thumbnail Box */}
      <div
        onClick={() => onCardClick(item)}
        className={`theme-media-dark aspect-video rounded-xl overflow-hidden bg-[#0A0A0C] border relative group cursor-pointer transition-all ${
          isSelected
            ? 'border-[#1677FF] ring-2 ring-[#1677FF]/45'
            : 'border-white/[0.08] hover:border-white/25'
        }`}
      >
        {thumb ? (
          <img
            src={thumb}
            alt={title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#141418] to-[#0A0A0C] flex items-center justify-center text-[#EBEBF5]/20">
            <Film className="w-8 h-8" strokeWidth={1.25} />
          </div>
        )}

        {/* Multi-select checkbox */}
        {selectMode && (
          <div
            className={`absolute top-2.5 left-2.5 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
              isSelected
                ? 'keep-white-text bg-[#1677FF] border-[#1677FF] text-white'
                : 'bg-black/65 border-white/30 text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
          </div>
        )}

        {/* Duration Pill (ALWAYS dark glass + pure white text in Light & Dark modes) */}
        <span className="thumb-badge keep-white-text absolute bottom-2 right-2 bg-black/75 backdrop-blur-md text-[11px] font-medium px-1.5 py-0.5 rounded-md tabular-nums text-white">
          {formatCompactDuration(item.durationMs)}
        </span>
      </div>

      {/* Card Footer */}
      <div className="flex items-start justify-between gap-2 px-0.5">
        <div className="min-w-0 flex-1">
          {isRenaming ? (
            <input
              autoFocus
              type="text"
              value={renameDraft}
              maxLength={48}
              onChange={(e) => onRenameDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onCommitRename(item.id)
                if (e.key === 'Escape') onCancelRename()
              }}
              onBlur={() => onCommitRename(item.id)}
              className="w-full h-6 px-2 rounded-md bg-[#19191C] border border-[#1677FF] text-[13px] font-medium text-white focus:outline-none"
            />
          ) : (
            <p
              onClick={() => onOpenEditor(item.videoPath, item.eventsPath)}
              className="text-[13px] font-medium text-[#F5F5F7] truncate cursor-pointer hover:text-white"
              title={title}
            >
              {title}
            </p>
          )}

          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span className="text-[11px] text-[#EBEBF5]/45">
              {formatShortDate(item.createdAtMs)}
            </span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#1C1C1F] text-[#EBEBF5]/55 border border-white/[0.06]">
              Local only
            </span>
            {folderName && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#1C1C1F] text-[#EBEBF5]/65 border border-white/[0.06] truncate max-w-[90px]">
                {folderName}
              </span>
            )}
            {item.hasWebcam && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#30D158]/12 text-[#30D158] border border-[#30D158]/25">
                CAM
              </span>
            )}
          </div>
        </div>

        {/* ... Context Menu Trigger */}
        <div className="relative shrink-0" data-card-menu="true">
          <button
            onClick={(e) => {
              e.stopPropagation()
              onToggleMenu(item.id)
            }}
            className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-[#EBEBF5]/50 hover:text-white flex items-center justify-center transition-colors"
            title="Project actions"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-[#1C1C1F] border border-white/[0.1] shadow-2xl p-1 z-40">
              <button
                onClick={() => {
                  onCloseMenu()
                  onOpenEditor(item.videoPath, item.eventsPath)
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-[#F5F5F7] hover:bg-white/[0.07] text-left"
              >
                <Play className="w-3.5 h-3.5 text-[#1677FF]" />
                Open in Editor
              </button>

              <button
                onClick={() => onStartRename(item.id, title)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-[#F5F5F7] hover:bg-white/[0.07] text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-[#EBEBF5]/60" />
                Rename
              </button>

              <div className="relative">
                <button
                  onClick={() => onToggleMoveMenu(item.id)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] text-[#F5F5F7] hover:bg-white/[0.07] text-left"
                >
                  <span className="flex items-center gap-2">
                    <Folder className="w-3.5 h-3.5 text-[#EBEBF5]/60" />
                    Move to Folder
                  </span>
                  <ChevronDown className="w-3 h-3 text-[#EBEBF5]/45 -rotate-90" />
                </button>

                {moveMenuOpen && (
                  <div className="mt-1 ml-2 pl-2 border-l border-white/10 space-y-0.5 max-h-32 overflow-y-auto">
                    <button
                      onClick={() => onMoveToFolder(item.id, null)}
                      className="w-full text-left px-2 py-1 rounded-md text-[11px] text-[#EBEBF5]/70 hover:bg-white/[0.06] hover:text-white"
                    >
                      None (All)
                    </button>
                    {folders.map((f) => (
                      <button
                        key={f.id}
                        onClick={() => onMoveToFolder(item.id, f.id)}
                        className="w-full text-left px-2 py-1 rounded-md text-[11px] text-[#EBEBF5]/80 hover:bg-white/[0.06] hover:text-white truncate"
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={() => {
                  onCloseMenu()
                  onOpenFolder(item.folder)
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-[#F5F5F7] hover:bg-white/[0.07] text-left"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#EBEBF5]/60" />
                Open in Explorer
              </button>

              <div className="my-1 border-t border-white/[0.06]" />

              <button
                onClick={() => onDeleteOne(item)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-[#FF453A] hover:bg-[#FF453A]/15 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
})

export default function LibraryView({
  onOpenEditor,
  onRecordNew,
  onOpenSettings,
}: LibraryViewProps) {
  const [section, setSection] = useState<SidebarSection>('home')
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)

  const [projects, setProjects] = useState<RecordingLibraryItem[]>([])
  const [exportsList, setExportsList] = useState<ExportedVideoItem[]>([])
  const [loading, setLoading] = useState(true)

  const [folders, setFolders] = useState<LibraryFolder[]>(() => loadFolders())
  const [metaMap, setMetaMap] = useState<Record<string, ProjectMeta>>(() => loadProjectMetaMap())

  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const newFolderInputRef = useRef<HTMLInputElement | null>(null)

  // Search, Filter, Sort, Select, Cleanup
  const [searchQuery, setSearchQuery] = useState('')
  const [dateFilter, setDateFilter] = useState<DateFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('lastEdited')
  const [sortAsc, setSortAsc] = useState(false)
  const [sortMenuOpen, setSortMenuOpen] = useState(false)

  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false)

  const [cleanupModalOpen, setCleanupModalOpen] = useState(false)
  const [cleaningUp, setCleaningUp] = useState(false)

  // Card context menu, inline rename, cached thumbnail map, export preview
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [moveMenuCardId, setMoveMenuCardId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [thumbMap, setThumbMap] = useState<Record<string, string>>({})
  const [previewExport, setPreviewExport] = useState<ExportedVideoItem | null>(null)
  const previewVideoRef = useRef<HTMLVideoElement | null>(null)

  const closePreviewExport = useCallback(() => {
    const el = previewVideoRef.current
    if (el) {
      try {
        el.pause()
        el.removeAttribute('src')
        el.load()
      } catch {
        // ignore
      }
    }
    setPreviewExport(null)
  }, [])

  useEffect(() => {
    return () => {
      const el = previewVideoRef.current
      if (el) {
        try {
          el.pause()
          el.removeAttribute('src')
          el.load()
        } catch {
          // ignore
        }
      }
    }
  }, [])

  const refreshLibrary = useCallback(async () => {
    setLoading(true)
    try {
      const [recs, exps] = await Promise.all([
        window.electronAPI?.listRecordings?.() ?? Promise.resolve([]),
        window.electronAPI?.listExports?.() ?? Promise.resolve([]),
      ])
      setProjects(Array.isArray(recs) ? recs : [])
      setExportsList(Array.isArray(exps) ? exps : [])
    } catch (err) {
      console.warn('[Library] Refresh failed:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshLibrary()
  }, [refreshLibrary])

  // Refresh automatically whenever user navigates back to Library
  useEffect(() => {
    if (!window.electronAPI?.onStudioNavigate) return
    return window.electronAPI.onStudioNavigate((payload) => {
      if (payload.view === 'library') {
        refreshLibrary()
      }
    })
  }, [refreshLibrary])

  // Queue background thumbnail extraction for any project or export without a cached JPEG thumbnail
  useEffect(() => {
    for (const p of projects) {
      if (!p.thumbnailUrl && !thumbMap[p.id] && p.videoUrl) {
        enqueueThumbnailExtraction(p.id, p.videoUrl, p.durationMs, (id, url) => {
          setThumbMap((prev) => (prev[id] ? prev : { ...prev, [id]: url }))
        })
      }
    }
    for (const ex of exportsList) {
      if (!ex.thumbnailUrl && !thumbMap[ex.id] && ex.videoUrl) {
        enqueueThumbnailExtraction(ex.id, ex.videoUrl, 2000, (id, url) => {
          setThumbMap((prev) => (prev[id] ? prev : { ...prev, [id]: url }))
        })
      }
    }
  }, [projects, exportsList, thumbMap])

  // Close menus on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest('[data-card-menu="true"]')) {
        setOpenMenuId(null)
        setMoveMenuCardId(null)
      }
      if (!target?.closest('[data-sort-menu="true"]')) {
        setSortMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [])

  // Assign friendly sequential project numbers (Untitled Project 1..N oldest-to-newest)
  const friendlyTitles = useMemo(() => {
    const byAge = [...projects].sort((a, b) => a.createdAtMs - b.createdAtMs)
    const map: Record<string, string> = {}
    byAge.forEach((p, idx) => {
      const savedTitle = metaMap[p.id]?.title?.trim()
      if (savedTitle) {
        map[p.id] = savedTitle
      } else if (p.displayTitle?.trim()) {
        map[p.id] = p.displayTitle.trim()
      } else {
        map[p.id] = `Untitled Project ${idx + 1}`
      }
    })
    return map
  }, [projects, metaMap])

  const filteredProjects = useMemo(() => {
    const now = Date.now()
    const q = searchQuery.trim().toLowerCase()

    const list = projects.filter((p) => {
      if (section === 'folder' && activeFolderId) {
        if ((metaMap[p.id]?.folderId ?? null) !== activeFolderId) return false
      }
      if (dateFilter === '7d' && now - p.createdAtMs > 7 * 86400_000) return false
      if (dateFilter === '30d' && now - p.createdAtMs > 30 * 86400_000) return false

      if (q) {
        const title = (friendlyTitles[p.id] ?? p.name).toLowerCase()
        if (!title.includes(q) && !p.name.toLowerCase().includes(q)) return false
      }
      return true
    })

    list.sort((a, b) => {
      let cmp = 0
      if (sortKey === 'lastEdited') {
        const aEdit = Math.max(a.lastEditedMs || a.createdAtMs, metaMap[a.id]?.updatedAtMs ?? 0)
        const bEdit = Math.max(b.lastEditedMs || b.createdAtMs, metaMap[b.id]?.updatedAtMs ?? 0)
        cmp = bEdit - aEdit
      } else if (sortKey === 'created') {
        cmp = b.createdAtMs - a.createdAtMs
      } else if (sortKey === 'duration') {
        cmp = b.durationMs - a.durationMs
      } else {
        cmp = (friendlyTitles[a.id] ?? a.name).localeCompare(friendlyTitles[b.id] ?? b.name)
      }
      return sortAsc ? -cmp : cmp
    })

    return list
  }, [
    projects,
    section,
    activeFolderId,
    metaMap,
    dateFilter,
    searchQuery,
    friendlyTitles,
    sortKey,
    sortAsc,
  ])

  const filteredExports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = exportsList.filter((ex) => {
      if (!q) return true
      return ex.name.toLowerCase().includes(q)
    })
    return sortAsc ? [...list].reverse() : list
  }, [exportsList, searchQuery, sortAsc])

  // Tiny / short <5s test recordings for 1-click Clean up
  const tinyRecordings = useMemo(
    () =>
      projects.filter(
        (p) => (p.durationMs > 0 && p.durationMs < 5000) || p.sizeBytes < 120 * 1024
      ),
    [projects]
  )

  const handleImportVideo = async () => {
    try {
      const res = await window.electronAPI.importVideo()
      if (!res.ok) return
      await refreshLibrary()
      onOpenEditor(res.videoPath, res.eventsPath)
    } catch (err) {
      console.error('[Library] Import failed:', err)
    }
  }

  const handleCreateFolderSubmit = () => {
    if (newFolderName.trim()) {
      setFolders(createFolder(newFolderName))
    }
    setNewFolderName('')
    setCreatingFolder(false)
  }

  const handleCommitRename = useCallback(
    (id: string) => {
      const trimmed = renameDraft.trim()
      if (trimmed) {
        setMetaMap(updateProjectMeta(id, { title: trimmed }))
      }
      setRenamingId(null)
      setRenameDraft('')
    },
    [renameDraft]
  )

  const handleDeleteOne = useCallback(
    async (item: RecordingLibraryItem) => {
      setOpenMenuId(null)
      await window.electronAPI.deleteRecording(item.videoPath, item.eventsPath, item.camPath)
      setMetaMap(removeProjectMetaIds([item.id]))
      await refreshLibrary()
    },
    [refreshLibrary]
  )

  const handleOpenFolder = useCallback((folder: string) => {
    window.electronAPI.openFolder(folder)
  }, [])

  const handleProjectCardClick = useCallback(
    (item: RecordingLibraryItem) => {
      if (selectMode) {
        setSelectedIds((prev) => {
          const next = new Set(prev)
          if (next.has(item.id)) next.delete(item.id)
          else next.add(item.id)
          return next
        })
        return
      }
      onOpenEditor(item.videoPath, item.eventsPath)
    },
    [selectMode, onOpenEditor]
  )

  const handleToggleCardMenu = useCallback((id: string) => {
    setMoveMenuCardId(null)
    setOpenMenuId((prev) => (prev === id ? null : id))
  }, [])

  const handleCloseCardMenu = useCallback(() => {
    setOpenMenuId(null)
  }, [])

  const handleToggleMoveMenu = useCallback((id: string) => {
    setMoveMenuCardId((prev) => (prev === id ? null : id))
  }, [])

  const handleMoveToFolder = useCallback((id: string, folderId: string | null) => {
    setMetaMap(updateProjectMeta(id, { folderId }))
    setOpenMenuId(null)
    setMoveMenuCardId(null)
  }, [])

  const handleStartRename = useCallback((id: string, currentTitle: string) => {
    setOpenMenuId(null)
    setRenamingId(id)
    setRenameDraft(currentTitle)
  }, [])

  const handleCancelRename = useCallback(() => {
    setRenamingId(null)
    setRenameDraft('')
  }, [])

  const handleBulkDelete = async () => {
    const targets = projects.filter((p) => selectedIds.has(p.id))
    for (const item of targets) {
      await window.electronAPI.deleteRecording(item.videoPath, item.eventsPath, item.camPath)
    }
    setMetaMap(removeProjectMetaIds(targets.map((t) => t.id)))
    setSelectedIds(new Set())
    setSelectMode(false)
    await refreshLibrary()
  }

  const handleBulkMoveToFolder = (folderId: string | null) => {
    let updated = metaMap
    for (const id of selectedIds) {
      updated = updateProjectMeta(id, { folderId })
    }
    setMetaMap({ ...updated })
    setBulkMoveOpen(false)
    setSelectedIds(new Set())
    setSelectMode(false)
  }

  const handleConfirmCleanup = async () => {
    setCleaningUp(true)
    try {
      for (const item of tinyRecordings) {
        await window.electronAPI.deleteRecording(item.videoPath, item.eventsPath, item.camPath)
      }
      setMetaMap(removeProjectMetaIds(tinyRecordings.map((t) => t.id)))
      await refreshLibrary()
    } finally {
      setCleaningUp(false)
      setCleanupModalOpen(false)
    }
  }

  const handleDeleteExport = async (item: ExportedVideoItem) => {
    await window.electronAPI.deleteRecording(item.filePath)
    if (previewExport?.id === item.id) setPreviewExport(null)
    await refreshLibrary()
  }

  const activeFolderObj = folders.find((f) => f.id === activeFolderId) ?? null
  const sectionHeading =
    section === 'exports'
      ? 'Exports'
      : section === 'folder' && activeFolderObj
      ? activeFolderObj.name
      : 'All'

  const sortLabelMap: Record<SortKey, string> = {
    lastEdited: 'Last edited',
    created: 'Date created',
    name: 'Name',
    duration: 'Duration',
  }

  return (
    <div className="flex-1 flex min-h-0 bg-[#09090B] text-[#F5F5F7] select-none">
      {/* ── Fixed 216px Pure Black Left Sidebar ──────────────────────────────── */}
      <aside className="w-[216px] shrink-0 bg-[#09090B] flex flex-col px-3 pb-3 pt-1.5">
        {/* Top Vibrant Blue "Record new" CTA */}
        <button
          onClick={onRecordNew}
          className="keep-white-text w-full h-10 rounded-xl bg-[#1677FF] hover:bg-[#2B85FF] active:scale-[0.98] text-white text-[13px] font-medium flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(22,119,255,0.28)] transition-all mb-4"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-white/95 shadow-sm" />
          Record new
        </button>

        {/* Primary Nav */}
        <nav className="space-y-1">
          <button
            onClick={() => {
              setSection('home')
              setActiveFolderId(null)
            }}
            className={`w-full h-9 px-3 rounded-xl text-[13px] font-medium flex items-center gap-2.5 transition-colors ${
              section === 'home'
                ? 'bg-[#1C1C1F] text-white'
                : 'text-[#EBEBF5]/60 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Home className="w-4 h-4 shrink-0" strokeWidth={1.6} />
            <span>Home</span>
          </button>

          <button
            onClick={() => {
              setSection('exports')
              setActiveFolderId(null)
              setSelectMode(false)
              setSelectedIds(new Set())
            }}
            className={`w-full h-9 px-3 rounded-xl text-[13px] font-medium flex items-center justify-between transition-colors ${
              section === 'exports'
                ? 'bg-[#1C1C1F] text-white'
                : 'text-[#EBEBF5]/60 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Film className="w-4 h-4 shrink-0" strokeWidth={1.6} />
              <span>Exports</span>
            </span>
            {exportsList.length > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[#EBEBF5]/40">
                {exportsList.length}
              </span>
            )}
          </button>
        </nav>

        {/* Folders Section */}
        <div className="mt-6 flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-2.5 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#EBEBF5]/40">
              Folders
            </span>
            <button
              onClick={() => {
                setCreatingFolder(true)
                setTimeout(() => newFolderInputRef.current?.focus(), 20)
              }}
              title="New Folder"
              className="w-5 h-5 rounded-md hover:bg-white/[0.08] text-[#EBEBF5]/55 hover:text-white flex items-center justify-center transition-colors"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {creatingFolder && (
            <div className="px-1.5 mb-1.5">
              <input
                ref={newFolderInputRef}
                type="text"
                value={newFolderName}
                maxLength={28}
                placeholder="Folder name…"
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateFolderSubmit()
                  if (e.key === 'Escape') {
                    setCreatingFolder(false)
                    setNewFolderName('')
                  }
                }}
                onBlur={handleCreateFolderSubmit}
                className="w-full h-8 px-2.5 rounded-lg bg-[#19191C] border border-[#1677FF] text-xs text-white focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-0.5 overflow-y-auto pr-0.5 flex-1">
            {folders.length === 0 && !creatingFolder ? (
              <p className="px-2.5 py-1.5 text-[11px] text-[#EBEBF5]/25">No folders yet</p>
            ) : (
              folders.map((f) => {
                const active = section === 'folder' && activeFolderId === f.id
                return (
                  <div
                    key={f.id}
                    className={`group flex items-center justify-between rounded-xl px-2.5 h-8 transition-colors ${
                      active
                        ? 'bg-[#1C1C1F] text-white'
                        : 'text-[#EBEBF5]/60 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      onClick={() => {
                        setSection('folder')
                        setActiveFolderId(f.id)
                      }}
                      className="flex-1 flex items-center gap-2 min-w-0 text-left text-[12.5px] font-medium"
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-[#EBEBF5]/50" strokeWidth={1.6} />
                      <span className="truncate">{f.name}</span>
                    </button>
                    <button
                      onClick={() => {
                        const next = deleteFolder(f.id)
                        setFolders(next)
                        setMetaMap(loadProjectMetaMap())
                        if (activeFolderId === f.id) {
                          setSection('home')
                          setActiveFolderId(null)
                        }
                      }}
                      title="Delete folder (keeps videos)"
                      className="opacity-0 group-hover:opacity-100 p-1 text-[#EBEBF5]/40 hover:text-[#FF453A] transition-opacity"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Bottom Pinned Settings */}
        <div className="pt-2 border-t border-white/[0.06]">
          <button
            onClick={onOpenSettings}
            className="w-full h-9 px-3 rounded-xl text-[13px] font-medium text-[#EBEBF5]/65 hover:text-white hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors"
          >
            <Settings className="w-4 h-4 shrink-0" strokeWidth={1.6} />
            <span>Settings</span>
          </button>
        </div>
      </aside>

      {/* ── Inset Rounded Dark Workspace Container ──────────────────────────── */}
      <main className="bg-[#121214] border border-white/[0.06] rounded-2xl m-2 mt-0 p-6 overflow-y-auto flex-1 relative">
        {/* Header Row */}
        <div className="flex items-baseline gap-2.5 mb-4">
          <h1 className="text-[20px] font-bold text-[#F5F5F7] tracking-[-0.02em]">
            {section === 'exports' ? 'Exported videos' : 'Your projects'}
          </h1>
          <span className="text-[13px] text-[#EBEBF5]/40 tabular-nums">
            {section === 'exports'
              ? `${exportsList.length} ${exportsList.length === 1 ? 'export' : 'exports'}`
              : `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`}
          </span>
        </div>

        {/* Search & Import Row */}
        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 h-10 rounded-xl bg-[#19191C] border border-white/[0.07] focus-within:border-white/20 flex items-center px-3.5 gap-2.5 transition-colors">
            <Search className="w-4 h-4 text-[#EBEBF5]/35 shrink-0" strokeWidth={1.6} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={section === 'exports' ? 'Search exports...' : 'Search projects...'}
              className="flex-1 bg-transparent text-[13px] text-[#F5F5F7] placeholder-[#EBEBF5]/35 focus:outline-none"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-[#EBEBF5]/40 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            onClick={handleImportVideo}
            className="h-10 px-4 rounded-xl bg-[#1C1C1F] hover:bg-[#26262A] active:scale-[0.98] border border-white/[0.08] text-[13px] font-medium text-[#F5F5F7] flex items-center gap-2 shrink-0 transition-all"
          >
            <Download className="w-4 h-4 text-[#EBEBF5]/75 rotate-180" strokeWidth={1.6} />
            <span>Import</span>
          </button>
        </div>

        {/* Filter & Action Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap mb-5">
          {section !== 'exports' ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: '7d', label: 'Last 7 days' },
                  { id: '30d', label: 'Last 30 days' },
                ] as Array<{ id: DateFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setDateFilter(f.id)}
                  className={`h-8 px-3 rounded-lg text-[12px] font-medium transition-colors ${
                    dateFilter === f.id
                      ? 'bg-[#26262A] text-white'
                      : 'text-[#EBEBF5]/55 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  {f.label}
                </button>
              ))}

              <div className="h-4 w-px bg-white/[0.08] mx-1" />

              <button
                onClick={() => {
                  setSelectMode((v) => !v)
                  setSelectedIds(new Set())
                  setBulkMoveOpen(false)
                }}
                className={`h-8 px-3 rounded-lg text-[12px] font-medium border transition-colors ${
                  selectMode
                    ? 'bg-[#1677FF]/20 border-[#1677FF]/60 text-white'
                    : 'bg-transparent border-white/[0.07] text-[#EBEBF5]/65 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {selectMode ? 'Cancel select' : 'Select'}
              </button>

              <button
                onClick={() => setCleanupModalOpen(true)}
                className="h-8 px-3 rounded-lg text-[12px] font-medium border border-white/[0.07] text-[#EBEBF5]/65 hover:text-white hover:bg-white/[0.04] flex items-center gap-1.5 transition-colors"
                title="Find and remove short (<5s) test recordings"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#EBEBF5]/55" strokeWidth={1.6} />
                <span>Clean up</span>
                {tinyRecordings.length > 0 && (
                  <span className="text-[10px] font-mono px-1.5 rounded-full bg-white/10 text-[#EBEBF5]/80">
                    {tinyRecordings.length}
                  </span>
                )}
              </button>
            </div>
          ) : (
            <div className="text-[12px] text-[#EBEBF5]/45">
              Rendered MP4s saved in <span className="font-mono text-[#EBEBF5]/65">recordings/exports/</span>
            </div>
          )}

          {/* Sort Controls */}
          <div className="flex items-center gap-1.5 relative" data-sort-menu="true">
            <button
              onClick={() => setSortMenuOpen((v) => !v)}
              className="h-8 px-3 rounded-lg bg-[#19191C] hover:bg-[#222226] border border-white/[0.07] text-[12px] font-medium text-[#EBEBF5]/80 flex items-center gap-1.5 transition-colors"
            >
              <span>{sortLabelMap[sortKey]}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#EBEBF5]/50" />
            </button>

            <button
              onClick={() => setSortAsc((v) => !v)}
              title={sortAsc ? 'Ascending' : 'Descending'}
              className="w-8 h-8 rounded-lg bg-[#19191C] hover:bg-[#222226] border border-white/[0.07] text-[#EBEBF5]/70 hover:text-white flex items-center justify-center transition-colors"
            >
              {sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
            </button>

            {sortMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-40 rounded-xl bg-[#1C1C1F] border border-white/[0.1] shadow-2xl p-1 z-30">
                {(['lastEdited', 'created', 'name', 'duration'] as SortKey[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      setSortKey(k)
                      setSortMenuOpen(false)
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] transition-colors ${
                      sortKey === k
                        ? 'bg-[#26262A] text-white font-medium'
                        : 'text-[#EBEBF5]/70 hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <span>{sortLabelMap[k]}</span>
                    {sortKey === k && <Check className="w-3.5 h-3.5 text-[#1677FF]" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Section Heading */}
        <h2 className="text-[13px] font-semibold text-[#EBEBF5]/80 mb-3.5">{sectionHeading}</h2>

        {/* ── 3-Column Grid Content ──────────────────────────────────────────── */}
        {section === 'exports' ? (
          filteredExports.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.08] py-16 text-center">
              <p className="text-sm text-[#EBEBF5]/55">No exported MP4 videos yet</p>
              <p className="text-xs text-[#EBEBF5]/35 mt-1">
                Open any project in the Editor and click Export to render MP4s.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 pb-6">
              {filteredExports.map((ex) => (
                <ExportGridCard
                  key={ex.id}
                  ex={ex}
                  thumb={thumbMap[ex.id] ?? ex.thumbnailUrl}
                  onPreview={setPreviewExport}
                  onOpenFolder={handleOpenFolder}
                  onDelete={handleDeleteExport}
                />
              ))}
            </div>
          )
        ) : loading && projects.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="space-y-2.5 animate-pulse">
                <div className="aspect-video rounded-xl bg-[#19191C] border border-white/[0.05]" />
                <div className="h-3.5 w-36 bg-[#19191C] rounded" />
                <div className="h-3 w-24 bg-[#19191C] rounded" />
              </div>
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.08] py-16 text-center">
            <p className="text-sm text-[#EBEBF5]/60 font-medium">
              {searchQuery ? 'No projects match your search' : 'No projects here yet'}
            </p>
            <p className="text-xs text-[#EBEBF5]/35 mt-1">
              Click <span className="text-[#1677FF] font-medium">Record new</span> or{' '}
              <span className="text-[#F5F5F7]">Import</span> an existing video to begin.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 pb-16">
            {filteredProjects.map((item) => {
              const title = friendlyTitles[item.id] ?? item.name
              const thumb = thumbMap[item.id] ?? item.thumbnailUrl
              const isSelected = selectedIds.has(item.id)
              const menuOpen = openMenuId === item.id
              const folderObj = folders.find((f) => f.id === metaMap[item.id]?.folderId)

              return (
                <ProjectGridCard
                  key={item.id}
                  item={item}
                  title={title}
                  thumb={thumb}
                  selectMode={selectMode}
                  isSelected={isSelected}
                  menuOpen={menuOpen}
                  moveMenuOpen={moveMenuCardId === item.id}
                  isRenaming={renamingId === item.id}
                  renameDraft={renamingId === item.id ? renameDraft : ''}
                  folderName={folderObj?.name}
                  folders={folders}
                  onCardClick={handleProjectCardClick}
                  onOpenEditor={onOpenEditor}
                  onToggleMenu={handleToggleCardMenu}
                  onCloseMenu={handleCloseCardMenu}
                  onToggleMoveMenu={handleToggleMoveMenu}
                  onMoveToFolder={handleMoveToFolder}
                  onStartRename={handleStartRename}
                  onRenameDraftChange={setRenameDraft}
                  onCommitRename={handleCommitRename}
                  onCancelRename={handleCancelRename}
                  onOpenFolder={handleOpenFolder}
                  onDeleteOne={handleDeleteOne}
                />
              )
            })}
          </div>
        )}

        {/* ── Floating Multi-Select Bulk Action Bar ──────────────────────────── */}
        {selectMode && selectedIds.size > 0 && (
          <div className="sticky bottom-4 mx-auto w-fit px-4 py-2 rounded-2xl bg-[#1C1C1F]/95 backdrop-blur-2xl border border-white/[0.12] shadow-2xl flex items-center gap-3 z-30">
            <span className="text-xs font-semibold text-white tabular-nums">
              {selectedIds.size} selected
            </span>

            <div className="relative">
              <button
                onClick={() => setBulkMoveOpen((v) => !v)}
                className="px-3 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5"
              >
                <Folder className="w-3.5 h-3.5" />
                Move to Folder
              </button>
              {bulkMoveOpen && (
                <div className="absolute bottom-full mb-2 left-0 w-44 rounded-xl bg-[#1C1C1F] border border-white/[0.1] shadow-2xl p-1">
                  <button
                    onClick={() => handleBulkMoveToFolder(null)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[#EBEBF5]/75 hover:bg-white/[0.07]"
                  >
                    None (All)
                  </button>
                  {folders.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => handleBulkMoveToFolder(f.id)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[#F5F5F7] hover:bg-white/[0.07] truncate"
                    >
                      {f.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={handleBulkDelete}
              className="px-3 py-1 rounded-lg bg-[#FF453A] hover:bg-[#FF5B52] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        )}
      </main>

      {/* ── Clean Up Short Test Recordings Modal ─────────────────────────────── */}
      {cleanupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl glass-elevated p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Clean up test recordings</h3>
              <button
                onClick={() => setCleanupModalOpen(false)}
                className="text-[#EBEBF5]/50 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {tinyRecordings.length === 0 ? (
              <p className="text-xs text-[#EBEBF5]/60">
                No short (&lt;5s) or empty test recordings found in your library.
              </p>
            ) : (
              <p className="text-xs text-[#EBEBF5]/70 leading-relaxed">
                Found <strong className="text-white">{tinyRecordings.length}</strong> short recording
                {tinyRecordings.length === 1 ? '' : 's'} under 5 seconds (totalling{' '}
                <span className="font-mono text-white">
                  {formatBytes(tinyRecordings.reduce((acc, r) => acc + r.sizeBytes, 0))}
                </span>
                ). Delete them permanently?
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                onClick={() => setCleanupModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#2C2C2E] hover:bg-[#3A3A3C] text-xs font-medium text-[#F5F5F7]"
              >
                Cancel
              </button>
              {tinyRecordings.length > 0 && (
                <button
                  onClick={handleConfirmCleanup}
                  disabled={cleaningUp}
                  className="px-4 py-1.5 rounded-lg bg-[#FF453A] hover:bg-[#FF5B52] disabled:opacity-50 text-xs font-semibold text-white"
                >
                  {cleaningUp ? 'Deleting…' : `Delete ${tinyRecordings.length} items`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MP4 Export Preview Lightbox ──────────────────────────────────────── */}
      {previewExport && (
        <div
          onClick={closePreviewExport}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl glass-elevated overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <span className="text-xs font-medium text-[#F5F5F7] truncate">
                {previewExport.name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.electronAPI.openFolder(previewExport.folder)}
                  className="px-2.5 py-1 rounded-lg bg-[#2C2C2E] hover:bg-[#3A3A3C] text-[11px] font-medium text-white"
                >
                  Open Folder
                </button>
                <button
                  onClick={closePreviewExport}
                  className="p-1 text-[#EBEBF5]/60 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <video
              ref={previewVideoRef}
              src={previewExport.videoUrl}
              controls
              autoPlay
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}
    </div>
  )
}
