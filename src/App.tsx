import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Smartphone,
  Monitor,
  Sparkles,
  Download,
  Camera,
  AppWindow,
  Box,
  ArrowLeft,
  Settings,
  Video,
  RotateCcw,
  X,
} from 'lucide-react'
import TitleBar from './components/TitleBar'
import LibraryView from './components/LibraryView'
import EditorView, { EditorCommandBridge } from './components/EditorView'
import CommandPalette, { CommandAction } from './components/CommandPalette'
import ErrorBoundary from './components/ErrorBoundary'
import SettingsModal, {
  ActiveProjectMotionState,
  SettingsTabId,
} from './components/SettingsModal'
import {
  applyDocumentTheme,
  loadStudioPreferences,
  normalizeStudioPreferences,
  saveStudioPreferences,
} from './utils/libraryStore'

export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId | null>(null)
  const [updateBanner, setUpdateBanner] = useState<{
    phase: 'available' | 'downloading' | 'downloaded'
    version: string
    percent: number
    dismissed?: boolean
  } | null>(null)
  const openSettingsModal = (tab?: SettingsTabId) => {
    setSettingsInitialTab(tab ?? null)
    setSettingsOpen(true)
  }

  // Listen for packaged app GitHub Release auto-update events
  useEffect(() => {
    const syncInitial = async () => {
      try {
        const st = await window.electronAPI?.getUpdaterStatus?.()
        if (!st) return
        if (st.status === 'available' && st.version) {
          setUpdateBanner({ phase: 'available', version: st.version, percent: 0 })
        } else if (st.status === 'downloading') {
          setUpdateBanner({
            phase: 'downloading',
            version: st.version || '',
            percent: st.percent ?? 0,
          })
        } else if (st.status === 'downloaded' && st.version) {
          setUpdateBanner({ phase: 'downloaded', version: st.version, percent: 100 })
        }
      } catch {
        // ignore
      }
    }
    syncInitial()

    const offAvail = window.electronAPI?.onUpdateAvailable?.((info) => {
      setUpdateBanner({ phase: 'available', version: info.version, percent: 0, dismissed: false })
    })
    const offProg = window.electronAPI?.onUpdateDownloadProgress?.((p) => {
      setUpdateBanner((prev) => ({
        phase: 'downloading',
        version: prev?.version || '',
        percent: Math.max(0, Math.min(100, Math.round(p.percent))),
        dismissed: false,
      }))
    })
    const offDone = window.electronAPI?.onUpdateDownloaded?.((info) => {
      setUpdateBanner({
        phase: 'downloaded',
        version: info.version || '',
        percent: 100,
        dismissed: false,
      })
    })
    return () => {
      offAvail?.()
      offProg?.()
      offDone?.()
    }
  }, [])
  const [activeEditorMotion, setActiveEditorMotion] =
    useState<ActiveProjectMotionState | null>(null)
  const [editorSession, setEditorSession] = useState<{
    videoPath: string
    eventsPath: string
  } | null>(null)

  const editorCommandsRef = useRef<EditorCommandBridge | null>(null)

  // Hydrate userData/settings.json & apply OS theme mode on mount
  useEffect(() => {
    const initialPrefs = loadStudioPreferences()
    applyDocumentTheme(initialPrefs.themeMode)

    const mq = window.matchMedia?.('(prefers-color-scheme: light)')
    const onSystemChange = () => {
      const cur = loadStudioPreferences()
      if (cur.themeMode === 'system') applyDocumentTheme('system')
    }
    mq?.addEventListener?.('change', onSystemChange)

    window.electronAPI
      ?.loadAppSettings?.()
      .then((diskPrefs) => {
        if (diskPrefs && typeof diskPrefs === 'object') {
          const normalized = normalizeStudioPreferences(diskPrefs)
          saveStudioPreferences(normalized)
        }
      })
      .catch(() => {})

    return () => {
      mq?.removeEventListener?.('change', onSystemChange)
    }
  }, [])

  const openEditorForSession = useCallback((videoPath: string, eventsPath: string) => {
    window.electronAPI?.setMode?.('editor')
    setEditorSession((prev) => {
      if (prev && prev.videoPath === videoPath && prev.eventsPath === eventsPath) {
        return prev
      }
      return { videoPath, eventsPath }
    })
  }, [])

  const handleBackToLibrary = useCallback(() => {
    window.electronAPI?.setMode?.('recorder')
    setEditorSession(null)
  }, [])

  const handleReturnToDock = useCallback(() => {
    window.electronAPI?.returnToDock?.()
  }, [])

  useEffect(() => {
    const onReset = () => handleBackToLibrary()
    window.addEventListener('recstudio:back-to-recorder', onReset)
    return () => window.removeEventListener('recstudio:back-to-recorder', onReset)
  }, [handleBackToLibrary])

  // Pull any pending finalized recording on mount + listen to Dock / Stop navigation events
  useEffect(() => {
    window.electronAPI
      ?.getPendingEditorRecording?.()
      .then((pending) => {
        if (pending?.videoPath && pending?.eventsPath) {
          openEditorForSession(pending.videoPath, pending.eventsPath)
        }
      })
      .catch(() => {})

    if (!window.electronAPI?.onStudioNavigate) return
    return window.electronAPI.onStudioNavigate((payload) => {
      if (payload.view === 'editor' && payload.videoPath && payload.eventsPath) {
        openEditorForSession(payload.videoPath, payload.eventsPath)
      } else if (payload.view === 'library') {
        handleBackToLibrary()
      } else if (payload.view === 'settings') {
        setSettingsOpen(true)
      }
    })
  }, [openEditorForSession, handleBackToLibrary])

  // Global Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Forward global Ctrl+Shift+R hotkey while Studio window is active
  useEffect(() => {
    if (!window.electronAPI?.onToggleRecordingHotkey) return
    return window.electronAPI.onToggleRecordingHotkey(() => {
      handleReturnToDock()
    })
  }, [handleReturnToDock])

  const commandActions = useMemo<CommandAction[]>(() => {
    if (editorSession) {
      return [
        {
          id: 'toggle-shorts',
          label: 'Toggle 9:16 Shorts Mode',
          category: 'Editor Aspect Ratio',
          icon: <Smartphone className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.toggleShortsMode(),
        },
        {
          id: 'aspect-16-9',
          label: 'Switch to 16:9 Landscape',
          category: 'Editor Aspect Ratio',
          icon: <Monitor className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.setAspectRatio('16:9'),
        },
        {
          id: 'apply-preset',
          label: 'Apply Saved Brand Preset',
          category: 'Styling',
          icon: <Sparkles className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.applyBrandPreset(),
        },
        {
          id: 'toggle-editor-webcam',
          label: 'Toggle Webcam Bubble',
          category: 'Editor Overlay',
          icon: <Camera className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.toggleWebcam(),
        },
        {
          id: 'toggle-window-frame',
          label: 'Toggle macOS Glass Window Frame',
          category: 'Editor Frame',
          icon: <AppWindow className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.toggleWindowFrame(),
        },
        {
          id: 'toggle-3d-tilt',
          label: 'Toggle Dynamic 3D Tilt',
          category: 'Editor Frame',
          icon: <Box className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.toggleDynamicTilt(),
        },
        {
          id: 'export-mp4',
          label: 'Export H.264 MP4',
          category: 'Export',
          icon: <Download className="w-4 h-4" />,
          onRun: () => editorCommandsRef.current?.exportMp4(),
        },
        {
          id: 'open-editor-settings',
          label: 'Open Motion & Studio Settings',
          category: 'Preferences',
          icon: <Settings className="w-4 h-4" />,
          onRun: () => setSettingsOpen(true),
        },
        {
          id: 'new-recording',
          label: 'Record New (Floating Dock)',
          category: 'Navigation',
          shortcut: 'Ctrl+Shift+R',
          icon: <Video className="w-4 h-4 text-[#FF453A]" />,
          onRun: handleReturnToDock,
        },
        {
          id: 'back-library',
          label: 'Back to Library',
          category: 'Navigation',
          icon: <ArrowLeft className="w-4 h-4" />,
          onRun: handleBackToLibrary,
        },
      ]
    }

    return [
      {
        id: 'record-new',
        label: 'Record new (Launch Floating Dock)',
        category: 'Recorder',
        shortcut: 'Ctrl+Shift+R',
        icon: <Video className="w-4 h-4 text-[#1677FF]" />,
        onRun: handleReturnToDock,
      },
      {
        id: 'open-settings',
        label: 'Open Studio Settings',
        category: 'Preferences',
        icon: <Settings className="w-4 h-4" />,
        onRun: () => setSettingsOpen(true),
      },
    ]
  }, [editorSession, handleBackToLibrary, handleReturnToDock])

  return (
    <div className="studio-light-root flex flex-col h-screen w-screen bg-[#09090B] text-[#F5F5F7] overflow-hidden">
      {!editorSession && (
        <TitleBar
          title="Library"
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={commandActions}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false)
          setSettingsInitialTab(null)
        }}
        initialTab={settingsInitialTab ?? (editorSession ? 'motion' : 'general')}
        activeProjectMotion={editorSession ? activeEditorMotion : null}
      />

      {updateBanner && !updateBanner.dismissed && (
        <div className="fixed bottom-4 right-4 z-50 w-[320px] p-3 rounded-2xl bg-[#141418]/95 backdrop-blur-md border border-[#2580FF]/40 shadow-[0_16px_44px_rgba(0,0,0,0.65)] text-[#F5F5F7] space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-white">
                {updateBanner.phase === 'downloaded'
                  ? `RecStudio v${updateBanner.version || 'Update'} ready`
                  : updateBanner.phase === 'downloading'
                  ? `Downloading v${updateBanner.version || 'update'}…`
                  : `RecStudio v${updateBanner.version} is available`}
              </div>
              <div className="text-[11px] text-[#EBEBF5]/55 mt-0.5">
                {updateBanner.phase === 'downloaded'
                  ? 'Restart RecStudio to finish installing the update.'
                  : updateBanner.phase === 'downloading'
                  ? `${updateBanner.percent}% downloaded`
                  : 'A newer release is ready from GitHub.'}
              </div>
            </div>
            {updateBanner.phase !== 'downloading' && (
              <button
                type="button"
                onClick={() =>
                  setUpdateBanner((prev) => (prev ? { ...prev, dismissed: true } : null))
                }
                title="Dismiss"
                className="text-[#EBEBF5]/45 hover:text-white p-0.5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {updateBanner.phase === 'downloading' ? (
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#2580FF] transition-all duration-150"
                style={{ width: `${updateBanner.percent}%` }}
              />
            </div>
          ) : updateBanner.phase === 'downloaded' ? (
            <button
              type="button"
              onClick={() => window.electronAPI?.installUpdate?.()}
              className="w-full py-1.5 px-3 rounded-xl bg-[#30D158] hover:bg-[#34D85E] text-[#051B0B] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart &amp; Update</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => window.electronAPI?.downloadUpdate?.()}
              className="w-full py-1.5 px-3 rounded-xl bg-[#2580FF] hover:bg-[#3A8EFF] text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          )}
        </div>
      )}

      <ErrorBoundary
        title="Application Error"
        onBack={editorSession ? handleBackToLibrary : undefined}
      >
        {editorSession ? (
          <ErrorBoundary
            key={editorSession.videoPath}
            title="Editor failed to render"
            onBack={handleBackToLibrary}
          >
            <EditorView
              videoPath={editorSession.videoPath}
              eventsPath={editorSession.eventsPath}
              onBack={handleBackToLibrary}
              onNewRecording={handleReturnToDock}
              onOpenCommandPalette={() => setPaletteOpen(true)}
              onOpenSettings={openSettingsModal}
              onActiveMotionChange={setActiveEditorMotion}
              onSwitchSession={openEditorForSession}
              onRegisterCommands={(cmds) => {
                editorCommandsRef.current = cmds
              }}
            />
          </ErrorBoundary>
        ) : (
          <LibraryView
            onOpenEditor={openEditorForSession}
            onRecordNew={handleReturnToDock}
            onOpenSettings={() => openSettingsModal('general')}
          />
        )}
      </ErrorBoundary>
    </div>
  )
}
