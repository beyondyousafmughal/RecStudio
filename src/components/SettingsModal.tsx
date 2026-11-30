import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  Info,
  KeyRound,
  Keyboard,
  Mic,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
  Video,
  X,
} from 'lucide-react'
import { MOTION_PRESET_CONFIGS, MotionPresetId } from '../utils/autoZoom'
import { APP_HANDLE, APP_NAME } from '../constants/brand'
import {
  AppLanguage,
  AppThemeMode,
  StudioPreferences,
  loadStudioPreferences,
  saveStudioPreferences,
} from '../utils/libraryStore'

export type SettingsTabId =
  | 'general'
  | 'recording'
  | 'motion'
  | 'transcription'
  | 'shortcuts'
  | 'account'

export interface ActiveProjectMotionState {
  autoAddZooms: boolean
  connectZooms: boolean
  motionPreset: MotionPresetId
  onChangeMotion: (patch: {
    autoAddZooms?: boolean
    connectZooms?: boolean
    motionPreset?: MotionPresetId
  }) => void
}

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  initialTab?: SettingsTabId
  activeProjectMotion?: ActiveProjectMotionState | null
}

type PermissionState = 'granted' | 'denied' | 'not-detected' | 'unavailable'

function AppleBlueSwitch({
  checked,
  onToggle,
  ariaLabel,
}: {
  checked: boolean
  onToggle: () => void
  ariaLabel: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={ariaLabel}
      aria-checked={checked}
      onClick={onToggle}
      className={`toggle ${checked ? 'bg-[#2580FF] border-[#2580FF]/60' : 'bg-[#2C2C2E] border-white/10'}`}
    >
      <span className={`toggle-thumb ${checked ? 'translate-x-4' : 'translate-x-0'}`} />
    </button>
  )
}

function InfoTooltipBadge({ text }: { text: string }) {
  const [hover, setHover] = useState(false)
  return (
    <div
      className="relative inline-flex items-center"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <Info
        className="w-3.5 h-3.5 text-[#EBEBF5]/38 hover:text-[#60A5FA] cursor-help transition-colors"
        strokeWidth={1.6}
      />
      {hover && (
        <div className="absolute left-5 top-1/2 -translate-y-1/2 w-60 p-2.5 rounded-xl bg-[#1A1A20] border border-white/[0.12] text-[11px] text-[#EBEBF5]/90 shadow-2xl z-30 pointer-events-none leading-relaxed">
          {text}
        </div>
      )}
    </div>
  )
}

function AppearanceCard({
  mode,
  label,
  selected,
  onSelect,
}: {
  mode: AppThemeMode
  label: string
  selected: boolean
  onSelect: () => void
}) {
  const renderMiniUi = (variant: 'light' | 'dark') => {
    const isLight = variant === 'light'
    return (
      <div
        className="w-full h-full flex flex-col p-1.5"
        style={{ backgroundColor: isLight ? '#F5F5F7' : '#111114' }}
      >
        <div className="flex items-center gap-0.5 mb-1">
          <span className="w-1 h-1 rounded-full" style={{ backgroundColor: '#FF5F57' }} />
          <span className="w-1 h-1 rounded-full" style={{ backgroundColor: '#FEBC2E' }} />
          <span className="w-1 h-1 rounded-full" style={{ backgroundColor: '#28C840' }} />
        </div>
        <div className="flex-1 flex gap-1 min-h-0">
          <div
            className="w-3.5 rounded-[3px] p-0.5 space-y-0.5"
            style={{ backgroundColor: isLight ? '#E5E7EB' : '#1C1C21' }}
          >
            <div
              className="h-0.5 w-full rounded-full"
              style={{ backgroundColor: isLight ? 'rgba(37, 128, 255, 0.7)' : '#2580FF' }}
            />
            <div
              className="h-0.5 w-2/3 rounded-full"
              style={{
                backgroundColor: isLight
                  ? 'rgba(156, 163, 175, 0.65)'
                  : 'rgba(255, 255, 255, 0.2)',
              }}
            />
          </div>
          <div
            className="flex-1 rounded-[3px] p-1 flex flex-col justify-between"
            style={{
              backgroundColor: isLight ? '#FFFFFF' : '#18181D',
              border: isLight
                ? '1px solid rgba(0, 0, 0, 0.06)'
                : '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div
              className="h-1 w-4/5 rounded-full"
              style={{ backgroundColor: isLight ? '#CBD5E1' : '#2C2C34' }}
            />
            <div
              className="h-2.5 w-full rounded-[2px]"
              style={{
                backgroundColor: isLight ? '#DBEAFE' : 'rgba(37, 128, 255, 0.18)',
                border: isLight
                  ? '1px solid #93C5FD'
                  : '1px solid rgba(37, 128, 255, 0.45)',
              }}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex flex-col items-center gap-1.5 group focus:outline-none"
    >
      <div
        className={`theme-preview-locked w-[82px] h-[54px] rounded-xl overflow-hidden relative border transition-all ${
          selected
            ? 'border-[#2580FF] ring-2 ring-[#2580FF]/35 shadow-[0_0_0_1px_rgba(37,128,255,0.4)]'
            : 'border-white/[0.12] group-hover:border-white/30'
        }`}
      >
        {mode === 'system' ? (
          <div className="w-full h-full relative">
            <div className="absolute inset-0" style={{ clipPath: 'inset(0 50% 0 0)' }}>
              {renderMiniUi('light')}
            </div>
            <div className="absolute inset-0" style={{ clipPath: 'inset(0 0 0 50%)' }}>
              {renderMiniUi('dark')}
            </div>
            <div
              className="absolute top-0 bottom-0 left-1/2 w-px"
              style={{ backgroundColor: 'rgba(148, 163, 184, 0.45)' }}
            />
          </div>
        ) : (
          renderMiniUi(mode)
        )}

        {selected && (
          <div className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-[#2580FF] text-white flex items-center justify-center shadow-md">
            <Check className="w-2.5 h-2.5" strokeWidth={2.75} />
          </div>
        )}
      </div>
      <span
        className={`text-[11px] font-medium transition-colors ${
          selected ? 'text-[#60A5FA]' : 'text-[#EBEBF5]/60 group-hover:text-white'
        }`}
      >
        {label}
      </span>
    </button>
  )
}

function PresetMiniPreview({ preset }: { preset: MotionPresetId }) {
  const isFocused = preset === 'focused'
  return (
    <div className="w-[78px] h-[50px] rounded-lg bg-[#1A1A1E] border border-white/[0.08] overflow-hidden relative shrink-0 select-none">
      <div
        className={`w-full h-full origin-center relative ${
          isFocused ? 'motion-focused-stage' : 'motion-cinematic-stage'
        }`}
      >
        <div className="h-2.5 px-1.5 flex items-center gap-0.5 bg-white/[0.04] border-b border-white/[0.06]">
          <span className="w-1 h-1 rounded-full bg-white/25" />
          <span className="w-1 h-1 rounded-full bg-white/20" />
          <span className="w-1 h-1 rounded-full bg-white/15" />
        </div>
        <div className="p-1.5 space-y-1">
          <div className="h-1.5 w-8 rounded-full bg-white/12" />
          <div className="flex items-center justify-between pt-0.5">
            <div className="h-2 w-6 rounded-[2px] bg-white/[0.07]" />
            <div className="w-5 h-2.5 rounded-[3px] bg-[#2580FF]/55 border border-[#60A5FA]/60 relative flex items-center justify-center">
              <span
                className={`absolute inset-0 rounded-[3px] border border-[#60A5FA] pointer-events-none ${
                  isFocused ? 'motion-focused-ring' : 'motion-cinematic-ring'
                }`}
              />
            </div>
          </div>
        </div>
      </div>

      <svg
        viewBox="0 0 18 22"
        className={`w-3.5 h-4 absolute top-0 left-0 pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${
          isFocused ? 'motion-focused-cursor' : 'motion-cinematic-cursor'
        }`}
      >
        <path
          d="M2 1.5 L2 17 L6.2 13 L9.3 19.5 L11.8 18.2 L8.8 12 L14.5 11.5 Z"
          fill="#3B82F6"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
}

function PermissionBadge({ status }: { status: PermissionState }) {
  if (status === 'granted') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-0.5 rounded-full bg-[#30D158]/15 text-[#30D158] border border-[#30D158]/30">
        <span className="w-1.5 h-1.5 rounded-full bg-[#30D158]" />
        Granted
      </span>
    )
  }
  if (status === 'denied') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-0.5 rounded-full bg-[#FF453A]/15 text-[#FF453A] border border-[#FF453A]/30">
        <span className="w-1.5 h-1.5 rounded-full bg-[#FF453A]" />
        Denied
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.06] text-[#EBEBF5]/55 border border-white/[0.08]">
      {status === 'not-detected' ? 'Not detected' : 'Status unavailable'}
    </span>
  )
}

export default function SettingsModal({
  open,
  onClose,
  initialTab = 'general',
  activeProjectMotion = null,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab)
  const [prefs, setPrefs] = useState<StudioPreferences>(() => loadStudioPreferences())

  const [appInfo, setAppInfo] = useState<{
    recordingsDir: string
    projectsDir: string
    appName: string
    appVersion: string
  }>({
    recordingsDir: 'recordings/',
    projectsDir: 'recordings/exports/',
    appName: APP_NAME,
    appVersion: '1.0.0',
  })

  // Updates sub-modals & status
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [updateStatusText, setUpdateStatusText] = useState('App is up to date.')
  const [updaterState, setUpdaterState] = useState<{
    status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
    version?: string
    percent?: number
    error?: string
  }>({ status: 'idle' })
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false)
  const [versionDialogOpen, setVersionDialogOpen] = useState(false)

  // Live OS / Device permissions state
  const [micPerm, setMicPerm] = useState<PermissionState>('unavailable')
  const [camPerm, setCamPerm] = useState<PermissionState>('unavailable')
  const [checkingPerms, setCheckingPerms] = useState(false)
  const [permHelperOpen, setPermHelperOpen] = useState(false)

  // AI Transcription (Groq Whisper) config
  const [groqApiKey, setGroqApiKey] = useState('')
  const [savedGroqApiKey, setSavedGroqApiKey] = useState('')
  const [showGroqKey, setShowGroqKey] = useState(false)
  const [groqModel, setGroqModel] = useState<'whisper-large-v3-turbo' | 'whisper-large-v3'>(
    'whisper-large-v3-turbo'
  )
  const [groqSaveStatus, setGroqSaveStatus] = useState<string | null>(null)

  const refreshGroqConfig = useCallback(async () => {
    try {
      const cfg = await window.electronAPI?.getGroqConfig?.()
      if (!cfg) return
      const key = (cfg.apiKey || '').trim()
      setGroqApiKey(key)
      setSavedGroqApiKey(key)
      setGroqModel(cfg.model || 'whisper-large-v3-turbo')
    } catch {
      // ignore
    }
  }, [])

  const refreshStorageInfo = useCallback(async () => {
    try {
      const info = await window.electronAPI?.getAppStorageInfo?.()
      if (info) {
        setAppInfo(info)
        return
      }
      const dir = await window.electronAPI?.getRecordingsPath?.()
      if (dir) {
        setAppInfo((prev) => ({
          ...prev,
          recordingsDir: dir,
          projectsDir: `${dir.replace(/[\\/]+$/, '')}/exports`,
        }))
      }
    } catch {
      // ignore fallback
    }
  }, [])

  const checkMediaPermissions = useCallback(async () => {
    setCheckingPerms(true)
    try {
      const electronPerms = await window.electronAPI?.getMediaPermissions?.().catch(() => null)
      const devices = await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])
      const hasMicHw = devices.some((d) => d.kind === 'audioinput')
      const hasCamHw = devices.some((d) => d.kind === 'videoinput')

      const queryBrowserPerm = async (
        name: 'microphone' | 'camera',
        osStatus?: string,
        hasHw?: boolean
      ): Promise<PermissionState> => {
        if (osStatus === 'granted') return 'granted'
        if (osStatus === 'denied' || osStatus === 'restricted') return 'denied'
        try {
          const res = await navigator.permissions?.query?.({ name: name as PermissionName })
          if (res?.state === 'granted') return 'granted'
          if (res?.state === 'denied') return 'denied'
        } catch {
          // Permissions API may not support query in some Electron builds
        }
        if (hasHw === false) return 'not-detected'
        if (devices.some((d) => d.kind === (name === 'microphone' ? 'audioinput' : 'videoinput') && d.label)) {
          return 'granted'
        }
        return osStatus === 'not-determined' ? 'unavailable' : hasHw ? 'unavailable' : 'not-detected'
      }

      const [nextMic, nextCam] = await Promise.all([
        queryBrowserPerm('microphone', electronPerms?.micStatus, hasMicHw),
        queryBrowserPerm('camera', electronPerms?.camStatus, hasCamHw),
      ])
      setMicPerm(nextMic)
      setCamPerm(nextCam)
    } finally {
      setTimeout(() => setCheckingPerms(false), 260)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setActiveTab(initialTab)
    setPrefs(loadStudioPreferences())
    refreshStorageInfo()
    checkMediaPermissions()
    refreshGroqConfig()
    window.electronAPI
      ?.getUpdaterStatus?.()
      .then((st) => {
        if (!st) return
        setUpdaterState({
          status: st.status,
          version: st.version,
          percent: st.percent,
          error: st.error,
        })
        if (st.status === 'available' && st.version) {
          setUpdateStatusText(`RecStudio v${st.version} is available.`)
        } else if (st.status === 'downloading') {
          setUpdateStatusText(`Downloading update… ${st.percent ?? 0}%`)
        } else if (st.status === 'downloaded' && st.version) {
          setUpdateStatusText(`RecStudio v${st.version} ready to install.`)
        } else if (st.status === 'error' && st.error) {
          setUpdateStatusText(`Update check failed: ${st.error}`)
        }
      })
      .catch(() => {})
  }, [open, initialTab, refreshStorageInfo, checkMediaPermissions, refreshGroqConfig])

  useEffect(() => {
    if (!open) return
    const offStatus = window.electronAPI?.onUpdaterStatus?.((st) => {
      setUpdaterState({
        status: st.status,
        version: st.version,
        percent: st.percent,
        error: st.error,
      })
      if (st.status === 'available' && st.version) {
        setUpdateStatusText(`RecStudio v${st.version} is available.`)
      } else if (st.status === 'downloading') {
        setUpdateStatusText(`Downloading update… ${st.percent ?? 0}%`)
      } else if (st.status === 'downloaded' && st.version) {
        setUpdateStatusText(`RecStudio v${st.version} ready to install.`)
      } else if (st.status === 'not-available') {
        setUpdateStatusText(`App is up to date (v${st.currentVersion || appInfo.appVersion}).`)
      } else if (st.status === 'error' && st.error) {
        setUpdateStatusText(`Update error: ${st.error}`)
      }
    })
    return () => {
      offStatus?.()
    }
  }, [open, appInfo.appVersion])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (releaseNotesOpen) setReleaseNotesOpen(false)
        else if (versionDialogOpen) setVersionDialogOpen(false)
        else if (permHelperOpen) setPermHelperOpen(false)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, releaseNotesOpen, versionDialogOpen, permHelperOpen, onClose])

  if (!open) return null

  const updatePrefs = (patch: Partial<StudioPreferences>) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    saveStudioPreferences(next)
  }

  // General Actions
  const handleSelectTheme = async (mode: AppThemeMode) => {
    updatePrefs({ themeMode: mode })
    await window.electronAPI?.setThemeMode?.(mode)?.catch?.(() => {})
  }

  const handleToggleTaskbar = async () => {
    const next = !prefs.showInTaskbar
    updatePrefs({ showInTaskbar: next })
    await window.electronAPI?.setTaskbarVisible?.(next)?.catch?.(() => {})
  }

  const handleToggleLoginItem = async () => {
    const next = !prefs.launchAtLogin
    updatePrefs({ launchAtLogin: next })
    await window.electronAPI?.setLoginItem?.(next)?.catch?.(() => {})
  }

  const handleChangeRecordingsFolder = async () => {
    try {
      const picked = await window.electronAPI?.pickRecordingsFolder?.()
      if (picked) {
        updatePrefs({ customRecordingsDir: picked })
        await refreshStorageInfo()
      }
    } catch {
      // ignore cancelled/failed dialog
    }
  }

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true)
    try {
      const res = await window.electronAPI?.checkForUpdates?.(
        prefs.experimentalUpdates ? 'beta' : prefs.updateChannel
      )
      if (res) {
        const ver = res.currentVersion ?? appInfo.appVersion
        if (res.error) {
          setUpdateStatusText(`Update check failed: ${res.error}`)
        } else if (!res.upToDate && res.latestVersion) {
          setUpdateStatusText(`RecStudio v${res.latestVersion} is available.`)
          setUpdaterState((prev) => ({
            ...prev,
            status: prev.status === 'downloaded' ? 'downloaded' : 'available',
            version: res.latestVersion,
          }))
        } else {
          setUpdateStatusText(
            `App is up to date (v${ver}${!res.packaged ? ' · Dev mode' : prefs.experimentalUpdates ? ' · Preview' : ''}).`
          )
        }
      } else {
        setUpdateStatusText(`App is up to date (v${appInfo.appVersion}).`)
      }
    } catch {
      setUpdateStatusText(`App is up to date (v${appInfo.appVersion}).`)
    } finally {
      setCheckingUpdates(false)
    }
  }

  // Active Motion Values: mirror opened Editor project when active, otherwise global defaults
  const motionAutoAdd = activeProjectMotion ? activeProjectMotion.autoAddZooms : prefs.autoAddZooms
  const motionConnect = activeProjectMotion ? activeProjectMotion.connectZooms : prefs.connectZooms
  const motionPreset = activeProjectMotion ? activeProjectMotion.motionPreset : prefs.motionPreset

  const handleToggleAutoAddZooms = () => {
    const nextVal = !motionAutoAdd
    updatePrefs({ autoAddZooms: nextVal })
    activeProjectMotion?.onChangeMotion({ autoAddZooms: nextVal })
  }

  const handleToggleConnectZooms = () => {
    const nextVal = !motionConnect
    updatePrefs({ connectZooms: nextVal })
    activeProjectMotion?.onChangeMotion({ connectZooms: nextVal })
  }

  const handleSelectMotionPreset = (presetId: MotionPresetId) => {
    updatePrefs({ motionPreset: presetId })
    activeProjectMotion?.onChangeMotion({ motionPreset: presetId })
  }

  const handleSaveGroqSettings = async () => {
    if (!window.electronAPI?.saveGroqConfig) return
    const trimmed = groqApiKey.trim()
    const res = await window.electronAPI.saveGroqConfig({
      apiKey: trimmed,
      model: groqModel,
    })
    if (res?.ok) {
      setGroqApiKey(trimmed)
      setSavedGroqApiKey(trimmed)
      setGroqSaveStatus(trimmed ? 'Saved' : 'Cleared')
      window.dispatchEvent(new Event('recstudio:groq-config-updated'))
      setTimeout(() => setGroqSaveStatus(null), 1800)
    } else {
      setGroqSaveStatus(res?.error || 'Failed to save')
    }
  }

  const handleSelectGroqModel = async (nextModel: 'whisper-large-v3-turbo' | 'whisper-large-v3') => {
    setGroqModel(nextModel)
    try {
      await window.electronAPI?.saveGroqConfig?.({ model: nextModel })
      window.dispatchEvent(new Event('recstudio:groq-config-updated'))
    } catch {
      // ignore
    }
  }

  const navItems: Array<{ id: SettingsTabId; label: string; icon: typeof SlidersHorizontal }> = [
    { id: 'general', label: 'General', icon: SlidersHorizontal },
    { id: 'recording', label: 'Recording', icon: Video },
    { id: 'motion', label: 'Motion', icon: Activity },
    { id: 'transcription', label: 'AI Transcription', icon: Sparkles },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
    { id: 'account', label: 'Account', icon: User },
  ]

  const initials =
    prefs.profileInitials.trim().toUpperCase().slice(0, 2) ||
    prefs.profileName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') ||
    'LP'

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-5 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[860px] h-[610px] bg-[#09090B] border border-white/[0.08] rounded-2xl shadow-[0_32px_90px_rgba(0,0,0,0.9)] overflow-hidden flex text-[#F5F5F7] relative"
      >
        {/* ── Left Navigation Rail (220px) ─────────────────────────────────────────── */}
        <aside className="w-[220px] shrink-0 bg-[#09090B] border-r border-white/[0.06] flex flex-col justify-between p-4">
          <div>
            <h1 className="text-[22px] font-bold text-white tracking-[-0.025em] px-2.5 pt-1 pb-4">
              Settings
            </h1>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-[13px] font-medium transition-all ${
                      active
                        ? 'bg-[#13233B] text-[#60A5FA] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                        : 'text-[#EBEBF5]/65 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Bottom-Pinned Local Profile Pill */}
          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`w-full p-2 rounded-xl border flex items-center justify-between transition-all ${
              activeTab === 'account'
                ? 'bg-[#13233B] border-[#2580FF]/40 text-white'
                : 'bg-[#131316] border-white/[0.06] hover:border-white/[0.14] text-[#EBEBF5]/85'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-full bg-[#2580FF] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <span className="text-[12.5px] font-medium truncate">
                {prefs.profileName || 'Local profile'}
              </span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-[#EBEBF5]/40 shrink-0" strokeWidth={1.75} />
          </button>
        </aside>

        {/* ── Right Content Pane ───────────────────────────────────────────────────── */}
        <section className="flex-1 bg-[#09090B] relative overflow-y-auto px-8 py-7">
          {/* Top-Right Close (X) */}
          <button
            type="button"
            onClick={onClose}
            title="Close Settings (Esc)"
            className="absolute top-5 right-5 w-8 h-8 rounded-lg bg-[#131316] hover:bg-[#1E1E24] border border-white/[0.07] text-[#EBEBF5]/65 hover:text-white flex items-center justify-center transition-colors z-10"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>

          {/* ───────── GENERAL TAB ───────── */}
          {activeTab === 'general' && (
            <div className="max-w-[560px] space-y-6 pr-4 pb-6">
              <div>
                <h2 className="text-[19px] font-semibold text-white tracking-[-0.02em]">General</h2>
                <p className="text-[12.5px] text-[#EBEBF5]/48 mt-1">
                  Customize {appInfo.appName} appearance, desktop integration, storage locations, and
                  updates.
                </p>
              </div>

              {/* Appearance & Language Grouped Card */}
              <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                <div className="px-4 py-4 flex items-center justify-between gap-4">
                  <div className="text-[13.5px] font-medium text-white">Appearance</div>
                  <div className="flex items-center gap-3">
                    <AppearanceCard
                      mode="light"
                      label="Light"
                      selected={prefs.themeMode === 'light'}
                      onSelect={() => handleSelectTheme('light')}
                    />
                    <AppearanceCard
                      mode="dark"
                      label="Dark"
                      selected={prefs.themeMode === 'dark'}
                      onSelect={() => handleSelectTheme('dark')}
                    />
                    <AppearanceCard
                      mode="system"
                      label="System"
                      selected={prefs.themeMode === 'system'}
                      onSelect={() => handleSelectTheme('system')}
                    />
                  </div>
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-white">Language</div>
                    <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                      Choose the language used throughout the app.
                    </div>
                  </div>
                  <div className="relative flex items-center">
                    <Globe className="w-3.5 h-3.5 text-[#60A5FA] absolute left-2.5 pointer-events-none" />
                    <select
                      value={prefs.language}
                      onChange={(e) => updatePrefs({ language: e.target.value as AppLanguage })}
                      className="appearance-none bg-[#1B1B20] hover:bg-[#23232A] border border-white/[0.1] rounded-xl pl-8 pr-7 py-1.5 text-[12px] font-medium text-white focus:outline-none focus:border-[#2580FF] cursor-pointer"
                    >
                      <option value="en">English</option>
                      <option value="es">Español</option>
                      <option value="fr">Français</option>
                      <option value="de">Deutsch</option>
                    </select>
                    <span className="pointer-events-none absolute right-2.5 text-[10px] text-[#EBEBF5]/55">
                      ⌄
                    </span>
                  </div>
                </div>
              </div>

              {/* App Behavior Section */}
              <div className="space-y-2.5">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45 px-0.5">
                  App behavior
                </div>
                <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div className="text-[13.5px] font-medium text-white">
                      Show app in the taskbar
                    </div>
                    <AppleBlueSwitch
                      ariaLabel="Show app in the taskbar"
                      checked={prefs.showInTaskbar}
                      onToggle={handleToggleTaskbar}
                    />
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-white">
                        Hide from taskbar while recording
                      </div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        Recording controls stay available in the system tray and on screen.
                      </div>
                    </div>
                    <AppleBlueSwitch
                      ariaLabel="Hide from taskbar while recording"
                      checked={prefs.hideFromTaskbarWhileRecording}
                      onToggle={() =>
                        updatePrefs({
                          hideFromTaskbarWhileRecording: !prefs.hideFromTaskbarWhileRecording,
                        })
                      }
                    />
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-white">Launch at login</div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        Open automatically when you sign in to your computer.
                      </div>
                    </div>
                    <AppleBlueSwitch
                      ariaLabel="Launch at login"
                      checked={prefs.launchAtLogin}
                      onToggle={handleToggleLoginItem}
                    />
                  </div>
                </div>
              </div>

              {/* Storage Section */}
              <div className="space-y-2.5">
                <div>
                  <div className="text-[12px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45 px-0.5">
                    Storage
                  </div>
                  <p className="text-[11.5px] text-[#EBEBF5]/46 mt-0.5 px-0.5">
                    Changing this location affects future recordings. Existing files stay in their
                    current folders.
                  </p>
                </div>

                <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-medium text-white">
                          Recordings folder
                        </span>
                        <InfoTooltipBadge text="Destination folder where newly captured video, webcam, and event telemetry files are saved." />
                      </div>
                      <div className="text-[11px] font-mono text-[#EBEBF5]/48 mt-1 truncate">
                        {appInfo.recordingsDir}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => window.electronAPI?.openFolder?.(appInfo.recordingsDir)}
                        className="px-3 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] border border-white/[0.08] text-[11.5px] font-medium text-[#EBEBF5]/90 transition-colors"
                      >
                        Open folder
                      </button>
                      <button
                        type="button"
                        onClick={handleChangeRecordingsFolder}
                        className="px-3 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] border border-white/[0.08] text-[11.5px] font-medium text-white transition-colors"
                      >
                        Change folder
                      </button>
                    </div>
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-medium text-white">
                          Projects folder
                        </span>
                        <InfoTooltipBadge text="Contains rendered MP4 exports and companion project state files." />
                      </div>
                      <div className="text-[11px] font-mono text-[#EBEBF5]/48 mt-1 truncate">
                        {appInfo.projectsDir}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.openFolder?.(appInfo.projectsDir)}
                      className="px-3 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] border border-white/[0.08] text-[11.5px] font-medium text-[#EBEBF5]/90 transition-colors shrink-0"
                    >
                      Open folder
                    </button>
                  </div>
                </div>
              </div>

              {/* Updates Section */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 px-0.5">
                  <span className="text-[12px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45">
                    Updates
                  </span>
                  <InfoTooltipBadge
                    text={`${appInfo.appName} keeps builds verified locally with optional background checks and release channel control.`}
                  />
                </div>

                <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-white">
                        Installed version{' '}
                        <span className="font-mono text-[#EBEBF5]/70 ml-1">
                          v{appInfo.appVersion}
                        </span>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 text-[11.5px] mt-0.5 ${
                          updaterState.status === 'error'
                            ? 'text-[#FF453A]'
                            : updaterState.status === 'available' || updaterState.status === 'downloading'
                            ? 'text-[#60A5FA]'
                            : 'text-[#30D158]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{updateStatusText}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {updaterState.status === 'available' && (
                        <button
                          type="button"
                          onClick={() => window.electronAPI?.downloadUpdate?.()}
                          className="px-2.5 py-1.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-[11px] font-semibold text-white transition-colors"
                        >
                          Download
                        </button>
                      )}
                      {updaterState.status === 'downloaded' && (
                        <button
                          type="button"
                          onClick={() => window.electronAPI?.installUpdate?.()}
                          className="px-2.5 py-1.5 rounded-lg bg-[#30D158] hover:bg-[#34D85E] text-[11px] font-semibold text-[#051B0B] transition-colors"
                        >
                          Restart &amp; Update
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setVersionDialogOpen(true)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] border border-white/[0.08] text-[11px] font-medium text-[#EBEBF5]/85 transition-colors"
                      >
                        Change version
                      </button>
                      <button
                        type="button"
                        onClick={handleCheckUpdates}
                        disabled={checkingUpdates || updaterState.status === 'downloading'}
                        className="px-2.5 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] disabled:opacity-60 border border-white/[0.08] text-[11px] font-medium text-white flex items-center gap-1.5 transition-colors"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${checkingUpdates ? 'animate-spin' : ''}`}
                        />
                        <span>{checkingUpdates ? 'Checking…' : 'Check for Updates'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReleaseNotesOpen(true)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] border border-white/[0.08] text-[11px] font-medium text-[#60A5FA] transition-colors"
                      >
                        Release notes
                      </button>
                    </div>
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-white">
                        Automatically download updates
                      </div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        Download new updates in the background. You choose when to restart.
                      </div>
                    </div>
                    <AppleBlueSwitch
                      ariaLabel="Automatically download updates"
                      checked={prefs.autoDownloadUpdates}
                      onToggle={() =>
                        updatePrefs({ autoDownloadUpdates: !prefs.autoDownloadUpdates })
                      }
                    />
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-white">
                        Experimental updates
                      </div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        Receive preview builds before general release. They may be unstable.
                      </div>
                    </div>
                    <AppleBlueSwitch
                      ariaLabel="Experimental updates"
                      checked={prefs.experimentalUpdates}
                      onToggle={() =>
                        updatePrefs({
                          experimentalUpdates: !prefs.experimentalUpdates,
                          updateChannel: !prefs.experimentalUpdates ? 'beta' : 'stable',
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ───────── RECORDING TAB ───────── */}
          {activeTab === 'recording' && (
            <div className="max-w-[560px] space-y-6 pr-4 pb-6">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[19px] font-semibold text-white tracking-[-0.02em]">
                    Recording
                  </h2>
                  <InfoTooltipBadge
                    text={`Manage device capture permissions, control visibility during capture, and ${appInfo.appName} recorder defaults.`}
                  />
                </div>
              </div>

              {/* Permissions Section */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-[14px] font-semibold text-white">Permissions</div>
                    <div className="text-[12px] text-[#EBEBF5]/52 mt-0.5">
                      Manage access to your screen, microphone and camera.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={checkMediaPermissions}
                    disabled={checkingPerms}
                    className="px-3 py-1.5 rounded-lg bg-[#1D1D22] hover:bg-[#27272E] disabled:opacity-60 border border-white/[0.08] text-[11.5px] font-medium text-white flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingPerms ? 'animate-spin' : ''}`} />
                    <span>{checkingPerms ? 'Checking…' : 'Check again'}</span>
                  </button>
                </div>

                <p className="text-[11.5px] text-[#EBEBF5]/45 leading-relaxed">
                  Choose what to capture when you start a recording. Device access is managed by
                  your operating system.
                </p>

                <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-white/[0.05] flex items-center justify-center text-[#EBEBF5]/75">
                        <Mic className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-medium text-white">Microphone</span>
                        <InfoTooltipBadge text="Required for capturing voiceover audio and generating Audio Captions." />
                      </div>
                    </div>
                    <PermissionBadge status={micPerm} />
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-white/[0.05] flex items-center justify-center text-[#EBEBF5]/75">
                        <Camera className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-medium text-white">Camera</span>
                        <InfoTooltipBadge text="Required for picture-in-picture webcam bubble overlays and Mobile Studio layouts." />
                      </div>
                    </div>
                    <PermissionBadge status={camPerm} />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPermHelperOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-[#1D1D22] hover:bg-[#27272E] border border-white/[0.08] text-[12px] font-medium text-white flex items-center gap-2 transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span>Review permission setup</span>
                </button>
              </div>

              {/* Hide Recording Controls Card */}
              <div className="bg-[#131316] border border-white/[0.06] rounded-2xl px-4 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13.5px] font-medium text-white">
                    Hide recording controls from captured video
                  </div>
                  <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5 leading-relaxed">
                    While recording, the controls stay visible on your desktop and are hidden from
                    the video. They may also disappear from screen sharing and remote desktop apps.
                  </div>
                </div>
                <AppleBlueSwitch
                  ariaLabel="Hide recording controls from captured video"
                  checked={prefs.hideRecordingControls}
                  onToggle={() =>
                    updatePrefs({ hideRecordingControls: !prefs.hideRecordingControls })
                  }
                />
              </div>

              {/* Capture Engine & Defaults Card */}
              <div className="space-y-2.5">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45 px-0.5">
                  Capture defaults
                </div>
                <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-white">Default Countdown</div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        Applied automatically to the Floating Dock timer.
                      </div>
                    </div>
                    <div className="apple-segmented flex items-center gap-0.5">
                      {([0, 3, 5] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => updatePrefs({ defaultCountdown: sec })}
                          className={`px-2.5 py-1 rounded-[6px] text-[11px] font-mono transition-all ${
                            prefs.defaultCountdown === sec
                              ? 'apple-segmented-active'
                              : 'text-[#EBEBF5]/55 hover:text-white'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-medium text-white">
                          Cursor-Free Capture (FFmpeg)
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                            prefs.preferFfmpegCapture
                              ? 'bg-[#30D158]/15 text-[#30D158] border border-[#30D158]/30'
                              : 'bg-white/[0.06] text-[#EBEBF5]/50'
                          }`}
                        >
                          -draw_mouse 0
                        </span>
                      </div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        Excludes native OS cursor from raw capture to eliminate double cursors.
                      </div>
                    </div>
                    <AppleBlueSwitch
                      ariaLabel="Cursor-Free Capture (FFmpeg)"
                      checked={prefs.preferFfmpegCapture}
                      onToggle={() =>
                        updatePrefs({ preferFfmpegCapture: !prefs.preferFfmpegCapture })
                      }
                    />
                  </div>

                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-white">
                        Capture Frame Rate
                      </div>
                      <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                        FFmpeg grabber frame rate (30 FPS or 60 FPS).
                      </div>
                    </div>
                    <div className="apple-segmented flex items-center gap-0.5">
                      {([30, 60] as const).map((fps) => (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => updatePrefs({ captureFps: fps })}
                          className={`px-2.5 py-1 rounded-[6px] text-[11px] font-mono transition-all ${
                            prefs.captureFps === fps
                              ? 'apple-segmented-active'
                              : 'text-[#EBEBF5]/55 hover:text-white'
                          }`}
                        >
                          {fps} FPS
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ───────── MOTION TAB ───────── */}
          {activeTab === 'motion' && (
            <div className="max-w-[540px] space-y-5 pr-4 pb-6">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[19px] font-semibold text-white tracking-[-0.02em]">
                    Motion
                  </h2>
                  <InfoTooltipBadge text="Motion presets configure click zoom timing, easing curves, cursor size, hover dampening, and click bounce together." />
                </div>
                <p className="text-[12.5px] text-[#EBEBF5]/50 mt-1 leading-relaxed">
                  Changes affect this project and are remembered for new projects. Saved projects keep
                  their own settings.
                </p>
              </div>

              <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-white">
                      Automatically add zooms
                    </div>
                    <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                      Add zooms on new recordings. Turning this off won&apos;t remove existing zooms.
                    </div>
                  </div>
                  <AppleBlueSwitch
                    ariaLabel="Automatically add zooms"
                    checked={motionAutoAdd}
                    onToggle={handleToggleAutoAddZooms}
                  />
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-white">Connect Zooms</div>
                    <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                      Smooth consecutive zoom regions into a continuous camera move.
                    </div>
                  </div>
                  <AppleBlueSwitch
                    ariaLabel="Connect Zooms"
                    checked={motionConnect}
                    onToggle={handleToggleConnectZooms}
                  />
                </div>
              </div>

              <p className="text-[11.5px] text-[#EBEBF5]/42 leading-relaxed px-0.5">
                Applying a preset replaces zoom timing, cursor size, smoothing and click bounce.
                Preview each movement below.
              </p>

              <div className="space-y-2.5">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45 px-0.5">
                  Presets
                </div>

                {(['focused', 'cinematic'] as MotionPresetId[]).map((presetId) => {
                  const cfg = MOTION_PRESET_CONFIGS[presetId]
                  const selected = motionPreset === presetId
                  return (
                    <div
                      key={presetId}
                      role="radio"
                      aria-checked={selected}
                      tabIndex={0}
                      onClick={() => handleSelectMotionPreset(presetId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleSelectMotionPreset(presetId)
                        }
                      }}
                      className={`bg-[#131316] border rounded-2xl p-4 cursor-pointer transition-all flex items-center justify-between gap-4 ${
                        selected
                          ? 'border-[#2580FF] ring-1 ring-[#2580FF]/40 bg-[#131A26]'
                          : 'border-white/[0.07] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? 'bg-[#2580FF] border-[#2580FF]'
                              : 'bg-transparent border-white/25'
                          }`}
                        >
                          {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-semibold text-white">{cfg.name}</div>
                          <div className="text-[11.5px] text-[#EBEBF5]/52 mt-0.5 leading-snug">
                            {cfg.description}
                          </div>
                        </div>
                      </div>

                      <PresetMiniPreview preset={presetId} />
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* ───────── AI TRANSCRIPTION (GROQ) TAB ───────── */}
          {activeTab === 'transcription' && (
            <div className="max-w-[560px] space-y-6 pr-4 pb-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-[19px] font-semibold text-white tracking-[-0.02em]">
                      AI Transcription (Groq)
                    </h2>
                    {savedGroqApiKey ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#30D158]/15 text-[#30D158] border border-[#30D158]/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#30D158]" />
                        Connected
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.06] text-[#EBEBF5]/55 border border-white/[0.08]">
                        Not set
                      </span>
                    )}
                  </div>
                  <p className="text-[12.5px] text-[#EBEBF5]/50 mt-1 leading-relaxed">
                    Configure your Groq Whisper API key once to enable synced captions and fast
                    transcription for recordings and pre-made videos.
                  </p>
                </div>
              </div>

              {/* Groq API Key Card */}
              <div className="bg-[#131316] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#22D3EE]" />
                    <span className="text-[13.5px] font-medium text-white">Groq API Key</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      window.electronAPI?.openExternalUrl?.('https://console.groq.com/keys')
                    }
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#60A5FA] hover:text-[#93C5FD] transition-colors"
                  >
                    <span>Get key at console.groq.com/keys</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showGroqKey ? 'text' : 'password'}
                      value={groqApiKey}
                      onChange={(e) => setGroqApiKey(e.target.value)}
                      placeholder="gsk_..."
                      spellCheck={false}
                      autoComplete="off"
                      className="w-full bg-[#09090B] border border-white/[0.1] rounded-xl pl-3 pr-9 py-2 text-[12.5px] font-mono text-white placeholder:text-[#EBEBF5]/35 focus:outline-none focus:border-[#2580FF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGroqKey((v) => !v)}
                      title={showGroqKey ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#EBEBF5]/45 hover:text-white p-0.5"
                    >
                      {showGroqKey ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveGroqSettings}
                    className="px-4 py-2 rounded-xl bg-[#2580FF] hover:bg-[#3A8EFF] text-white text-[12.5px] font-semibold shrink-0 transition-colors"
                  >
                    {groqSaveStatus || 'Save'}
                  </button>
                </div>

                <p className="text-[11px] text-[#EBEBF5]/45">
                  Stored locally in your RecStudio settings file and never shared anywhere except
                  official Groq Whisper API requests.
                </p>
              </div>

              {/* Default Whisper Model Selector */}
              <div className="space-y-2.5">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-[#EBEBF5]/45 px-0.5">
                  Default Whisper Model
                </div>
                <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                  {(
                    [
                      {
                        id: 'whisper-large-v3-turbo',
                        title: 'Whisper Large v3 Turbo (Fast)',
                        desc: 'Ultra-low latency transcription ideal for quick captions and long videos.',
                      },
                      {
                        id: 'whisper-large-v3',
                        title: 'Whisper Large v3 (Best Accuracy)',
                        desc: 'Highest accuracy for multilingual speech, Roman Urdu, Urdu, Hindi, and accents.',
                      },
                    ] as const
                  ).map((item) => {
                    const selected = groqModel === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectGroqModel(item.id)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.02] transition-colors"
                      >
                        <div>
                          <div className="text-[13.5px] font-medium text-white flex items-center gap-2">
                            <span>{item.title}</span>
                          </div>
                          <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">{item.desc}</div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'border-[#2580FF] bg-[#2580FF]/20'
                              : 'border-white/20 bg-transparent'
                          }`}
                        >
                          {selected && <span className="w-2 h-2 rounded-full bg-[#2580FF]" />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ───────── SHORTCUTS TAB ───────── */}
          {activeTab === 'shortcuts' && (
            <div className="max-w-[540px] space-y-5 pr-4 pb-6">
              <div>
                <h2 className="text-[19px] font-semibold text-white tracking-[-0.02em]">
                  Shortcuts
                </h2>
                <p className="text-[12.5px] text-[#EBEBF5]/50 mt-1">
                  Global capture hotkeys and Studio Editor keyboard shortcuts.
                </p>
              </div>

              <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                {[
                  { keys: 'Ctrl + Shift + R', label: 'Start / Stop Recording', sub: 'Global desktop hotkey' },
                  { keys: 'Ctrl + D', label: 'Live Screen Annotation', sub: 'Toggle transparent drawing toolkit while recording' },
                  { keys: 'M', label: 'Drop Highlight Marker', sub: 'Bookmark an important moment during capture' },
                  { keys: 'Ctrl + K', label: 'Command Palette', sub: 'Quick actions in Library & Studio Editor' },
                  { keys: 'Space', label: 'Play / Pause Canvas', sub: 'Toggle Studio timeline playback' },
                  { keys: 'S', label: 'Split Clip', sub: 'Split track at current playhead position' },
                  { keys: 'Ctrl + Z', label: 'Undo', sub: 'Step backward through editor history' },
                  { keys: 'Ctrl + Y', label: 'Redo', sub: 'Re-apply undone edit (Ctrl+Shift+Z also works)' },
                  { keys: 'Shift + Drag', label: 'Select Timeline Range', sub: 'Mark region for speed ramp or cut' },
                ].map((item) => (
                  <div
                    key={item.keys}
                    className="px-4 py-2.5 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-[13px] font-medium text-white">{item.label}</div>
                      <div className="text-[11px] text-[#EBEBF5]/45">{item.sub}</div>
                    </div>
                    <kbd className="font-mono text-[11px] px-2 py-1 rounded-lg bg-[#09090B] border border-white/[0.1] text-[#EBEBF5]/90 shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ───────── ACCOUNT TAB (LOCAL PROFILE) ───────── */}
          {activeTab === 'account' && (
            <div className="max-w-[540px] space-y-5 pr-4 pb-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-[19px] font-semibold text-white tracking-[-0.02em]">
                    Local Profile
                  </h2>
                  <p className="text-[12.5px] text-[#EBEBF5]/50 mt-1">
                    Stored 100% locally on your machine—no login, cloud sync, or account required.
                  </p>
                </div>
                <div className="w-11 h-11 rounded-full bg-[#2580FF] text-white text-[15px] font-bold flex items-center justify-center shrink-0 shadow-[0_4px_16px_rgba(37,128,255,0.4)]">
                  {initials}
                </div>
              </div>

              <div className="bg-[#131316] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-white">Creator Display Name</div>
                    <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                      Shown in the Settings profile badge.
                    </div>
                  </div>
                  <input
                    type="text"
                    value={prefs.profileName}
                    maxLength={40}
                    onChange={(e) => updatePrefs({ profileName: e.target.value })}
                    placeholder="Local profile"
                    className="w-48 bg-[#09090B] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12.5px] text-white focus:outline-none focus:border-[#2580FF]"
                  />
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-white">Avatar Initials</div>
                    <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                      1–2 letters displayed in the circular blue badge.
                    </div>
                  </div>
                  <input
                    type="text"
                    value={prefs.profileInitials}
                    maxLength={2}
                    onChange={(e) =>
                      updatePrefs({ profileInitials: e.target.value.toUpperCase().slice(0, 2) })
                    }
                    placeholder="LP"
                    className="w-20 text-center font-mono font-semibold uppercase bg-[#09090B] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12.5px] text-white focus:outline-none focus:border-[#2580FF]"
                  />
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-white">Default Creator @Handle</div>
                    <div className="text-[11.5px] text-[#EBEBF5]/48 mt-0.5">
                      Used as default watermark &amp; Mobile template handle tag for new projects.
                    </div>
                  </div>
                  <input
                    type="text"
                    value={prefs.defaultHandle}
                    maxLength={32}
                    onChange={(e) => updatePrefs({ defaultHandle: e.target.value })}
                    placeholder={APP_HANDLE}
                    className="w-48 font-mono bg-[#09090B] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12.5px] text-white focus:outline-none focus:border-[#2580FF]"
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* ── Nested Helper Modals (Permissions Setup, Release Notes, Change Version) ── */}
        {permHelperOpen && (
          <div
            onClick={() => setPermHelperOpen(false)}
            className="absolute inset-0 z-20 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#131316] border border-white/[0.1] rounded-2xl p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#60A5FA]" />
                  <h3 className="text-[14px] font-semibold text-white">Permission Setup Guide</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPermHelperOpen(false)}
                  className="text-[#EBEBF5]/55 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-[12px] text-[#EBEBF5]/60 leading-relaxed">
                If your Microphone or Camera shows <strong>Denied</strong> or{' '}
                <strong>Unavailable</strong>, enable desktop app access in Windows Privacy Settings
                and click <strong>Re-check</strong>.
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => window.electronAPI?.openSystemPrivacy?.('microphone')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#1C1C22] hover:bg-[#25252E] border border-white/[0.08] flex items-center justify-between text-[12.5px] font-medium text-white"
                >
                  <span className="flex items-center gap-2">
                    <Mic className="w-3.5 h-3.5 text-[#60A5FA]" />
                    Open Microphone Privacy Settings
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#EBEBF5]/45" />
                </button>
                <button
                  type="button"
                  onClick={() => window.electronAPI?.openSystemPrivacy?.('camera')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#1C1C22] hover:bg-[#25252E] border border-white/[0.08] flex items-center justify-between text-[12.5px] font-medium text-white"
                >
                  <span className="flex items-center gap-2">
                    <Camera className="w-3.5 h-3.5 text-[#60A5FA]" />
                    Open Camera Privacy Settings
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#EBEBF5]/45" />
                </button>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={checkMediaPermissions}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-[12px] font-medium text-white"
                >
                  Re-check Permissions
                </button>
              </div>
            </div>
          </div>
        )}

        {releaseNotesOpen && (
          <div
            onClick={() => setReleaseNotesOpen(false)}
            className="absolute inset-0 z-20 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#131316] border border-white/[0.1] rounded-2xl p-5 space-y-3.5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#60A5FA]" />
                  <h3 className="text-[14px] font-semibold text-white">
                    {appInfo.appName} v{appInfo.appVersion} Release Notes
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setReleaseNotesOpen(false)}
                  className="text-[#EBEBF5]/55 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ul className="space-y-2 text-[12px] text-[#EBEBF5]/75 list-disc pl-4 leading-relaxed">
                <li>
                  <strong>Cursor-Free Windows Capture:</strong> Native FFmpeg{' '}
                  <code>-draw_mouse 0</code> eliminates double-cursor artifacts cleanly.
                </li>
                <li>
                  <strong>Motion Presets &amp; Connect Zooms:</strong> Switch between{' '}
                  <em>Focused</em> and <em>Cinematic</em> motion curves with continuous zoom bridges.
                </li>
                <li>
                  <strong>Mobile 9:16 Studio:</strong> Default <em>Clean Studio</em> blurred-backdrop
                  dynamic expanding card + 5 viral templates &amp; Whisper/Speech captions.
                </li>
                <li>
                  <strong>Live Screen Annotations:</strong> Transparent <code>Ctrl+D</code> drawing
                  toolkit recorded as editable timeline pills.
                </li>
              </ul>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setReleaseNotesOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-[12px] font-medium text-white"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {versionDialogOpen && (
          <div
            onClick={() => setVersionDialogOpen(false)}
            className="absolute inset-0 z-20 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-[#131316] border border-white/[0.1] rounded-2xl p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold text-white">Release Channel</h3>
                <button
                  type="button"
                  onClick={() => setVersionDialogOpen(false)}
                  className="text-[#EBEBF5]/55 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2">
                {(['stable', 'beta'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() =>
                      updatePrefs({
                        updateChannel: ch,
                        experimentalUpdates: ch === 'beta',
                      })
                    }
                    className={`w-full p-3 rounded-xl border text-left transition-all ${
                      prefs.updateChannel === ch
                        ? 'bg-[#131A26] border-[#2580FF] text-white'
                        : 'bg-[#09090B] border-white/[0.08] text-[#EBEBF5]/70'
                    }`}
                  >
                    <div className="text-[12.5px] font-semibold capitalize">{ch} Channel</div>
                    <div className="text-[11px] text-[#EBEBF5]/48 mt-0.5">
                      {ch === 'stable'
                        ? `Current production build (${appInfo.appVersion})`
                        : 'Early access builds and experimental camera features'}
                    </div>
                  </button>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setVersionDialogOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2580FF] hover:bg-[#3A8EFF] text-[12px] font-medium text-white"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
