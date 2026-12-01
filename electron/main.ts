import {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  shell,
  screen,
  protocol,
  Tray,
  Menu,
  globalShortcut,
  nativeImage,
  nativeTheme,
  systemPreferences,
  dialog,
  session,
} from 'electron'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { Readable } from 'stream'
import { spawn, ChildProcess } from 'child_process'
import { autoUpdater } from 'electron-updater'
import { APP_NAME, APP_ID, LEGACY_APP_NAMES } from './brand'
export { APP_NAME, APP_ID }

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

// Set Windows App Identity & AppUserModelID before userData/single-instance resolution
app.setName(APP_NAME)
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID)
}

function writeCrashLog(kind: string, err: unknown): void {
  try {
    const logDir = app.isReady() ? app.getPath('userData') : os.tmpdir()
    const logPath = path.join(logDir, 'crash.log')
    const detail = err instanceof Error ? (err.stack || err.message) : String(err)
    const entry = `[${new Date().toISOString()}] [${kind}] ${detail}\n`
    fs.mkdirSync(path.dirname(logPath), { recursive: true })
    fs.appendFileSync(logPath, entry, 'utf-8')
  } catch {
    // ignore crash logger failures
  }
}

process.on('uncaughtException', (err) => {
  writeCrashLog('uncaughtException', err)
})

process.on('unhandledRejection', (reason) => {
  writeCrashLog('unhandledRejection', reason)
})

function safeSend(win: BrowserWindow | null | undefined, channel: string, ...args: unknown[]): boolean {
  try {
    if (!win || win.isDestroyed()) return false
    const wc = win.webContents
    if (!wc || wc.isDestroyed()) return false
    wc.send(channel, ...args)
    return true
  } catch (err) {
    writeCrashLog(`safeSend:${channel}`, err)
    return false
  }
}

// Enforce Windows single-instance lock so launching the .exe twice focuses the existing instance
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

// Central registry of every spawned child process (FFmpeg, PowerShell, Whisper) to prevent zombie processes
const activeChildProcesses = new Set<ChildProcess>()

function attachProcessStreamGuards(proc: ChildProcess | null | undefined): void {
  if (!proc) return
  try { proc.on('error', () => {}) } catch { /* ignore */ }
  try { proc.stdin?.on('error', () => {}) } catch { /* ignore */ }
  try { proc.stdout?.on('error', () => {}) } catch { /* ignore */ }
  try { proc.stderr?.on('error', () => {}) } catch { /* ignore */ }
}

function trackChildProcess(proc: ChildProcess | null | undefined): void {
  if (!proc) return
  attachProcessStreamGuards(proc)
  activeChildProcesses.add(proc)
  const detach = () => {
    activeChildProcesses.delete(proc)
  }
  proc.once('close', detach)
  proc.once('exit', detach)
  proc.once('error', detach)
}

function terminateChildProcess(proc: ChildProcess | null | undefined, hard = false): void {
  if (!proc) return
  const pid = proc.pid
  if (proc.exitCode === null) {
    try {
      proc.kill(hard ? 'SIGKILL' : 'SIGTERM')
    } catch {
      // ignore
    }
    if (process.platform === 'win32' && pid && (hard || proc.exitCode === null)) {
      try {
        const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        })
        killer.unref()
      } catch {
        // ignore
      }
    }
  }
  activeChildProcesses.delete(proc)
}

function killAllChildProcesses(): void {
  for (const proc of Array.from(activeChildProcesses)) {
    terminateChildProcess(proc, true)
  }
  activeChildProcesses.clear()
}

function cleanupStaleTempArtifacts(): void {
  try {
    const tmpRoot = os.tmpdir()
    const cutoff = Date.now() - 2 * 60 * 60 * 1000
    for (const entry of fs.readdirSync(tmpRoot, { withFileTypes: true })) {
      if (!entry.name.startsWith('recstudio_asr_') && !entry.name.startsWith('recodely_asr_')) continue
      const fullPath = path.join(tmpRoot, entry.name)
      try {
        const st = fs.statSync(fullPath)
        if ((st.mtimeMs || st.birthtimeMs) < cutoff) {
          fs.rmSync(fullPath, { recursive: true, force: true })
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

// Register custom local-media:// protocol with streaming & Range support
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'local-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
])

let mainWindow: BrowserWindow | null = null
let dockWindow: BrowserWindow | null = null
let pickerWindow: BrowserWindow | null = null
let hudWindow: BrowserWindow | null = null
let teleprompterWindow: BrowserWindow | null = null
let annotateWindow: BrowserWindow | null = null
let isAnnotating = false
let tray: Tray | null = null
let isRecordingActive = false
let isStoppingRecording = false
let isQuitting = false
let isRecordingPaused = false
let pauseStartedAt = 0
let totalPausedMs = 0
let mouseTracker: ChildProcess | null = null
let mousePollTimer: ReturnType<typeof setInterval> | null = null
let mouseEvents: Array<{
  type: string
  x?: number
  y?: number
  normX?: number
  normY?: number
  keys?: string
  delta?: number
  action?: string
  ts: number
}> = []
interface LiveAnnotationEntry {
  id: string
  tool: 'pen' | 'highlighter' | 'circle' | 'arrow' | 'box' | 'step'
  color: string
  strokeWidth: number
  startTime: number
  endTime: number | null
  mode: 'fade' | 'hold'
  points?: Array<{ normX: number; normY: number }>
  normX: number
  normY: number
  normW: number
  normH: number
  tailNormX?: number
  tailNormY?: number
  stepNumber?: number
}
let liveAnnotations: LiveAnnotationEntry[] = []
let isFullCamActive = false
let fullCamOpenStartMs: number | null = null
let recordedFullCamSegments: Array<{ id: string; startTime: number; endTime: number }> = []
let recordingStartTime = 0
let recordingStartTimeMs = 0
let pendingDisplayCaptureSourceId: string | null = null
let pendingDisplayCaptureAudio = false
let activeCaptureMeta: {
  physRect: { x: number; y: number; w: number; h: number }
  cropRect?: { normX: number; normY: number; normW: number; normH: number } | null
  nativeCursorHidden: boolean
} = {
  physRect: { x: 0, y: 0, w: 1920, h: 1080 },
  cropRect: null,
  nativeCursorHidden: true,
}

interface FfmpegCaptureSession {
  active: boolean
  outputDir: string
  stamp: string
  capRect: { x: number; y: number; w: number; h: number }
  captureFps: 30 | 60
  segments: string[]
  currentProc: ChildProcess | null
  currentSegPath: string | null
  segIndex: number
}
let ffmpegCapture: FfmpegCaptureSession | null = null

function getAppSettingsFilePath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

function readAppSettingsSync(): Record<string, unknown> | null {
  try {
    const file = getAppSettingsFilePath()
    if (!fs.existsSync(file)) return null
    const raw = fs.readFileSync(file, 'utf-8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function resolvePreferredExportDir(videoPath?: string): string {
  const cfg = readAppSettingsSync()
  const saved = typeof cfg?.exportOutputDir === 'string' ? cfg.exportOutputDir.trim() : ''
  if (saved) return path.resolve(saved)
  if (typeof videoPath === 'string' && videoPath.trim().length > 0) {
    return path.resolve(path.join(path.dirname(videoPath), 'exports'))
  }
  try {
    return path.resolve(path.join(getDefaultRecordingsDir(), 'exports'))
  } catch {
    return path.resolve(path.join(app.getPath('videos'), APP_NAME, 'exports'))
  }
}

function savePreferredExportDir(dirPath: string): void {
  const trimmed = dirPath.trim()
  if (!trimmed) return
  try {
    const file = getAppSettingsFilePath()
    const existing = readAppSettingsSync() ?? {}
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
      file,
      JSON.stringify({ ...existing, exportOutputDir: trimmed }, null, 2),
      'utf-8'
    )
  } catch (err) {
    console.warn('[Settings] Failed to persist exportOutputDir:', err)
  }
}

function getFallbackRecordingsDir(): string {
  return isDev
    ? path.join(process.cwd(), 'recordings')
    : path.join(app.getPath('videos'), APP_NAME, 'recordings')
}

function getLegacyFallbackRecordingsDirs(): string[] {
  const dirs: string[] = []
  try {
    const videosDir = app.getPath('videos')
    dirs.push(
      path.join(videosDir, 'Recodely', 'recordings'),
      path.join(videosDir, 'Recordly', 'recordings'),
      path.join(videosDir, 'My Recodely', 'recordings')
    )
    const appDataRoot = app.getPath('appData')
    for (const legacyName of ['my-recodely', 'Recordly', 'Recodely', 'My Recodely']) {
      dirs.push(path.join(appDataRoot, legacyName, 'recordings'))
    }
  } catch {
    // ignore path lookup errors
  }
  const workspaceRec = path.join(process.cwd(), 'recordings')
  if (fs.existsSync(workspaceRec)) {
    dirs.push(workspaceRec)
  }
  return dirs
}

function copyDirNonDestructive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return
  fs.mkdirSync(destDir, { recursive: true })
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name)
    const destPath = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      copyDirNonDestructive(srcPath, destPath)
    } else if (entry.isFile() && !fs.existsSync(destPath)) {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

function migrateLegacyUserDataOnce(): void {
  try {
    const currentUserData = path.resolve(app.getPath('userData'))
    const newDirExists = fs.existsSync(currentUserData)
    const appDataRoot = app.getPath('appData')
    const currentSettings = path.join(currentUserData, 'settings.json')
    const currentLoopsDir = path.join(currentUserData, 'studio-loops')

    // Skip migration only if new %AppData%/RecStudio already exists with settings.json
    if (newDirExists && fs.existsSync(currentSettings)) {
      return
    }

    const legacyRoots: string[] = [
      ...['my-recodely', 'Recordly', 'Recodely', 'My Recodely'].map((n) =>
        path.resolve(path.join(appDataRoot, n))
      ),
      path.resolve(process.cwd()),
    ]

    for (const legacyDir of legacyRoots) {
      if (legacyDir.toLowerCase() === currentUserData.toLowerCase()) continue
      if (!fs.existsSync(legacyDir)) continue

      const legacySettings = path.join(legacyDir, 'settings.json')
      if (!fs.existsSync(currentSettings) && fs.existsSync(legacySettings)) {
        fs.mkdirSync(currentUserData, { recursive: true })
        fs.copyFileSync(legacySettings, currentSettings)
      }

      const legacyLoopsDir = path.join(legacyDir, 'studio-loops')
      if (fs.existsSync(legacyLoopsDir)) {
        copyDirNonDestructive(legacyLoopsDir, currentLoopsDir)
      }

      // Preserve packaged Chromium localStorage/sessionStorage non-destructively when %AppData%/RecStudio is fresh
      if (!newDirExists && legacyDir !== path.resolve(process.cwd())) {
        for (const storageFolder of ['Local Storage', 'Session Storage']) {
          const srcStorage = path.join(legacyDir, storageFolder)
          const destStorage = path.join(currentUserData, storageFolder)
          if (fs.existsSync(srcStorage) && !fs.existsSync(destStorage)) {
            copyDirNonDestructive(srcStorage, destStorage)
          }
        }
      }
    }
  } catch (err) {
    console.warn(`[${APP_NAME}] Non-fatal legacy userData migration warning:`, err)
  }
}

// Run non-destructive legacy migration BEFORE Chromium touches %AppData%/RecStudio
migrateLegacyUserDataOnce()

function getDefaultRecordingsDir(): string {
  const saved = readAppSettingsSync()
  const customDir =
    typeof saved?.customRecordingsDir === 'string' ? saved.customRecordingsDir.trim() : ''
  if (customDir) return customDir
  return getFallbackRecordingsDir()
}

function shouldHideControlsFromCapture(): boolean {
  const saved = readAppSettingsSync()
  return saved?.hideRecordingControls !== false
}

function resolveThemePair(rawMode: unknown): { mode: 'light' | 'dark' | 'system'; resolved: 'light' | 'dark' } {
  const mode = rawMode === 'light' || rawMode === 'system' || rawMode === 'dark' ? rawMode : 'dark'
  const resolved =
    mode === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : mode
  return { mode, resolved }
}

function broadcastThemeState(rawMode: unknown) {
  try {
    const payload = resolveThemePair(rawMode)
    for (const win of BrowserWindow.getAllWindows()) {
      safeSend(win, 'theme:changed', payload)
    }
  } catch {
    // ignore
  }
}

function applyAppBehaviorSettings(prefs?: Record<string, unknown> | null) {
  const cfg = prefs ?? readAppSettingsSync() ?? {}
  try {
    const theme = cfg.themeMode
    const validTheme =
      theme === 'light' || theme === 'system' || theme === 'dark' ? theme : 'dark'
    nativeTheme.themeSource = validTheme
    broadcastThemeState(validTheme)
  } catch {
    // ignore
  }
  try {
    const hideWhileRec =
      isRecordingActive && cfg.hideFromTaskbarWhileRecording !== false
    const skip = cfg.showInTaskbar === false || hideWhileRec
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setSkipTaskbar(skip)
    }
  } catch {
    // ignore
  }
  const protect = cfg.hideRecordingControls !== false
  try {
    if (hudWindow && !hudWindow.isDestroyed()) hudWindow.setContentProtection(protect)
    if (teleprompterWindow && !teleprompterWindow.isDestroyed()) {
      teleprompterWindow.setContentProtection(protect)
    }
    if (annotateWindow && !annotateWindow.isDestroyed()) annotateWindow.setContentProtection(protect)
    if (dockWindow && !dockWindow.isDestroyed() && isRecordingActive) {
      dockWindow.setContentProtection(protect)
    }
  } catch {
    // ignore
  }
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
  }
  if (!mainWindow || mainWindow.isDestroyed()) return
  try {
    // Explicitly clear HWND_TOPMOST so Library/Editor NEVER get pinned over other Windows apps
    mainWindow.setAlwaysOnTop(false)
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  } catch (err) {
    console.warn('[Window] showAndFocusWindow error:', err)
  }
}

interface PendingEditorRecordingPayload {
  videoPath: string
  eventsPath: string
  camPath?: string | null
}
let pendingEditorRecording: PendingEditorRecordingPayload | null = null
let lastOpenedEditorKey = ''
let lastOpenedEditorAt = 0

function openRecordingInEditor(payload: PendingEditorRecordingPayload) {
  if (!payload?.videoPath || !payload?.eventsPath) return

  const now = Date.now()
  const dedupeKey = `${payload.videoPath}::${payload.eventsPath}`
  // Prevent double-dispatch when both recorder:stop and dock openStudioEditor fire back-to-back
  if (
    dedupeKey === lastOpenedEditorKey &&
    now - lastOpenedEditorAt < 1200 &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible()
  ) {
    return
  }
  lastOpenedEditorKey = dedupeKey
  lastOpenedEditorAt = now

  pendingEditorRecording = {
    videoPath: payload.videoPath,
    eventsPath: payload.eventsPath,
    camPath: payload.camPath ?? null,
  }

  // ALWAYS create/show mainWindow FIRST before hiding/closing overlays so window-all-closed never triggers mid-transition
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
  }
  if (!mainWindow || mainWindow.isDestroyed()) return

  try {
    if (!mainWindow.isMaximized()) {
      const [w, h] = mainWindow.getSize()
      mainWindow.setSize(Math.max(w, 1280), Math.max(h, 800), true)
      mainWindow.center()
    }
  } catch {
    // ignore
  }

  showAndFocusWindow()

  const dispatchNavigate = () => {
    safeSend(mainWindow, 'studio:navigate', {
      view: 'editor',
      videoPath: payload.videoPath,
      eventsPath: payload.eventsPath,
      camPath: payload.camPath ?? null,
    })
  }

  if (mainWindow.webContents.isLoading()) {
    mainWindow.webContents.once('did-finish-load', dispatchNavigate)
  } else {
    dispatchNavigate()
  }

  // Safely hide reusable overlays AFTER mainWindow is already shown & focused
  try {
    closeHudWindow(false)
  } catch {
    // ignore
  }
  try {
    closeAnnotateWindow(false)
  } catch {
    // ignore
  }
  try {
    closeTeleprompterWindow(false)
  } catch {
    // ignore
  }
  try {
    if (dockWindow && !dockWindow.isDestroyed()) {
      dockWindow.setContentProtection(false)
      dockWindow.hide()
    }
  } catch {
    // ignore
  }
}

function showDockWindow() {
  if (!dockWindow || dockWindow.isDestroyed()) {
    createDockWindow()
    return
  }
  dockWindow.show()
  dockWindow.setAlwaysOnTop(true, 'screen-saver')
  dockWindow.focus()
}

function triggerToggleRecording() {
  if (isStoppingRecording) return
  if (isRecordingActive && dockWindow && !dockWindow.isDestroyed()) {
    safeSend(dockWindow, 'hotkey:toggle-recording')
    return
  }
  if (dockWindow && !dockWindow.isDestroyed() && dockWindow.isVisible()) {
    safeSend(dockWindow, 'hotkey:toggle-recording')
    return
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    safeSend(mainWindow, 'hotkey:toggle-recording')
  }
}

let cachedAppIconPath: string | null = null
let hasLoggedAppIconPath = false

function getAppIconPath(): string | undefined {
  if (cachedAppIconPath && fs.existsSync(cachedAppIconPath)) {
    return cachedAppIconPath
  }
  try {
    const candidates = app.isPackaged
      ? [
          path.join(process.resourcesPath, 'RecStudio.ico'),
          path.join(app.getAppPath(), 'build', 'RecStudio.ico'),
          path.join(__dirname, '../build/RecStudio.ico'),
        ]
      : [
          path.join(app.getAppPath(), 'build', 'RecStudio.ico'),
          path.join(__dirname, '../build/RecStudio.ico'),
        ]
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        cachedAppIconPath = candidate
        if (!hasLoggedAppIconPath) {
          hasLoggedAppIconPath = true
          console.log(`[${APP_NAME}] Resolved app icon path:`, candidate)
        }
        return candidate
      }
    }
    if (!hasLoggedAppIconPath) {
      hasLoggedAppIconPath = true
      console.warn(`[${APP_NAME}] App icon RecStudio.ico not found in candidates:`, candidates)
    }
  } catch (err) {
    console.warn(`[${APP_NAME}] Failed to resolve app icon path:`, err)
  }
  return undefined
}

function getAppIcon(): string | Electron.NativeImage {
  const iconPath = getAppIconPath()
  if (iconPath) return iconPath
  return nativeImage.createEmpty()
}

function getTrayIcon(_recording: boolean): string | Electron.NativeImage {
  try {
    const iconPath = getAppIconPath()
    if (iconPath) {
      return iconPath
    }
  } catch (err) {
    console.warn(`[${APP_NAME}] Failed to load tray icon:`, err)
  }
  return nativeImage.createEmpty()
}

function updateTrayState() {
  if (!tray) return
  tray.setImage(getTrayIcon(isRecordingActive))
  tray.setToolTip(
    isRecordingActive
      ? `${APP_NAME} — Recording in progress (Ctrl+Shift+R to stop)`
      : APP_NAME
  )
  const menu = Menu.buildFromTemplate([
    {
      label: isRecordingActive
        ? 'Stop Recording (Ctrl+Shift+R)'
        : 'Start Recording (Ctrl+Shift+R)',
      click: () => triggerToggleRecording(),
    },
    { type: 'separator' },
    {
      label: 'Show Floating Dock',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
        showDockWindow()
      },
    },
    {
      label: `Open ${APP_NAME} Library`,
      click: () => {
        showAndFocusWindow()
        safeSend(mainWindow, 'studio:navigate', { view: 'library' })
        if (dockWindow && !dockWindow.isDestroyed()) dockWindow.hide()
      },
    },
    {
      label: 'Settings',
      click: () => {
        showAndFocusWindow()
        safeSend(mainWindow, 'studio:navigate', { view: 'settings' })
        if (dockWindow && !dockWindow.isDestroyed()) dockWindow.hide()
      },
    },
    { type: 'separator' },
    {
      label: `Quit ${APP_NAME}`,
      click: () => {
        isQuitting = true
        app.quit()
      },
    },
  ])
  tray.setContextMenu(menu)
}

function createTray() {
  if (tray) return
  tray = new Tray(getTrayIcon(false))
  tray.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      showAndFocusWindow()
    } else {
      showDockWindow()
    }
  })
  tray.on('double-click', () => showDockWindow())
  updateTrayState()
}

// Active FFmpeg export state
let isExportCancelled = false
let activeExport: {
  proc: ChildProcess
  outputPath: string
  tempAudioPath: string | null
  tempSfxPath: string | null
  exportsDir: string
  stderr: string
  cancelled: boolean
  donePromise: Promise<{ outputPath: string; folder: string }>
} | null = null

// Resolve ffmpeg-static path safely (works in both dev and packaged asar-unpacked builds)
function getFfmpegBinary(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const rawPath: string | null = require('ffmpeg-static')
  if (!rawPath) {
    throw new Error('ffmpeg-static binary path was not found')
  }
  const unpacked = rawPath.replace('app.asar', 'app.asar.unpacked')
  if (fs.existsSync(unpacked)) return unpacked
  if (fs.existsSync(rawPath)) return rawPath
  const resourcesFallback = path.join(
    process.resourcesPath,
    'app.asar.unpacked',
    'node_modules',
    'ffmpeg-static',
    process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  )
  if (fs.existsSync(resourcesFallback)) return resourcesFallback
  return unpacked
}

// ── PowerShell click + scroll/wheel + page nav + shortcut keystroke probe + Electron 60Hz DPI cursor sampler ──
const PS_TELEMETRY_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public class KeyProbe {
  public delegate IntPtr LowLevelMouseProc(int nCode, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)]
  public struct MSLLHOOKSTRUCT {
    public int ptX; public int ptY;
    public uint mouseData;
    public uint flags; public uint time; public IntPtr dwExtraInfo;
  }
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SetWindowsHookEx(int idHook, LowLevelMouseProc lpfn, IntPtr hMod, uint dwThreadId);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool UnhookWindowsHookEx(IntPtr hhk);
  [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll", CharSet = CharSet.Auto)] public static extern IntPtr GetModuleHandle(string lpModuleName);

  public static int WheelDelta = 0;
  public static int LeftClickPending = 0;
  public static int LastClickX = 0;
  public static int LastClickY = 0;
  private static IntPtr _hookId = IntPtr.Zero;
  private static LowLevelMouseProc _proc = HookCallback;

  public static void InstallHook() {
    try { SetProcessDPIAware(); } catch {}
    try {
      using (var curProc = Process.GetCurrentProcess())
      using (var curMod = curProc.MainModule) {
        _hookId = SetWindowsHookEx(14, _proc, GetModuleHandle(curMod.ModuleName), 0);
      }
    } catch {}
  }

  public static int PopWheelDelta() {
    return Interlocked.Exchange(ref WheelDelta, 0);
  }

  public static int PopLeftClick() {
    return Interlocked.Exchange(ref LeftClickPending, 0);
  }

  private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
    if (nCode >= 0) {
      int msg = (int)wParam;
      if (msg == 0x020A) {
        var info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
        short delta = (short)((info.mouseData >> 16) & 0xFFFF);
        Interlocked.Add(ref WheelDelta, delta);
      } else if (msg == 0x0201) {
        var info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
        Interlocked.Exchange(ref LastClickX, info.ptX);
        Interlocked.Exchange(ref LastClickY, info.ptY);
        Interlocked.Exchange(ref LeftClickPending, 1);
      }
    }
    return CallNextHookEx(_hookId, nCode, wParam, lParam);
  }
}
"@

[KeyProbe]::InstallHook()
Write-Output '{"type":"ready"}'
[Console]::Out.Flush()
$lastLeft = $false
$lastX1 = $false
$lastX2 = $false
$prevKeys = @{}

$specialKeys = @{
  0x0D = "Enter"; 0x09 = "Tab"; 0x1B = "Esc"; 0x08 = "Backspace"; 0x2E = "Del";
  0x21 = "PageUp"; 0x22 = "PageDown";
  0x25 = "Left"; 0x26 = "Up"; 0x27 = "Right"; 0x28 = "Down";
  0xA6 = "BrowserBack"; 0xA7 = "BrowserForward";
  0x70 = "F1"; 0x71 = "F2"; 0x72 = "F3"; 0x73 = "F4";
  0x74 = "F5"; 0x75 = "F6"; 0x76 = "F7"; 0x77 = "F8";
  0x78 = "F9"; 0x79 = "F10"; 0x7A = "F11"; 0x7B = "F12"
}

$comboKeys = @{
  0x20 = "Space"; 0xBC = ","; 0xBE = "."; 0xBF = "/"; 0xBB = "="; 0xBD = "-"; 0xDB = "["; 0xDD = "]"
}
for ($k = 0x30; $k -le 0x39; $k++) { $comboKeys[$k] = [char]$k }
for ($k = 0x41; $k -le 0x5A; $k++) { $comboKeys[$k] = [char]$k }

function IsDown([int]$vk) {
  return (([KeyProbe]::GetAsyncKeyState($vk) -band 0x8000) -ne 0)
}

while ($true) {
  [System.Windows.Forms.Application]::DoEvents()

  $hookClick = ([KeyProbe]::PopLeftClick() -ne 0)
  $leftDown = ([System.Windows.Forms.Control]::MouseButtons -band [System.Windows.Forms.MouseButtons]::Left) -ne 0
  if ($hookClick -or ($leftDown -and (-not $lastLeft))) {
    if ($hookClick) {
      $cx = [KeyProbe]::LastClickX
      $cy = [KeyProbe]::LastClickY
    } else {
      $pos = [System.Windows.Forms.Cursor]::Position
      $cx = $pos.X
      $cy = $pos.Y
    }
    Write-Output ('{"type":"click","rawX":' + $cx + ',"rawY":' + $cy + '}')
    $lastLeft = $true
  } elseif (-not $leftDown) {
    $lastLeft = $false
  }

  $x1Down = IsDown 0x05
  if ($x1Down -and (-not $lastX1)) {
    Write-Output '{"type":"nav","action":"mouse-back"}'
    $lastX1 = $true
  } elseif (-not $x1Down) {
    $lastX1 = $false
  }

  $x2Down = IsDown 0x06
  if ($x2Down -and (-not $lastX2)) {
    Write-Output '{"type":"nav","action":"mouse-forward"}'
    $lastX2 = $true
  } elseif (-not $x2Down) {
    $lastX2 = $false
  }

  $wheelDelta = [KeyProbe]::PopWheelDelta()
  if ($wheelDelta -ne 0) {
    Write-Output ('{"type":"scroll","delta":' + $wheelDelta + '}')
  }

  $ctrl = IsDown 0x11
  $alt = IsDown 0x12
  $shift = IsDown 0x10
  $win = (IsDown 0x5B) -or (IsDown 0x5C)
  $hasCmdMod = $ctrl -or $alt -or $win

  $mods = @()
  if ($ctrl) { $mods += "Ctrl" }
  if ($alt) { $mods += "Alt" }
  if ($win) { $mods += "Win" }
  if ($shift) { $mods += "Shift" }

  foreach ($vk in $specialKeys.Keys) {
    $down = IsDown $vk
    $was = $prevKeys[$vk] -eq $true
    if ($down -and (-not $was)) {
      $keyName = $specialKeys[$vk]
      $parts = @() + $mods + $keyName
      $label = ($parts -join " + ").Replace('"', '\"')
      Write-Output ('{"type":"key","keys":"' + $label + '"}')

      if (
        $keyName -eq "PageUp" -or $keyName -eq "PageDown" -or
        $keyName -eq "BrowserBack" -or $keyName -eq "BrowserForward" -or
        ($alt -and ($keyName -eq "Left" -or $keyName -eq "Right")) -or
        ($ctrl -and $keyName -eq "Tab")
      ) {
        Write-Output ('{"type":"nav","action":"' + $label + '"}')
      }
    }
    $prevKeys[$vk] = $down
  }

  foreach ($vk in $comboKeys.Keys) {
    $down = IsDown $vk
    $was = $prevKeys[$vk] -eq $true
    if ($down -and (-not $was) -and $hasCmdMod) {
      $parts = @() + $mods + [string]$comboKeys[$vk]
      $label = ($parts -join " + ").Replace('"', '\"')
      Write-Output ('{"type":"key","keys":"' + $label + '"}')
    }
    $prevKeys[$vk] = $down
  }

  Start-Sleep -Milliseconds 16
}
`.trim()

function sampleNormalizedPhysicalCursor(): {
  x: number
  y: number
  normX: number
  normY: number
} {
  let physX = 0
  let physY = 0
  try {
    const dipPt = screen.getCursorScreenPoint()
    const physPt = screen.dipToScreenPoint(dipPt)
    physX = physPt.x
    physY = physPt.y
  } catch {
    const dipPt = screen.getCursorScreenPoint()
    physX = dipPt.x
    physY = dipPt.y
  }

  const { physRect } = activeCaptureMeta
  const rw = Math.max(1, physRect.w)
  const rh = Math.max(1, physRect.h)
  const normX = Math.max(0, Math.min(1, (physX - physRect.x) / rw))
  const normY = Math.max(0, Math.min(1, (physY - physRect.y) / rh))
  return {
    x: Math.round(normX * rw),
    y: Math.round(normY * rh),
    normX,
    normY,
  }
}

let activeTelemetryDockRect: { x: number; y: number; width: number; height: number } | null = null
let pendingRawTelemetry: Array<{
  type: string
  rawAt: number
  dipX?: number
  dipY?: number
  x?: number
  y?: number
  normX?: number
  normY?: number
  keys?: string
  delta?: number
  action?: string
}> = []

function isClickInsideDockStartWindow(dipX: number, dipY: number): boolean {
  const r = activeTelemetryDockRect
  if (!r) return false
  return dipX >= r.x && dipX <= r.x + r.width && dipY >= r.y && dipY <= r.y + r.height
}

function isPointInRecStudioOverlay(dipX: number, dipY: number): boolean {
  const pad = 4
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || !win.isVisible() || win.isMinimized()) continue
    const b = win.getBounds()

    // Full-screen transparent annotation overlay: ignore only when annotation/drawing mode
    // is active (not click-through), never when transparent click-through is enabled
    if (win === annotateWindow) {
      if (isAnnotating) {
        return true
      }
      continue
    }

    // Tall transparent Floating Dock overlay: only ignore interactive capsule / open popover area
    if (win === dockWindow) {
      if (!dockIgnoreMouseState) {
        return true
      }
      const capsuleTop = b.y + b.height - 86
      if (
        dipX >= b.x - pad &&
        dipX <= b.x + b.width + pad &&
        dipY >= capsuleTop - pad &&
        dipY <= b.y + b.height + pad
      ) {
        return true
      }
      continue
    }

    // Main Studio window is not an always-on-top overlay; ignore only when actively focused
    if (win === mainWindow && !win.isFocused()) {
      continue
    }

    // Compact floating windows (HUD, Teleprompter, Camera Preview, Picker, focused Studio)
    if (
      dipX >= b.x - pad &&
      dipX <= b.x + b.width + pad &&
      dipY >= b.y - pad &&
      dipY <= b.y + b.height + pad
    ) {
      return true
    }
  }
  return false
}

function lockTelemetryFrameZero(frameZeroAt = Date.now()) {
  recordingStartTime = frameZeroAt
  recordingStartTimeMs = frameZeroAt

  // Seed cursor position at exact Frame-0 (t = 0ms)
  const pt0 = sampleNormalizedPhysicalCursor()
  const preserved: typeof mouseEvents = [
    {
      type: 'move',
      x: pt0.x,
      y: pt0.y,
      normX: pt0.normX,
      normY: pt0.normY,
      ts: 0,
    },
  ]

  // Discard only pre-frame-0 events (ts < 0) or accidental Start-Record click inside Floating Dock bounds (<= 180ms)
  for (const ev of pendingRawTelemetry) {
    const relTs = ev.rawAt - frameZeroAt
    if (relTs < 0) continue
    if (
      ev.type === 'click' &&
      relTs <= 180 &&
      typeof ev.dipX === 'number' &&
      typeof ev.dipY === 'number' &&
      isClickInsideDockStartWindow(ev.dipX, ev.dipY)
    ) {
      continue
    }
    preserved.push({
      type: ev.type,
      ...(typeof ev.x === 'number' ? { x: ev.x } : {}),
      ...(typeof ev.y === 'number' ? { y: ev.y } : {}),
      ...(typeof ev.normX === 'number' ? { normX: ev.normX } : {}),
      ...(typeof ev.normY === 'number' ? { normY: ev.normY } : {}),
      ...(typeof ev.keys === 'string' ? { keys: ev.keys } : {}),
      ...(typeof ev.delta === 'number' ? { delta: ev.delta } : {}),
      ...(typeof ev.action === 'string' ? { action: ev.action } : {}),
      ts: Math.max(0, relTs),
    })
  }
  mouseEvents = preserved
  pendingRawTelemetry = []
  liveAnnotations = liveAnnotations.map((a) => ({
    ...a,
    startTime: Math.max(0, a.startTime - frameZeroAt),
    endTime: a.endTime !== null ? Math.max(0, a.endTime - frameZeroAt) : null,
  }))
}

function startMouseTracker(fromDock = false): Promise<void> {
  mouseEvents = []
  pendingRawTelemetry = []
  liveAnnotations = []
  recordingStartTime = 0 // Locked dynamically on FFmpeg stderr Frame-0 signal (or fallback)
  isRecordingPaused = false
  pauseStartedAt = 0
  totalPausedMs = 0

  activeTelemetryDockRect =
    fromDock && dockWindow && !dockWindow.isDestroyed() && dockWindow.isVisible()
      ? dockWindow.getBounds()
      : null

  if (mousePollTimer) {
    clearInterval(mousePollTimer)
    mousePollTimer = null
  }

  // Exact 60Hz Electron physical-DPI cursor sampler
  mousePollTimer = setInterval(() => {
    if (!isRecordingActive || isRecordingPaused) return
    const now = Date.now()
    const pt = sampleNormalizedPhysicalCursor()
    if (recordingStartTime === 0) {
      pendingRawTelemetry.push({
        type: 'move',
        rawAt: now,
        x: pt.x,
        y: pt.y,
        normX: pt.normX,
        normY: pt.normY,
      })
      return
    }
    const ts = Math.max(0, now - recordingStartTime - totalPausedMs)
    mouseEvents.push({
      type: 'move',
      x: pt.x,
      y: pt.y,
      normX: pt.normX,
      normY: pt.normY,
      ts,
    })
  }, 16)

  return new Promise<void>((resolve) => {
    let resolved = false
    const markReady = () => {
      if (resolved) return
      resolved = true
      clearTimeout(readyTimeout)
      resolve()
    }
    // Wait until PowerShell + C# KeyProbe hook confirms ready BEFORE starting FFmpeg capture
    const readyTimeout = setTimeout(markReady, 2200)

    try {
      const encoded = Buffer.from(PS_TELEMETRY_SCRIPT, 'utf16le').toString('base64')
      mouseTracker = spawn('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        encoded,
      ], {
        windowsHide: true,
      })
      trackChildProcess(mouseTracker)

      mouseTracker.stdout?.on('data', (data: Buffer) => {
        const lines = data.toString().split('\n').filter(Boolean)
        for (const line of lines) {
          try {
            const ev = JSON.parse(line.trim())
            if (ev?.type === 'ready') {
              markReady()
              continue
            }
            if (isRecordingPaused) continue

            const now = Date.now()
            let dipPt = screen.getCursorScreenPoint()
            if (typeof ev?.rawX === 'number' && typeof ev?.rawY === 'number') {
              try {
                dipPt = screen.screenToDipPoint({
                  x: Math.round(ev.rawX),
                  y: Math.round(ev.rawY),
                })
              } catch {
                dipPt = screen.getCursorScreenPoint()
              }
            }
            if (ev?.type === 'click' && isPointInRecStudioOverlay(dipPt.x, dipPt.y)) {
              continue
            }
            const relTs = recordingStartTime > 0 ? now - recordingStartTime - totalPausedMs : -1

            if (recordingStartTime === 0) {
              if (ev?.type === 'click' || ev?.type === 'scroll' || ev?.type === 'nav') {
                const pt = sampleNormalizedPhysicalCursor()
                pendingRawTelemetry.push({
                  type: ev.type,
                  rawAt: now,
                  dipX: dipPt.x,
                  dipY: dipPt.y,
                  x: pt.x,
                  y: pt.y,
                  normX: pt.normX,
                  normY: pt.normY,
                  ...(typeof ev.delta === 'number' ? { delta: ev.delta } : {}),
                  ...(typeof ev.action === 'string' ? { action: ev.action } : {}),
                })
              } else if (ev?.type === 'key' && typeof ev.keys === 'string') {
                pendingRawTelemetry.push({ type: 'key', rawAt: now, keys: ev.keys })
              }
              continue
            }

            if (relTs < 0) continue
            const ts = Math.max(0, relTs)

            if (ev?.type === 'click') {
              // Ignore ONLY accidental Start-Record click within first 180ms inside Floating Dock bounds
              if (ts <= 180 && isClickInsideDockStartWindow(dipPt.x, dipPt.y)) {
                continue
              }
              const pt = sampleNormalizedPhysicalCursor()
              mouseEvents.push({
                type: 'click',
                x: pt.x,
                y: pt.y,
                normX: pt.normX,
                normY: pt.normY,
                ts,
              })
            } else if (ev?.type === 'scroll' && typeof ev.delta === 'number') {
              const pt = sampleNormalizedPhysicalCursor()
              mouseEvents.push({
                type: 'scroll',
                delta: ev.delta,
                x: pt.x,
                y: pt.y,
                normX: pt.normX,
                normY: pt.normY,
                ts,
              })
            } else if (ev?.type === 'nav' && typeof ev.action === 'string') {
              const pt = sampleNormalizedPhysicalCursor()
              mouseEvents.push({
                type: 'nav',
                action: ev.action,
                x: pt.x,
                y: pt.y,
                normX: pt.normX,
                normY: pt.normY,
                ts,
              })
            } else if (ev?.type === 'key' && typeof ev.keys === 'string') {
              mouseEvents.push({
                type: 'key',
                keys: ev.keys,
                ts,
              })
            }
          } catch {
            // ignore parse errors
          }
        }
      })

      mouseTracker.stderr?.on('data', (d: Buffer) => {
        console.warn('[TelemetryTracker]', d.toString())
      })
      mouseTracker.once('error', () => markReady())
      mouseTracker.once('close', () => markReady())
    } catch (err) {
      console.error('Failed to start telemetry tracker:', err)
      markReady()
    }
  })
}

function stopMouseTracker() {
  try {
    if (mousePollTimer) {
      clearInterval(mousePollTimer)
      mousePollTimer = null
    }
    if (mouseTracker) {
      terminateChildProcess(mouseTracker, true)
      mouseTracker = null
    }
  } catch (err) {
    console.warn('[Cleanup] stopMouseTracker warning:', err)
    mousePollTimer = null
    mouseTracker = null
  }
}

function createHudWindow() {
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.showInactive()
    return
  }

  const workArea = screen.getPrimaryDisplay().workArea
  const hudW = 640
  const hudH = 74
  const x = Math.round(workArea.x + (workArea.width - hudW) / 2)
  const y = Math.round(workArea.y + workArea.height - hudH - 18)

  hudWindow = new BrowserWindow({
    title: APP_NAME,
    icon: getAppIcon(),
    width: hudW,
    height: hudH,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  // Respect user's "Hide recording controls from captured video" setting
  hudWindow.setContentProtection(shouldHideControlsFromCapture())
  hudWindow.setAlwaysOnTop(true, 'screen-saver')

  hudWindow.once('ready-to-show', () => {
    hudWindow?.showInactive()
  })

  hudWindow.on('closed', () => {
    hudWindow = null
  })

  if (isDev) {
    hudWindow.loadURL('http://localhost:5173/?mode=hud')
  } else {
    hudWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      search: 'mode=hud',
    })
  }
}

function closeHudWindow(destroy = false) {
  try {
    if (hudWindow && !hudWindow.isDestroyed()) {
      if (destroy || isQuitting) {
        hudWindow.close()
        hudWindow = null
      } else {
        hudWindow.hide()
      }
    }
  } catch (err) {
    console.warn('[Cleanup] closeHudWindow warning:', err)
    if (destroy || isQuitting) hudWindow = null
  }
}

// ── Invisible Floating Teleprompter Overlay (excluded from capture) ───────────
function broadcastTeleprompterState(open: boolean) {
  safeSend(dockWindow, 'teleprompter:state', { open })
  safeSend(hudWindow, 'teleprompter:state', { open })
}

function toggleTeleprompterWindow(): boolean {
  if (teleprompterWindow && !teleprompterWindow.isDestroyed()) {
    if (teleprompterWindow.isVisible()) {
      teleprompterWindow.hide()
      broadcastTeleprompterState(false)
      return false
    }
    teleprompterWindow.show()
    teleprompterWindow.setAlwaysOnTop(true, 'screen-saver')
    broadcastTeleprompterState(true)
    return true
  }

  const workArea = screen.getPrimaryDisplay().workArea
  const w = 520
  const h = 280
  const x = Math.round(workArea.x + (workArea.width - w) / 2)
  const y = Math.round(workArea.y + 18)

  teleprompterWindow = new BrowserWindow({
    title: APP_NAME,
    icon: getAppIcon(),
    width: w,
    height: h,
    minWidth: 360,
    minHeight: 190,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  // Respect user's "Hide recording controls from captured video" setting
  teleprompterWindow.setContentProtection(shouldHideControlsFromCapture())
  teleprompterWindow.setAlwaysOnTop(true, 'screen-saver')

  teleprompterWindow.once('ready-to-show', () => {
    teleprompterWindow?.show()
    teleprompterWindow?.setAlwaysOnTop(true, 'screen-saver')
    broadcastTeleprompterState(true)
  })

  teleprompterWindow.on('closed', () => {
    teleprompterWindow = null
    broadcastTeleprompterState(false)
  })

  if (isDev) {
    teleprompterWindow.loadURL('http://localhost:5173/?mode=teleprompter')
  } else {
    teleprompterWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      search: 'mode=teleprompter',
    })
  }
  return true
}

function closeTeleprompterWindow(destroy = false) {
  try {
    if (teleprompterWindow && !teleprompterWindow.isDestroyed()) {
      if (destroy || isQuitting) {
        teleprompterWindow.close()
        teleprompterWindow = null
      } else {
        teleprompterWindow.hide()
      }
    }
  } catch (err) {
    console.warn('[Cleanup] closeTeleprompterWindow warning:', err)
    if (destroy || isQuitting) teleprompterWindow = null
  } finally {
    broadcastTeleprompterState(false)
  }
}

// ── Live Screen Laser Pen / Annotation Overlay (hidden toolbar/strokes via contentProtection) ──
function broadcastAnnotateMode(active: boolean) {
  safeSend(annotateWindow, 'annotate:mode', { active })
  safeSend(dockWindow, 'annotate:mode', { active })
  safeSend(hudWindow, 'annotate:mode', { active })
}

function computeAnnotationCaptureMap(): {
  originX: number
  originY: number
  scaleX: number
  scaleY: number
} {
  const primary = screen.getPrimaryDisplay()
  const dipBounds =
    annotateWindow && !annotateWindow.isDestroyed()
      ? annotateWindow.getBounds()
      : primary.bounds

  let winPhys = {
    x: dipBounds.x,
    y: dipBounds.y,
    width: Math.max(1, dipBounds.width),
    height: Math.max(1, dipBounds.height),
  }
  try {
    const r = screen.dipToScreenRect(null, dipBounds)
    winPhys = {
      x: r.x,
      y: r.y,
      width: Math.max(1, r.width),
      height: Math.max(1, r.height),
    }
  } catch {
    const matchedDisplay = screen.getDisplayMatching(dipBounds)
    const sf = matchedDisplay?.scaleFactor || primary.scaleFactor || 1
    winPhys = {
      x: Math.round(dipBounds.x * sf),
      y: Math.round(dipBounds.y * sf),
      width: Math.max(1, Math.round(dipBounds.width * sf)),
      height: Math.max(1, Math.round(dipBounds.height * sf)),
    }
  }

  const capRect = activeCaptureMeta?.physRect ?? {
    x: winPhys.x,
    y: winPhys.y,
    w: winPhys.width,
    h: winPhys.height,
  }
  const capW = Math.max(1, capRect.w)
  const capH = Math.max(1, capRect.h)
  const dipW = Math.max(1, dipBounds.width)
  const dipH = Math.max(1, dipBounds.height)

  return {
    originX: (winPhys.x - capRect.x) / capW,
    originY: (winPhys.y - capRect.y) / capH,
    scaleX: (winPhys.width / dipW) / capW,
    scaleY: (winPhys.height / dipH) / capH,
  }
}

function broadcastAnnotationTransform() {
  safeSend(annotateWindow, 'annotate:transform', computeAnnotationCaptureMap())
}

function ensureAnnotateWindow(): BrowserWindow {
  if (annotateWindow && !annotateWindow.isDestroyed()) {
    return annotateWindow
  }

  const primary = screen.getPrimaryDisplay()
  const { x, y, width, height } = primary.bounds

  annotateWindow = new BrowserWindow({
    title: APP_NAME,
    icon: getAppIcon(),
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  })

  // Respect user's "Hide recording controls from captured video" setting
  annotateWindow.setContentProtection(shouldHideControlsFromCapture())
  annotateWindow.setAlwaysOnTop(true, 'screen-saver')
  annotateWindow.setIgnoreMouseEvents(true, { forward: true })

  annotateWindow.once('ready-to-show', () => {
    if (!annotateWindow || annotateWindow.isDestroyed()) return
    annotateWindow.showInactive()
    annotateWindow.setAlwaysOnTop(true, 'screen-saver')
    if (isAnnotating) {
      annotateWindow.setIgnoreMouseEvents(false)
      annotateWindow.focus()
    } else {
      annotateWindow.setIgnoreMouseEvents(true, { forward: true })
    }
    broadcastAnnotateMode(isAnnotating)
    broadcastAnnotationTransform()
  })

  annotateWindow.on('closed', () => {
    annotateWindow = null
    isAnnotating = false
    broadcastAnnotateMode(false)
  })

  if (isDev) {
    annotateWindow.loadURL('http://localhost:5173/?mode=annotate')
  } else {
    annotateWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      search: 'mode=annotate',
    })
  }
  return annotateWindow
}

function setAnnotationActive(active: boolean): boolean {
  isAnnotating = active
  const win = ensureAnnotateWindow()
  if (active) {
    win.setIgnoreMouseEvents(false)
    win.show()
    win.setAlwaysOnTop(true, 'screen-saver')
    win.focus()
    broadcastAnnotationTransform()
  } else {
    win.setIgnoreMouseEvents(true, { forward: true })
    win.blur()
  }
  broadcastAnnotateMode(active)
  return isAnnotating
}

function closeAnnotateWindow(destroy = false) {
  isAnnotating = false
  try {
    if (annotateWindow && !annotateWindow.isDestroyed()) {
      annotateWindow.setIgnoreMouseEvents(true, { forward: true })
      if (destroy || isQuitting) {
        annotateWindow.close()
        annotateWindow = null
      } else {
        annotateWindow.hide()
      }
    }
  } catch (err) {
    console.warn('[Cleanup] closeAnnotateWindow warning:', err)
    if (destroy || isQuitting) annotateWindow = null
  } finally {
    broadcastAnnotateMode(false)
  }
}

function registerRecordingAnnotateShortcut() {
  try {
    globalShortcut.unregister('CommandOrControl+D')
    globalShortcut.register('CommandOrControl+D', () => {
      if (isRecordingActive) {
        setAnnotationActive(!isAnnotating)
      }
    })
  } catch {
    // ignore shortcut conflict
  }
}

function unregisterRecordingAnnotateShortcut() {
  try {
    globalShortcut.unregister('CommandOrControl+D')
  } catch {
    // ignore
  }
}

function getCurrentRecordingClockMs(): number {
  if (!isRecordingActive) return 0
  const origin = recordingStartTime > 0 ? recordingStartTime : recordingStartTimeMs
  if (origin <= 0) return 0
  const effectiveNow = isRecordingPaused && pauseStartedAt > 0 ? pauseStartedAt : Date.now()
  return Math.max(0, effectiveNow - origin - totalPausedMs)
}

function broadcastFullCamState() {
  const payload = {
    isFullCam: isFullCamActive,
    segments: recordedFullCamSegments,
  }
  safeSend(dockWindow, 'recorder:fullCamState', payload)
  safeSend(mainWindow, 'recorder:fullCamState', payload)
  safeSend(hudWindow, 'recorder:fullCamState', payload)
}

function finalizeOpenFullCamSegment(endTimeMs: number) {
  if (!isFullCamActive) return
  if (recordedFullCamSegments.length > 0) {
    const last = recordedFullCamSegments[recordedFullCamSegments.length - 1]
    if (fullCamOpenStartMs !== null && last.startTime === fullCamOpenStartMs) {
      if (endTimeMs > last.startTime + 50) {
        last.endTime = Math.round(endTimeMs)
      } else {
        recordedFullCamSegments.pop()
      }
    }
  } else if (fullCamOpenStartMs !== null && endTimeMs > fullCamOpenStartMs + 50) {
    recordedFullCamSegments.push({
      id: `fullcam-${Date.now()}-${recordedFullCamSegments.length}`,
      startTime: fullCamOpenStartMs,
      endTime: Math.round(endTimeMs),
    })
  }
  isFullCamActive = false
  fullCamOpenStartMs = null
}

function toggleFullCamInMain() {
  if (!isRecordingActive) {
    console.log('[FullCam] Ignored toggleFullCam — recording is not active')
    return { ok: false, isFullCam: false, segments: recordedFullCamSegments }
  }
  const ts = Math.round(getCurrentRecordingClockMs())
  if (!isFullCamActive) {
    isFullCamActive = true
    fullCamOpenStartMs = ts
    recordedFullCamSegments.push({
      id: `fullcam-${Date.now()}-${recordedFullCamSegments.length}`,
      startTime: ts,
      endTime: ts,
    })
    console.log(`[FullCam] Toggled ON at ${ts}ms (${(ts / 1000).toFixed(2)}s)`)
  } else {
    finalizeOpenFullCamSegment(ts)
    console.log(
      `[FullCam] Toggled OFF at ${ts}ms (${(ts / 1000).toFixed(2)}s) -> segments:`,
      JSON.stringify(recordedFullCamSegments)
    )
  }
  broadcastFullCamState()
  return { ok: true, isFullCam: isFullCamActive, segments: [...recordedFullCamSegments] }
}

function registerRecordingFullCamShortcut() {
  try {
    globalShortcut.unregister('Alt+C')
    const ok = globalShortcut.register('Alt+C', () => {
      if (isRecordingActive) {
        toggleFullCamInMain()
      }
    })
    if (!ok) {
      console.warn('[Shortcut] Failed to register Alt+C global shortcut')
    }
  } catch {
    // ignore shortcut conflict
  }
}

function unregisterRecordingFullCamShortcut() {
  try {
    globalShortcut.unregister('Alt+C')
  } catch {
    // ignore
  }
}

// ── Floating Dock-First Launcher & Embedded Recording HUD ────────────────────
function createDockWindow() {
  if (dockWindow && !dockWindow.isDestroyed()) {
    dockWindow.setIgnoreMouseEvents(true, { forward: true })
    dockWindow.show()
    dockWindow.setAlwaysOnTop(true, 'screen-saver')
    return
  }

  const workArea = screen.getPrimaryDisplay().workArea
  // Fixed generous transparent overlay window — never resized at runtime to prevent DWM jitter
  const dockW = 700
  const dockH = 540
  const x = Math.round(workArea.x + (workArea.width - dockW) / 2)
  const y = Math.round(workArea.y + workArea.height - dockH)

  dockWindow = new BrowserWindow({
    title: APP_NAME,
    icon: getAppIcon(),
    width: dockW,
    height: dockH,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      webSecurity: false,
    },
  })

  dockWindow.setAlwaysOnTop(true, 'screen-saver')
  dockWindow.setIgnoreMouseEvents(true, { forward: true })
  if (process.platform === 'win32') {
    try {
      const iconPath = getAppIconPath()
      if (iconPath) dockWindow.setIcon(iconPath)
    } catch {
      // ignore
    }
  }

  dockWindow.once('ready-to-show', () => {
    dockWindow?.setIgnoreMouseEvents(true, { forward: true })
    dockWindow?.show()
    dockWindow?.setAlwaysOnTop(true, 'screen-saver')
  })

  dockWindow.on('blur', () => {
    dockIgnoreMouseState = true
    if (dockWindow && !dockWindow.isDestroyed()) {
      dockWindow.setIgnoreMouseEvents(true, { forward: true })
      safeSend(dockWindow, 'dock:blurred')
    }
  })

  dockWindow.on('closed', () => {
    dockWindow = null
  })

  if (isDev) {
    dockWindow.loadURL('http://localhost:5173/?mode=dock')
  } else {
    dockWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      search: 'mode=dock',
    })
  }
}

// ── Visual Hover-to-Pick Source Overlay ──────────────────────────────────────
function createPickerWindow() {
  if (pickerWindow && !pickerWindow.isDestroyed()) {
    pickerWindow.focus()
    return
  }

  const primary = screen.getPrimaryDisplay()
  const { x, y, width, height } = primary.bounds

  pickerWindow = new BrowserWindow({
    title: APP_NAME,
    icon: getAppIcon(),
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  pickerWindow.setContentProtection(true)
  pickerWindow.setAlwaysOnTop(true, 'screen-saver')

  pickerWindow.once('ready-to-show', () => {
    pickerWindow?.show()
    pickerWindow?.focus()
    pickerWindow?.setAlwaysOnTop(true, 'screen-saver')
  })

  pickerWindow.on('closed', () => {
    pickerWindow = null
  })

  if (isDev) {
    pickerWindow.loadURL('http://localhost:5173/?mode=picker')
  } else {
    pickerWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      search: 'mode=picker',
    })
  }
}

// ── Main Studio Window (Pre-warmed hidden at startup for Dock-First flow) ────
function createWindow() {
  const initialTheme = resolveThemePair(readAppSettingsSync()?.themeMode).resolved
  mainWindow = new BrowserWindow({
    title: APP_NAME,
    width: 1120,
    height: 760,
    minWidth: 820,
    minHeight: 640,
    frame: false,
    transparent: false,
    alwaysOnTop: false,
    backgroundColor: initialTheme === 'light' ? '#F5F5F7' : '#09090B',
    titleBarStyle: 'hidden',
    titleBarOverlay: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: false, // needed for blob: URLs from MediaRecorder
    },
    icon: getAppIcon(),
    show: false,
  })

  if (process.platform === 'win32') {
    try {
      const iconPath = getAppIconPath()
      if (iconPath) mainWindow.setIcon(iconPath)
    } catch {
      // ignore icon attach errors
    }
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      safeSend(mainWindow, 'studio:before-hide-to-dock')
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.hide()
        }
        if (dockWindow && !dockWindow.isDestroyed()) {
          dockWindow.setContentProtection(false)
        }
        showDockWindow()
      }, 65)
    }
  })

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    writeCrashLog('render-process-gone', `${details.reason} (exitCode=${details.exitCode})`)
    if (isQuitting) return
    if (details.reason !== 'clean-exit') {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (isDev) {
            mainWindow.loadURL('http://localhost:5173')
          } else {
            mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
          }
        }
      } catch (err) {
        writeCrashLog('render-process-recover', err)
      }
    }
  })

  mainWindow.on('show', () => {
    if (process.platform === 'win32') {
      try {
        const iconPath = getAppIconPath()
        if (iconPath && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setIcon(iconPath)
        }
      } catch {
        // ignore
      }
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isAlwaysOnTop()) {
      mainWindow.setAlwaysOnTop(false)
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

function registerLocalMediaProtocol() {
  protocol.handle('local-media', async (request) => {
    try {
      const reqUrl = new URL(request.url)
      const filePath = reqUrl.searchParams.get('path')
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('File not found', { status: 404 })
      }

      const stat = fs.statSync(filePath)
      const fileSize = stat.size
      const ext = path.extname(filePath).toLowerCase()
      const mimeType =
        ext === '.webm'
          ? 'video/webm'
          : ext === '.mp4'
          ? 'video/mp4'
          : ext === '.png'
          ? 'image/png'
          : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : 'application/octet-stream'

      const rangeHeader = request.headers.get('range')
      if (rangeHeader) {
        const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader)
        const start = match?.[1] ? parseInt(match[1], 10) : 0
        const end = match?.[2]
          ? Math.min(fileSize - 1, parseInt(match[2], 10))
          : fileSize - 1

        if (start >= fileSize || end < start) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}` },
          })
        }

        const chunkSize = end - start + 1
        const nodeStream = fs.createReadStream(filePath, { start, end })
        const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>

        return new Response(webStream, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': mimeType,
          },
        })
      }

      const nodeStream = fs.createReadStream(filePath)
      const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>
      return new Response(webStream, {
        status: 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(fileSize),
          'Content-Type': mimeType,
        },
      })
    } catch (err) {
      console.error('[local-media] protocol error:', err)
      return new Response('Internal Server Error', { status: 500 })
    }
  })
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
      return
    }
    if (dockWindow && !dockWindow.isDestroyed()) {
      showDockWindow()
      dockWindow.focus()
      return
    }
    showAndFocusWindow()
  })

  app.whenReady().then(() => {
    registerLocalMediaProtocol()
    setTimeout(() => {
      cleanupStaleTempArtifacts()
    }, 2000)

  // Intercept navigator.mediaDevices.getDisplayMedia so Windows Graphics Capture honors cursor: 'never'
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: 1, height: 1 },
      })
      const chosen =
        (pendingDisplayCaptureSourceId
          ? sources.find((s) => s.id === pendingDisplayCaptureSourceId)
          : undefined) ?? sources[0]
      if (!chosen) {
        callback({})
        return
      }
      callback({
        video: chosen,
        ...(pendingDisplayCaptureAudio && process.platform === 'win32'
          ? { audio: 'loopback' as const }
          : {}),
      })
    } catch (err) {
      console.warn('[DisplayMedia] Request handler failed:', err)
      callback({})
    }
  })

  createWindow()
  setupAutoUpdater()
  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch((err) => {
        console.warn('[Updater] Startup check failed:', err instanceof Error ? err.message : String(err))
      })
    }, 4000)
  }
  const savedAppSettings = readAppSettingsSync()
  applyAppBehaviorSettings(savedAppSettings)
  if (savedAppSettings?.dockFirstStartup === false) {
    showAndFocusWindow()
  } else {
    createDockWindow()
  }
  createTray()

  const registered = globalShortcut.register('CommandOrControl+Shift+R', () => {
    triggerToggleRecording()
  })
  if (!registered) {
    console.warn('[Shortcut] Failed to register Ctrl+Shift+R global shortcut')
  }

  globalShortcut.register('CommandOrControl+Shift+M', () => {
    if (isRecordingActive) {
      safeSend(mainWindow, 'hud:command', 'drop-marker')
      safeSend(dockWindow, 'hud:command', 'drop-marker')
    }
  })

  nativeTheme.on('updated', () => {
    const cfg = readAppSettingsSync()
    if (cfg?.themeMode === 'system') {
      broadcastThemeState('system')
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
      createDockWindow()
    }
  })
  })
}

app.on('before-quit', () => {
  isQuitting = true
  stopMouseTracker()
  killAllChildProcesses()
})

app.on('will-quit', () => {
  isQuitting = true
  globalShortcut.unregisterAll()
  killAllChildProcesses()
})

app.on('window-all-closed', () => {
  // Never quit during recording, stop/finalization transitions, or tray/dock lifecycle unless explicit quit
  if (!isQuitting || isRecordingActive || isStoppingRecording) {
    return
  }
  stopMouseTracker()
  if (ffmpegCapture) {
    cleanupFfmpegTempFiles(ffmpegCapture)
    ffmpegCapture = null
  }
  closeHudWindow(true)
  closeTeleprompterWindow(true)
  closeAnnotateWindow(true)
  unregisterRecordingAnnotateShortcut()
  unregisterRecordingFullCamShortcut()
  if (pickerWindow && !pickerWindow.isDestroyed()) pickerWindow.close()
  if (dockWindow && !dockWindow.isDestroyed()) dockWindow.close()
  if (activeExport) {
    terminateChildProcess(activeExport.proc, true)
    activeExport = null
  }
  killAllChildProcesses()
  if (tray) {
    tray.destroy()
    tray = null
  }
  if (process.platform !== 'darwin') app.quit()
})

// ── Win32 EnumWindows + GetWindowRect helper (no native addon required) ──────
function enumerateVisibleWindows(): Promise<
  Array<{ hwnd: string; title: string; x: number; y: number; w: number; h: number }>
> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve([])
      return
    }
    const excludePid = process.pid
    const psScript = `
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class WinPicker {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int maxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out int val, int size);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out RECT rect, int size);

  public static string GetWindowsJson(uint excludePid) {
    var sbJson = new StringBuilder();
    sbJson.Append("[");
    bool first = true;
    EnumWindows((hWnd, lp) => {
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid == excludePid) return true;

      int cloaked = 0;
      if (DwmGetWindowAttribute(hWnd, 14, out cloaked, 4) == 0 && cloaked != 0) return true;

      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title) || title == "Program Manager" || title == "Windows Input Experience") return true;

      RECT r;
      if (DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) {
        if (!GetWindowRect(hWnd, out r)) return true;
      }
      int w = r.Right - r.Left;
      int h = r.Bottom - r.Top;
      if (w < 48 || h < 48) return true;

      string escaped = title.Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"").Replace("\\r", " ").Replace("\\n", " ");
      if (!first) sbJson.Append(",");
      first = false;
      sbJson.Append("{\\"hwnd\\":\\"" + hWnd.ToInt64().ToString() + "\\",\\"title\\":\\"" + escaped + "\\",\\"x\\":" + r.Left + ",\\"y\\":" + r.Top + ",\\"w\\":" + w + ",\\"h\\":" + h + "}");
      return true;
    }, IntPtr.Zero);
    sbJson.Append("]");
    return sbJson.ToString();
  }
}
"@
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[WinPicker]::GetWindowsJson(${excludePid})
`.trim()

    try {
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
      const proc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      })
      trackChildProcess(proc)
      const chunks: Buffer[] = []
      const timer = setTimeout(() => {
        terminateChildProcess(proc, true)
        resolve([])
      }, 3000)

      proc.stdout?.on('data', (c: Buffer) => chunks.push(c))
      proc.on('error', () => {
        clearTimeout(timer)
        resolve([])
      })
      proc.on('close', (code) => {
        clearTimeout(timer)
        if (code !== 0) {
          resolve([])
          return
        }
        try {
          const text = Buffer.concat(chunks).toString('utf8').trim()
          const parsed = text ? JSON.parse(text) : []
          resolve(Array.isArray(parsed) ? parsed : [])
        } catch {
          resolve([])
        }
      })
    } catch {
      resolve([])
    }
  })
}

// ── IPC handlers ──────────────────────────────────────────────────────────────

// Window controls
ipcMain.handle('window:minimize', () => mainWindow?.minimize())
ipcMain.handle('window:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize()
  else mainWindow?.maximize()
})
ipcMain.handle('window:close', () => mainWindow?.close())

// Floating Dock & Studio navigation
let dockIgnoreMouseState = true

ipcMain.on('dock:set-ignore-mouse', (_e, ignore: boolean) => {
  if (!dockWindow || dockWindow.isDestroyed()) return
  const next = Boolean(ignore)
  if (next === dockIgnoreMouseState) return
  dockIgnoreMouseState = next
  dockWindow.setIgnoreMouseEvents(next, { forward: true })
})

ipcMain.handle('dock:setProtection', (_e, enabled: boolean) => {
  if (dockWindow && !dockWindow.isDestroyed()) {
    dockWindow.setContentProtection(Boolean(enabled))
  }
})

ipcMain.handle('dock:close', () => {
  isQuitting = true
  app.quit()
})

ipcMain.handle('studio:openLibrary', () => {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  if (mainWindow && !mainWindow.isMaximized()) {
    mainWindow.setSize(1120, 760, true)
    mainWindow.center()
  }
  showAndFocusWindow()
  safeSend(mainWindow, 'studio:navigate', { view: 'library' })
  if (dockWindow && !dockWindow.isDestroyed()) {
    dockWindow.hide()
  }
})

ipcMain.handle(
  'studio:openEditor',
  (_e, { videoPath, eventsPath }: { videoPath: string; eventsPath: string }) => {
    openRecordingInEditor({ videoPath, eventsPath })
  }
)

ipcMain.handle('editor:get-pending-recording', () => {
  const pending = pendingEditorRecording
  pendingEditorRecording = null
  return pending
})

ipcMain.handle('studio:returnToDock', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide()
  }
  showDockWindow()
})

// Visual Hover-to-Pick Source Overlay
ipcMain.handle('picker:open', () => {
  if (dockWindow && !dockWindow.isDestroyed()) {
    dockWindow.hide()
  }
  createPickerWindow()
})

ipcMain.handle('picker:getVisualData', async () => {
  const primary = screen.getPrimaryDisplay()
  const [rawSources, winRects] = await Promise.all([
    desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    }),
    enumerateVisibleWindows(),
  ])

  const allSources = rawSources.map((s) => ({
    id: s.id,
    name: s.name,
    thumbnail: s.thumbnail.toDataURL(),
    appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
    display_id: s.display_id,
  }))

  const windowItems: Array<{
    hwnd: string
    title: string
    source: (typeof allSources)[number]
    rect: { x: number; y: number; width: number; height: number }
    pixelWidth: number
    pixelHeight: number
  }> = []

  const windowSources = allSources.filter((s) => s.id.startsWith('window:'))

  for (const w of winRects) {
    let matched = windowSources.find((s) => {
      const parts = s.id.split(':')
      return parts[1] === w.hwnd
    })
    if (!matched) {
      const lowerTitle = w.title.toLowerCase()
      matched = windowSources.find(
        (s) =>
          s.name.toLowerCase() === lowerTitle ||
          s.name.toLowerCase().includes(lowerTitle) ||
          lowerTitle.includes(s.name.toLowerCase())
      )
    }
    if (!matched) continue

    let dipRect = { x: w.x, y: w.y, width: w.w, height: w.h }
    try {
      dipRect = screen.screenToDipRect(null, { x: w.x, y: w.y, width: w.w, height: w.h })
    } catch {
      // fallback to raw coords
    }

    const relX = dipRect.x - primary.bounds.x
    const relY = dipRect.y - primary.bounds.y
    if (
      relX + dipRect.width < 10 ||
      relY + dipRect.height < 10 ||
      relX > primary.bounds.width - 10 ||
      relY > primary.bounds.height - 10
    ) {
      continue
    }

    windowItems.push({
      hwnd: w.hwnd,
      title: w.title,
      source: matched,
      rect: {
        x: Math.max(0, relX),
        y: Math.max(0, relY),
        width: Math.min(primary.bounds.width - Math.max(0, relX), dipRect.width),
        height: Math.min(primary.bounds.height - Math.max(0, relY), dipRect.height),
      },
      pixelWidth: w.w,
      pixelHeight: w.h,
    })
  }

  return {
    primaryBounds: primary.bounds,
    windowItems,
    allSources,
  }
})

ipcMain.handle('picker:complete', (_e, result: unknown) => {
  if (pickerWindow && !pickerWindow.isDestroyed()) {
    pickerWindow.close()
  }
  pickerWindow = null
  showDockWindow()
  if (result) {
    safeSend(dockWindow, 'picker:selected', result)
  }
})

// Desktop sources
ipcMain.handle('recorder:getSources', async () => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    })
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      thumbnail: s.thumbnail.toDataURL(),
      appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
      display_id: s.display_id,
    }))
  } catch (err) {
    console.error('[IPC] recorder:getSources failed:', err)
    throw err
  }
})

ipcMain.handle(
  'recorder:prepareDisplayCapture',
  (_e, { sourceId, withAudio }: { sourceId: string; withAudio?: boolean }) => {
    pendingDisplayCaptureSourceId = sourceId || null
    pendingDisplayCaptureAudio = Boolean(withAudio)
    return { ok: true }
  }
)

async function resolveCapturePhysicalRect(
  sourceId?: string,
  displayId?: string
): Promise<{ x: number; y: number; w: number; h: number }> {
  const primary = screen.getPrimaryDisplay()
  const fallbackDip = primary.bounds
  let fallbackPhys = {
    x: fallbackDip.x,
    y: fallbackDip.y,
    w: Math.round(fallbackDip.width * (primary.scaleFactor || 1)),
    h: Math.round(fallbackDip.height * (primary.scaleFactor || 1)),
  }
  try {
    const r = screen.dipToScreenRect(null, fallbackDip)
    fallbackPhys = { x: r.x, y: r.y, w: Math.max(1, r.width), h: Math.max(1, r.height) }
  } catch {
    // keep scaled fallback
  }

  if (!sourceId) return fallbackPhys

  if (sourceId.startsWith('window:')) {
    const hwnd = sourceId.split(':')[1]
    if (hwnd) {
      const wins = await enumerateVisibleWindows().catch(() => [])
      const hit = wins.find((w) => w.hwnd === hwnd)
      if (hit && hit.w > 16 && hit.h > 16) {
        return { x: hit.x, y: hit.y, w: hit.w, h: hit.h }
      }
    }
    return fallbackPhys
  }

  const allDisplays = screen.getAllDisplays()
  const matchedDisplay =
    (displayId ? allDisplays.find((d) => String(d.id) === String(displayId)) : undefined) ??
    primary
  try {
    const r = screen.dipToScreenRect(null, matchedDisplay.bounds)
    return { x: r.x, y: r.y, w: Math.max(1, r.width), h: Math.max(1, r.height) }
  } catch {
    const sf = matchedDisplay.scaleFactor || 1
    return {
      x: Math.round(matchedDisplay.bounds.x * sf),
      y: Math.round(matchedDisplay.bounds.y * sf),
      w: Math.max(1, Math.round(matchedDisplay.bounds.width * sf)),
      h: Math.max(1, Math.round(matchedDisplay.bounds.height * sf)),
    }
  }
}

function getVirtualDesktopPhysicalRect(): { x: number; y: number; w: number; h: number } {
  const displays = screen.getAllDisplays()
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxR = Number.NEGATIVE_INFINITY
  let maxB = Number.NEGATIVE_INFINITY

  for (const d of displays) {
    try {
      const r = screen.dipToScreenRect(null, d.bounds)
      minX = Math.min(minX, r.x)
      minY = Math.min(minY, r.y)
      maxR = Math.max(maxR, r.x + r.width)
      maxB = Math.max(maxB, r.y + r.height)
    } catch {
      const sf = d.scaleFactor || 1
      const rx = Math.round(d.bounds.x * sf)
      const ry = Math.round(d.bounds.y * sf)
      minX = Math.min(minX, rx)
      minY = Math.min(minY, ry)
      maxR = Math.max(maxR, rx + Math.round(d.bounds.width * sf))
      maxB = Math.max(maxB, ry + Math.round(d.bounds.height * sf))
    }
  }

  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, w: 1920, h: 1080 }
  }
  return { x: minX, y: minY, w: Math.max(16, maxR - minX), h: Math.max(16, maxB - minY) }
}

function normalizeCaptureRectForGdi(
  baseRect: { x: number; y: number; w: number; h: number },
  cropRect?: { normX: number; normY: number; normW: number; normH: number } | null
): { x: number; y: number; w: number; h: number } {
  let x = baseRect.x
  let y = baseRect.y
  let w = baseRect.w
  let h = baseRect.h

  if (cropRect && cropRect.normW > 0.02 && cropRect.normH > 0.02) {
    x = baseRect.x + Math.round(cropRect.normX * baseRect.w)
    y = baseRect.y + Math.round(cropRect.normY * baseRect.h)
    w = Math.round(cropRect.normW * baseRect.w)
    h = Math.round(cropRect.normH * baseRect.h)
  }

  const vDesk = getVirtualDesktopPhysicalRect()
  const clampedX = Math.max(vDesk.x, Math.min(vDesk.x + vDesk.w - 16, x))
  const clampedY = Math.max(vDesk.y, Math.min(vDesk.y + vDesk.h - 16, y))
  const availW = Math.max(16, vDesk.x + vDesk.w - clampedX)
  const availH = Math.max(16, vDesk.y + vDesk.h - clampedY)

  const evenW = Math.max(16, Math.floor(Math.min(w, availW) / 2) * 2)
  const evenH = Math.max(16, Math.floor(Math.min(h, availH) / 2) * 2)
  return { x: clampedX, y: clampedY, w: evenW, h: evenH }
}

async function spawnFfmpegGdiSegmentWithFps(
  outputDir: string,
  stamp: string,
  segIndex: number,
  capRect: { x: number; y: number; w: number; h: number },
  syncClockOnFirstFrame: boolean,
  targetFps: 60 | 30
): Promise<{ ok: boolean; proc: ChildProcess | null; segPath: string }> {
  return new Promise((resolve) => {
    const segPath = path.join(outputDir, `.tmp_seg_${stamp}_${segIndex}.mp4`)
    try {
      const ffmpegBin = getFfmpegBinary()
      const proc = spawn(
        ffmpegBin,
        [
          '-y',
          '-f', 'gdigrab',
          '-probesize', '32M',
          '-analyzeduration', '0',
          '-rtbufsize', targetFps === 60 ? '256M' : '128M',
          '-framerate', String(targetFps),
          '-thread_queue_size', targetFps === 60 ? '2048' : '1024',
          '-draw_mouse', '0',
          '-offset_x', String(capRect.x),
          '-offset_y', String(capRect.y),
          '-video_size', `${capRect.w}x${capRect.h}`,
          '-i', 'desktop',
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-tune', 'zerolatency',
          '-threads', '0',
          '-pix_fmt', 'yuv420p',
          segPath,
        ],
        { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true }
      )
      trackChildProcess(proc)

      let settled = false
      let firstFrameSynced = false
      const settle = (ok: boolean) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ ok, proc: ok ? proc : null, segPath })
      }

      const timer = setTimeout(() => {
        if (proc.exitCode === null) {
          if (syncClockOnFirstFrame && !firstFrameSynced) {
            firstFrameSynced = true
            lockTelemetryFrameZero(Date.now())
          }
          settle(true)
        } else {
          settle(false)
        }
      }, 700)

      proc.stderr?.on('data', (chunk: Buffer) => {
        const txt = chunk.toString()
        if (/Press \[q\] to stop|frame=\s*\d+/i.test(txt)) {
          if (syncClockOnFirstFrame && !firstFrameSynced) {
            firstFrameSynced = true
            lockTelemetryFrameZero(Date.now())
          }
          settle(true)
        }
        if (/(real-time buffer|buffer.*full|too full|frame.*drop|i\/o error|conversion failed|error opening)/i.test(txt)) {
          const line = txt.trim().slice(-280)
          console.warn('[FFmpegGDI] Capture warning:', line)
          writeCrashLog('ffmpeg-gdi-warn', line)
        }
      })

      proc.on('error', (err) => {
        console.warn('[FFmpegGDI] Spawn error:', err)
        settle(false)
      })
      proc.on('close', (code) => {
        if (code !== null && code !== 0 && code !== 255 && isRecordingActive && !isStoppingRecording) {
          console.warn('[FFmpegGDI] Segment exited unexpectedly mid-recording with code:', code)
          writeCrashLog('ffmpeg-gdi-unexpected-exit', `exit code=${code}`)
        }
        settle(false)
      })
    } catch {
      resolve({ ok: false, proc: null, segPath })
    }
  })
}

async function spawnFfmpegGdiSegment(
  outputDir: string,
  stamp: string,
  segIndex: number,
  capRect: { x: number; y: number; w: number; h: number },
  syncClockOnFirstFrame: boolean,
  preferredFps: 30 | 60 = 60
): Promise<{ ok: boolean; proc: ChildProcess | null; segPath: string }> {
  if (preferredFps === 30) {
    return spawnFfmpegGdiSegmentWithFps(
      outputDir,
      stamp,
      segIndex,
      capRect,
      syncClockOnFirstFrame,
      30
    )
  }
  const highRes = await spawnFfmpegGdiSegmentWithFps(
    outputDir,
    stamp,
    segIndex,
    capRect,
    syncClockOnFirstFrame,
    60
  )
  if (highRes.ok) return highRes
  return spawnFfmpegGdiSegmentWithFps(
    outputDir,
    stamp,
    segIndex,
    capRect,
    syncClockOnFirstFrame,
    30
  )
}

function gracefulStopFfmpegSegment(proc: ChildProcess | null): Promise<void> {
  if (!proc) return Promise.resolve()
  attachProcessStreamGuards(proc)
  if (proc.exitCode !== null) return Promise.resolve()

  return new Promise((resolve) => {
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      clearTimeout(graceTimer)
      clearTimeout(killTimer)
      resolve()
    }

    // Strictly await 'close' (not 'exit') so stdio pipes and MP4 moov trailer flush completely
    proc.once('close', done)

    try {
      if (proc.stdin && !proc.stdin.destroyed && proc.stdin.writable) {
        proc.stdin.write('q\n', () => {
          try {
            proc.stdin?.end()
          } catch {
            // ignore
          }
        })
      } else {
        proc.kill('SIGTERM')
      }
    } catch {
      try {
        proc.kill('SIGTERM')
      } catch {
        done()
      }
    }

    // Generous 15s grace window so long recordings flush their MP4 trailer cleanly before SIGTERM/kill
    const graceTimer = setTimeout(() => {
      if (proc.exitCode === null) {
        console.warn('[FFmpegGDI] Graceful stop timed out at 15s; sending SIGTERM')
        try {
          proc.kill('SIGTERM')
        } catch {
          // ignore
        }
      }
    }, 15000)

    const killTimer = setTimeout(() => {
      if (proc.exitCode === null) {
        console.warn('[FFmpegGDI] FFmpeg hung past 18s; forcing termination')
        terminateChildProcess(proc, true)
      }
      done()
    }, 18000)
  })
}

async function writeBufferViaStream(filePath: string, data: Buffer): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const finishOk = () => {
      if (settled) return
      settled = true
      resolve()
    }
    const finishErr = (err: unknown) => {
      if (settled) return
      settled = true
      reject(err)
    }

    const stream = fs.createWriteStream(filePath)
    stream.once('error', finishErr)
    stream.once('close', finishOk)
    stream.end(data)
  })
}

async function remuxWebmWithDuration(webmPath: string): Promise<void> {
  if (!webmPath || !fs.existsSync(webmPath)) return
  const fixedPath = `${webmPath}.remux.webm`
  try {
    const ok = await runFfmpegCommand(
      ['-y', '-i', webmPath, '-c', 'copy', fixedPath],
      180000
    )
    if (ok && fs.existsSync(fixedPath) && fs.statSync(fixedPath).size > 256) {
      await waitForOutputFileReady(fixedPath, 3000)
      fs.renameSync(fixedPath, webmPath)
    } else if (fs.existsSync(fixedPath)) {
      fs.unlinkSync(fixedPath)
    }
  } catch (err) {
    console.warn('[WebMRemux] Failed to rewrite duration metadata:', err)
    try {
      if (fs.existsSync(fixedPath)) fs.unlinkSync(fixedPath)
    } catch {
      // ignore
    }
  }
}

async function waitForOutputFileReady(filePath: string, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (fs.existsSync(filePath)) {
        const st = fs.statSync(filePath)
        if (st.size > 0) {
          const fd = fs.openSync(filePath, 'r')
          fs.closeSync(fd)
          return
        }
      }
    } catch {
      // File may still be finalizing/locked on Windows; retry briefly
    }
    await new Promise((r) => setTimeout(r, 80))
  }
}

function runFfmpegCommand(args: string[], timeoutMs = 12000): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    let proc: ChildProcess | null = null
    let stderr = ''
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }
    const timer = setTimeout(() => {
      console.error('[FFmpegMux] Command timed out after', timeoutMs, 'ms:', stderr.slice(-400))
      terminateChildProcess(proc, true)
      finish(false)
    }, timeoutMs)

    try {
      const ffmpegBin = getFfmpegBinary()
      proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
      trackChildProcess(proc)
      proc.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString()
        if (stderr.length > 4000) stderr = stderr.slice(-4000)
      })
      proc.on('error', (err) => {
        console.error('[FFmpegMux] Spawn error:', err)
        finish(false)
      })
      proc.on('close', (code) => {
        if (code !== 0) {
          console.warn('[FFmpegMux] Exited with code', code, stderr.slice(-400))
        }
        finish(code === 0)
      })
    } catch (err) {
      console.error('[FFmpegMux] Failed to invoke FFmpeg:', err)
      finish(false)
    }
  })
}

async function cleanupFfmpegTempFiles(session: FfmpegCaptureSession | null) {
  if (!session) return
  if (session.currentProc) {
    try {
      session.currentProc.kill('SIGKILL')
    } catch {
      // ignore
    }
  }
  const toDelete = [...session.segments]
  if (session.currentSegPath) toDelete.push(session.currentSegPath)
  for (const p of toDelete) {
    try {
      if (p && fs.existsSync(p)) fs.unlinkSync(p)
    } catch {
      // ignore
    }
  }
}

async function finalizeFfmpegCapture(
  session: FfmpegCaptureSession,
  outputDir: string,
  basename: string,
  audioBuffer?: ArrayBuffer | null
): Promise<string> {
  if (session.currentProc) {
    await gracefulStopFfmpegSegment(session.currentProc)
    if (session.currentSegPath) {
      session.segments.push(session.currentSegPath)
    }
    session.currentProc = null
    session.currentSegPath = null
  }

  const validSegs = session.segments.filter((p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).size > 256
    } catch {
      return false
    }
  })
  if (validSegs.length === 0) {
    throw new Error('FFmpeg screen capture produced no valid video segments')
  }

  const finalPath = path.join(outputDir, `${basename}.mp4`)
  let tmpAudioPath: string | null = null
  let concatTxtPath: string | null = null

  try {
    if (audioBuffer && audioBuffer.byteLength > 128) {
      tmpAudioPath = path.join(outputDir, `.tmp_aud_${session.stamp}.webm`)
      await writeBufferViaStream(tmpAudioPath, Buffer.from(audioBuffer))
    }

    let videoSourceInputArgs: string[]
    if (validSegs.length === 1) {
      videoSourceInputArgs = ['-i', validSegs[0]]
    } else {
      concatTxtPath = path.join(outputDir, `.tmp_concat_${session.stamp}.txt`)
      const lines = validSegs.map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
      fs.writeFileSync(concatTxtPath, lines.join('\n'), 'utf-8')
      videoSourceInputArgs = ['-f', 'concat', '-safe', '0', '-i', concatTxtPath]
    }

    if (tmpAudioPath) {
      try {
        // Pad shorter audio streams with silence (-af apad) so -shortest cuts strictly at 0:v:0 end and never truncates video
        const muxOk = await runFfmpegCommand(
          [
            '-y',
            ...videoSourceInputArgs,
            '-i', tmpAudioPath,
            '-map', '0:v:0',
            '-map', '1:a:0',
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-af', 'apad',
            '-shortest',
            '-movflags', '+faststart',
            finalPath,
          ],
          180000
        )
        if (muxOk && fs.existsSync(finalPath) && fs.statSync(finalPath).size > 256) {
          return finalPath
        }
        console.warn('[FFmpegMux] Audio+video mux did not produce valid output; falling back to video-only MP4.')
      } catch (muxErr) {
        console.error('[FFmpegMux] Audio mux failed, falling back cleanly:', muxErr)
      }
    }

    // Video-only faststart remux (or concat) so moov + duration metadata are valid from frame 0
    if (validSegs.length === 1) {
      const fastOk = await runFfmpegCommand(
        [
          '-y',
          '-i', validSegs[0],
          '-c', 'copy',
          '-movflags', '+faststart',
          finalPath,
        ],
        180000
      )
      if (fastOk && fs.existsSync(finalPath) && fs.statSync(finalPath).size > 256) {
        return finalPath
      }
      fs.copyFileSync(validSegs[0], finalPath)
      return finalPath
    }
    const concatOk = await runFfmpegCommand(
      [
        '-y',
        ...videoSourceInputArgs,
        '-c', 'copy',
        '-movflags', '+faststart',
        finalPath,
      ],
      180000
    )
    if (concatOk && fs.existsSync(finalPath) && fs.statSync(finalPath).size > 256) {
      return finalPath
    }
    // Last-resort copy of the primary video segment so Editor always receives a valid file
    fs.copyFileSync(validSegs[0], finalPath)
    return finalPath
  } finally {
    if (tmpAudioPath && fs.existsSync(tmpAudioPath)) {
      try { fs.unlinkSync(tmpAudioPath) } catch { /* ignore */ }
    }
    if (concatTxtPath && fs.existsSync(concatTxtPath)) {
      try { fs.unlinkSync(concatTxtPath) } catch { /* ignore */ }
    }
    for (const seg of session.segments) {
      try {
        if (fs.existsSync(seg)) fs.unlinkSync(seg)
      } catch {
        // ignore
      }
    }
  }
}

// Recording started — try cursor-free FFmpeg gdigrab on Windows, start 60Hz DPI telemetry & HUD
ipcMain.handle(
  'recorder:start',
  async (
    _e,
    payload:
      | string
      | {
          outputDir: string
          fromDock?: boolean
          sourceId?: string
          displayId?: string
          cropRect?: { normX: number; normY: number; normW: number; normH: number } | null
          nativeCursorHidden?: boolean
          preferFfmpegCapture?: boolean
          captureFps?: 30 | 60
          webcamEnabled?: boolean
        }
  ) => {
    const outputDir = typeof payload === 'string' ? payload : payload.outputDir
    const fromDock = typeof payload === 'object' && Boolean(payload?.fromDock)
    const metaObj = typeof payload === 'object' ? payload : undefined

    const basePhysRect = await resolveCapturePhysicalRect(metaObj?.sourceId, metaObj?.displayId)
    const capRect = normalizeCaptureRectForGdi(basePhysRect, metaObj?.cropRect ?? null)

    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true })
    }

    if (ffmpegCapture) {
      await cleanupFfmpegTempFiles(ffmpegCapture)
      ffmpegCapture = null
    }

    let mode: 'ffmpeg' | 'fallback' = 'fallback'
    let nativeCursorHidden = Boolean(metaObj?.nativeCursorHidden)

    activeCaptureMeta = {
      physRect: capRect,
      cropRect: null, // capRect already incorporates cropRect strictly
      nativeCursorHidden,
    }

    isRecordingActive = true
    recordingStartTimeMs = Date.now()
    isFullCamActive = false
    fullCamOpenStartMs = null
    recordedFullCamSegments = []
    console.log('[FullCam] recorder:start -> recordingStartTimeMs =', recordingStartTimeMs)
    updateTrayState()
    applyAppBehaviorSettings()
    // Pre-start & confirm mouse hook is ready BEFORE FFmpeg begins capturing Frame-0
    await startMouseTracker(fromDock)
    registerRecordingAnnotateShortcut()
    if (metaObj?.webcamEnabled) {
      registerRecordingFullCamShortcut()
    }
    broadcastAnnotationTransform()
    broadcastFullCamState()

    const requestedFps: 30 | 60 = metaObj?.captureFps === 30 ? 30 : 60
    const shouldTryFfmpeg =
      process.platform === 'win32' && metaObj?.preferFfmpegCapture !== false
    if (shouldTryFfmpeg) {
      const stamp = `${Date.now()}`
      const segRes = await spawnFfmpegGdiSegment(outputDir, stamp, 0, capRect, true, requestedFps)
      if (segRes.ok && segRes.proc) {
        ffmpegCapture = {
          active: true,
          outputDir,
          stamp,
          capRect,
          captureFps: requestedFps,
          segments: [],
          currentProc: segRes.proc,
          currentSegPath: segRes.segPath,
          segIndex: 0,
        }
        mode = 'ffmpeg'
        nativeCursorHidden = true
        activeCaptureMeta.nativeCursorHidden = true
      } else if (recordingStartTime === 0) {
        lockTelemetryFrameZero(Date.now())
      }
    } else if (recordingStartTime === 0) {
      lockTelemetryFrameZero(Date.now())
    }

    if (fromDock) {
      if (dockWindow && !dockWindow.isDestroyed()) {
        dockWindow.setContentProtection(shouldHideControlsFromCapture())
      }
    } else {
      createHudWindow()
      if (mainWindow && !mainWindow.isMinimized()) {
        mainWindow.minimize()
      }
    }
    return { ok: true, mode, nativeCursorHidden }
  }
)

// Teleprompter & Live Annotation IPC handlers
ipcMain.handle('teleprompter:toggle', () => toggleTeleprompterWindow())
ipcMain.handle('teleprompter:close', () => {
  closeTeleprompterWindow()
})
ipcMain.handle('teleprompter:getState', () => ({
  open: Boolean(
    teleprompterWindow && !teleprompterWindow.isDestroyed() && teleprompterWindow.isVisible()
  ),
}))

ipcMain.handle('annotate:toggle', () => setAnnotationActive(!isAnnotating))
ipcMain.handle('annotate:setActive', (_e, active: boolean) => setAnnotationActive(Boolean(active)))
ipcMain.handle('annotate:getState', () => ({ active: isAnnotating }))
ipcMain.handle('annotate:getCaptureMap', () => computeAnnotationCaptureMap())
ipcMain.handle(
  'annotate:recordItem',
  (
    _e,
    item: {
      id: string
      tool: 'pen' | 'highlighter' | 'circle' | 'arrow' | 'box' | 'step'
      color: string
      strokeWidth: number
      mode: 'fade' | 'hold'
      points?: Array<{ normX: number; normY: number }>
      normX: number
      normY: number
      normW: number
      normH: number
      tailNormX?: number
      tailNormY?: number
      stepNumber?: number
    }
  ) => {
    const startTime =
      recordingStartTime > 0
        ? Math.max(0, Date.now() - recordingStartTime - totalPausedMs)
        : 0
    const endTime = item.mode === 'fade' ? startTime + 3000 : null
    if (isRecordingActive) {
      liveAnnotations.push({
        id: item.id,
        tool: item.tool,
        color: item.color,
        strokeWidth: item.strokeWidth,
        startTime,
        endTime,
        mode: item.mode,
        points: item.points,
        normX: item.normX,
        normY: item.normY,
        normW: item.normW,
        normH: item.normH,
        tailNormX: item.tailNormX,
        tailNormY: item.tailNormY,
        stepNumber: item.stepNumber,
      })
    }
    return { ok: true, startTime, endTime }
  }
)
ipcMain.handle('annotate:undoLast', (_e, id?: string) => {
  if (id) {
    const idx = liveAnnotations.findIndex((a) => a.id === id)
    if (idx !== -1) {
      liveAnnotations.splice(idx, 1)
    }
  } else if (liveAnnotations.length > 0) {
    liveAnnotations.pop()
  }
  return { ok: true }
})
ipcMain.handle('annotate:clearHeld', () => {
  const ts =
    recordingStartTime > 0
      ? Math.max(0, Date.now() - recordingStartTime - totalPausedMs)
      : 0
  for (const item of liveAnnotations) {
    if (item.mode === 'hold' && item.endTime === null) {
      item.endTime = Math.max(item.startTime + 350, ts)
    }
  }
  return { ok: true }
})

// Pause/Resume telemetry timestamp tracking + FFmpeg segment lifecycle
ipcMain.handle('recorder:setPaused', async (_e, paused: boolean) => {
  if (paused && !isRecordingPaused) {
    isRecordingPaused = true
    pauseStartedAt = Date.now()
    if (ffmpegCapture?.active && ffmpegCapture.currentProc) {
      const proc = ffmpegCapture.currentProc
      const segPath = ffmpegCapture.currentSegPath
      ffmpegCapture.currentProc = null
      ffmpegCapture.currentSegPath = null
      await gracefulStopFfmpegSegment(proc)
      if (segPath) ffmpegCapture.segments.push(segPath)
    }
  } else if (!paused && isRecordingPaused) {
    totalPausedMs += Math.max(0, Date.now() - pauseStartedAt)
    isRecordingPaused = false
    pauseStartedAt = 0
    if (ffmpegCapture?.active) {
      ffmpegCapture.segIndex += 1
      const res = await spawnFfmpegGdiSegment(
        ffmpegCapture.outputDir,
        ffmpegCapture.stamp,
        ffmpegCapture.segIndex,
        ffmpegCapture.capRect,
        false,
        ffmpegCapture.captureFps
      )
      if (res.ok && res.proc) {
        ffmpegCapture.currentProc = res.proc
        ffmpegCapture.currentSegPath = res.segPath
      }
    }
  }
})

// Drop Highlight Marker (M) at the current recording timestamp
ipcMain.handle('recorder:dropMarker', () => {
  if (!isRecordingActive) return { ok: false, ts: 0 }
  const effectiveNow = isRecordingPaused ? pauseStartedAt : Date.now()
  const ts = Math.max(0, effectiveNow - recordingStartTime - totalPausedMs)
  mouseEvents.push({ type: 'marker', ts })
  return { ok: true, ts }
})

// Floating HUD sync & command relay
ipcMain.handle('hud:syncState', (_e, payload: unknown) => {
  safeSend(hudWindow, 'hud:state', payload)
})

ipcMain.handle('recording:started', () => {
  if (!isRecordingActive || recordingStartTimeMs <= 0) {
    recordingStartTimeMs = Date.now()
    isFullCamActive = false
    fullCamOpenStartMs = null
    recordedFullCamSegments = []
    broadcastFullCamState()
  }
  console.log('[FullCam] recording:started -> recordingStartTimeMs =', recordingStartTimeMs)
  return { ok: true, recordingStartTimeMs }
})

ipcMain.handle('recording:toggleFullCam', () => {
  return toggleFullCamInMain()
})

ipcMain.handle('recorder:toggleFullCam', () => {
  return toggleFullCamInMain()
})

ipcMain.handle('recording:getFullCamSegments', () => {
  const finalMs = Math.round(getCurrentRecordingClockMs())
  if (isFullCamActive) {
    finalizeOpenFullCamSegment(finalMs)
    broadcastFullCamState()
  }
  const valid = recordedFullCamSegments.filter((seg) => seg.endTime > seg.startTime + 50)
  console.log('[FullCam] recording:getFullCamSegments returning:', JSON.stringify(valid))
  return [...valid]
})

ipcMain.handle(
  'hud:command',
  (_e, command: 'stop' | 'toggle-pause' | 'drop-marker' | 'toggle-full-cam') => {
    if (command === 'toggle-full-cam') {
      toggleFullCamInMain()
      return
    }
    safeSend(dockWindow, 'hud:command', command)
    safeSend(mainWindow, 'hud:command', command)
  }
)

let activeStopPromise: Promise<{
  videoPath: string
  eventsPath: string
  camPath: string | null
  fromDock: boolean
}> | null = null

// Recording stopped — finalize media/events, ensure Main Window FIRST, hide overlays, open Studio Editor
ipcMain.handle(
  'recorder:stop',
  async (
    _e,
    {
      blob,
      camBlob,
      outputDir,
      basename,
      fromDock,
      nativeCursorHidden,
      fullCamSegments,
    }: {
      blob: ArrayBuffer
      camBlob?: ArrayBuffer | null
      outputDir: string
      basename: string
      fromDock?: boolean
      nativeCursorHidden?: boolean
      fullCamSegments?: Array<{ id: string; startTime: number; endTime: number }>
    }
  ) => {
    if (isStoppingRecording && activeStopPromise) {
      return activeStopPromise
    }

    isStoppingRecording = true
    activeStopPromise = (async () => {
      try {
        try { stopMouseTracker() } catch (e) { console.warn('[Stop] stopMouseTracker error:', e) }
        try { unregisterRecordingAnnotateShortcut() } catch (e) { console.warn('[Stop] unregisterShortcut error:', e) }
        try { unregisterRecordingFullCamShortcut() } catch (e) { console.warn('[Stop] unregisterFullCamShortcut error:', e) }
        if (annotateWindow && !annotateWindow.isDestroyed()) {
          try {
            annotateWindow.setIgnoreMouseEvents(true, { forward: true })
          } catch {
            // ignore
          }
        }

        const activeFfmpeg = ffmpegCapture
        ffmpegCapture = null

        if (isRecordingPaused && pauseStartedAt > 0) {
          totalPausedMs += Math.max(0, Date.now() - pauseStartedAt)
          isRecordingPaused = false
          pauseStartedAt = 0
        }

        isRecordingActive = false
        try { updateTrayState() } catch { /* ignore */ }
        try { applyAppBehaviorSettings() } catch { /* ignore */ }

        if (!fs.existsSync(outputDir)) {
          fs.mkdirSync(outputDir, { recursive: true })
        }

        const eventsPath = path.join(outputDir, `${basename}_events.json`)
        let camPath: string | null = null

        if (camBlob && camBlob.byteLength > 64) {
          try {
            camPath = path.join(outputDir, `${basename}_cam.webm`)
            await writeBufferViaStream(camPath, Buffer.from(camBlob))
            await remuxWebmWithDuration(camPath)
          } catch (camErr) {
            console.warn('[Stop] Failed to write webcam track, continuing screen-only:', camErr)
            camPath = null
          }
        }

        const primary = screen.getPrimaryDisplay()
        const originMs = recordingStartTime > 0 ? recordingStartTime : recordingStartTimeMs
        const wallDurationMs = originMs > 0 ? Math.max(0, Date.now() - originMs - totalPausedMs) : 0

        const capW = Math.max(1, activeCaptureMeta.physRect.w)
        const capH = Math.max(1, activeCaptureMeta.physRect.h)

        let videoPath: string
        let cursorHiddenFlag: boolean

        if (activeFfmpeg?.active) {
          try {
            videoPath = await finalizeFfmpegCapture(activeFfmpeg, outputDir, basename, blob)
            cursorHiddenFlag = true
          } catch (ffErr) {
            console.error('[Stop] FFmpeg finalization error:', ffErr)
            writeCrashLog('recorder:stop-ffmpeg-fallback', ffErr)
            if (blob && blob.byteLength > 256) {
              videoPath = path.join(outputDir, `${basename}.webm`)
              await writeBufferViaStream(videoPath, Buffer.from(blob))
              await remuxWebmWithDuration(videoPath)
              cursorHiddenFlag = Boolean(nativeCursorHidden)
            } else {
              throw ffErr
            }
          }
        } else {
          videoPath = path.join(outputDir, `${basename}.webm`)
          await writeBufferViaStream(videoPath, Buffer.from(blob))
          await remuxWebmWithDuration(videoPath)
          cursorHiddenFlag =
            typeof nativeCursorHidden === 'boolean'
              ? nativeCursorHidden
              : activeCaptureMeta.nativeCursorHidden
        }

        // Wait until the final remuxed media file is flushed, >0 bytes, and its write handle is closed
        await waitForOutputFileReady(videoPath, 5000)

        const probedDurationSec = await probeMediaDurationSec(videoPath)
        const durationMs =
          probedDurationSec && Number.isFinite(probedDurationSec) && probedDurationSec > 0
            ? Math.max(wallDurationMs, Math.round(probedDurationSec * 1000))
            : wallDurationMs

        if (isFullCamActive) {
          finalizeOpenFullCamSegment(durationMs)
        }
        const mainSegmentsSnapshot = [...recordedFullCamSegments]
        isFullCamActive = false
        fullCamOpenStartMs = null
        recordedFullCamSegments = []
        recordingStartTimeMs = 0
        broadcastFullCamState()

        const finalizedLiveAnnotations = liveAnnotations.map((item) => ({
          ...item,
          endTime:
            item.endTime === null ? Math.max(durationMs, item.startTime + 400) : item.endTime,
        }))

        const sourceFullCamSegments =
          mainSegmentsSnapshot.length > 0
            ? mainSegmentsSnapshot
            : Array.isArray(fullCamSegments)
            ? fullCamSegments
            : []
        const finalizedFullCamSegments = sourceFullCamSegments
          .filter(
            (seg) =>
              seg &&
              typeof seg.id === 'string' &&
              Number.isFinite(seg.startTime) &&
              Number.isFinite(seg.endTime)
          )
          .map((seg) => {
            const startTime = Math.max(0, Math.min(durationMs, Math.round(seg.startTime)))
            const endTime = Math.max(startTime, Math.min(durationMs, Math.round(seg.endTime)))
            return { id: seg.id, startTime, endTime }
          })
          .filter((seg) => seg.endTime > seg.startTime + 50)

        console.log(
          '[FullCam] Saving fullCamSegments to events.json:',
          JSON.stringify(finalizedFullCamSegments)
        )

        fs.writeFileSync(
          eventsPath,
          JSON.stringify(
            {
              recordingStart: recordingStartTime,
              durationMs,
              screenWidth: capW || primary.bounds.width,
              screenHeight: capH || primary.bounds.height,
              nativeCursorHidden: cursorHiddenFlag,
              camPath,
              events: mouseEvents,
              liveAnnotations: finalizedLiveAnnotations,
              fullCamSegments: finalizedFullCamSegments,
            },
            null,
            2
          )
        )

        // Ensure & show Main Studio Window FIRST before hiding overlays, then open Editor
        openRecordingInEditor({ videoPath, eventsPath, camPath })

        return { videoPath, eventsPath, camPath, fromDock: Boolean(fromDock) }
      } catch (stopErr) {
        writeCrashLog('recorder:stop', stopErr)
        if (mainWindow && !mainWindow.isDestroyed()) {
          showAndFocusWindow()
        } else {
          showDockWindow()
        }
        try { closeHudWindow(false) } catch { /* ignore */ }
        try { closeAnnotateWindow(false) } catch { /* ignore */ }
        try { closeTeleprompterWindow(false) } catch { /* ignore */ }
        throw stopErr
      } finally {
        isStoppingRecording = false
        activeStopPromise = null
      }
    })()

    return activeStopPromise
  }
)

// Ensure state & window recover cleanly if recording fails before stop
ipcMain.handle('recorder:abort', async (_e, fromDock = false) => {
  isStoppingRecording = false
  try { stopMouseTracker() } catch { /* ignore */ }
  if (ffmpegCapture) {
    try { await cleanupFfmpegTempFiles(ffmpegCapture) } catch { /* ignore */ }
    ffmpegCapture = null
  }
  try { unregisterRecordingAnnotateShortcut() } catch { /* ignore */ }
  try { unregisterRecordingFullCamShortcut() } catch { /* ignore */ }
  isRecordingActive = false
  isRecordingPaused = false
  recordingStartTimeMs = 0
  totalPausedMs = 0
  isFullCamActive = false
  fullCamOpenStartMs = null
  recordedFullCamSegments = []
  broadcastFullCamState()
  try { updateTrayState() } catch { /* ignore */ }
  try { applyAppBehaviorSettings() } catch { /* ignore */ }
  if (fromDock) {
    if (dockWindow && !dockWindow.isDestroyed()) {
      dockWindow.setContentProtection(false)
    }
    showDockWindow()
  } else {
    showAndFocusWindow()
  }
  try { closeHudWindow(false) } catch { /* ignore */ }
  try { closeAnnotateWindow(false) } catch { /* ignore */ }
  try { closeTeleprompterWindow(false) } catch { /* ignore */ }
})

// Open folder in Explorer
ipcMain.handle('shell:openFolder', (_e, folderPath: string) => {
  try {
    if (folderPath && !fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true })
    }
  } catch {
    // ignore
  }
  shell.openPath(folderPath)
})

// Get the default recordings path
ipcMain.handle('app:getRecordingsPath', () => {
  return getDefaultRecordingsDir()
})

ipcMain.handle('app:getStorageInfo', () => {
  const recordingsDir = getDefaultRecordingsDir()
  const projectsDir = path.join(recordingsDir, 'exports')
  const rawName = app.getName()
  const appName =
    rawName &&
    rawName.toLowerCase() !== 'electron' &&
    !LEGACY_APP_NAMES.some((n) => n.toLowerCase() === rawName.toLowerCase())
      ? rawName
      : APP_NAME
  return {
    recordingsDir,
    projectsDir,
    appName,
    appId: APP_ID,
    appVersion: app.getVersion() || '1.0.0',
  }
})

ipcMain.handle('app:pickRecordingsFolder', async () => {
  const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
  const res = targetWin
    ? await dialog.showOpenDialog(targetWin, {
        title: 'Choose Recordings Folder',
        defaultPath: getDefaultRecordingsDir(),
        properties: ['openDirectory', 'createDirectory'],
      })
    : await dialog.showOpenDialog({
        title: 'Choose Recordings Folder',
        defaultPath: getDefaultRecordingsDir(),
        properties: ['openDirectory', 'createDirectory'],
      })
  if (res.canceled || res.filePaths.length === 0) return null
  return res.filePaths[0]
})

// Load/Save persistent global studio settings in userData/settings.json
ipcMain.handle('settings:load', () => {
  return readAppSettingsSync()
})

ipcMain.handle('settings:save', (_e, prefs: unknown) => {
  try {
    const file = getAppSettingsFilePath()
    const existing = readAppSettingsSync() ?? {}
    const merged = {
      ...existing,
      ...(prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {}),
    }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(merged, null, 2), 'utf-8')
    applyAppBehaviorSettings(merged)
    return { ok: true }
  } catch (err) {
    console.warn('[Settings] Failed to write userData/settings.json:', err)
    return { ok: false }
  }
})

type GroqWhisperModel = 'whisper-large-v3-turbo' | 'whisper-large-v3'

function normalizeGroqModel(raw: unknown): GroqWhisperModel {
  return raw === 'whisper-large-v3' ? 'whisper-large-v3' : 'whisper-large-v3-turbo'
}

ipcMain.handle('settings:getGroqConfig', () => {
  const cfg = readAppSettingsSync() ?? {}
  return {
    apiKey: typeof cfg.groqApiKey === 'string' ? cfg.groqApiKey : '',
    model: normalizeGroqModel(cfg.groqModel),
    language: typeof cfg.groqLanguage === 'string' && cfg.groqLanguage ? cfg.groqLanguage : 'auto',
  }
})

ipcMain.handle(
  'settings:saveGroqConfig',
  (
    _e,
    payload: { apiKey?: unknown; model?: unknown; language?: unknown } | null
  ) => {
    try {
      const file = getAppSettingsFilePath()
      const existing = readAppSettingsSync() ?? {}
      const next: Record<string, unknown> = { ...existing }
      if (payload && typeof payload.apiKey === 'string') {
        next.groqApiKey = payload.apiKey.trim()
      }
      if (payload && payload.model !== undefined) {
        next.groqModel = normalizeGroqModel(payload.model)
      }
      if (payload && typeof payload.language === 'string') {
        next.groqLanguage = payload.language.trim() || 'auto'
      }
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf-8')
      return { ok: true }
    } catch (err) {
      console.warn('[Settings] Failed to save Groq config:', err)
      return { ok: false, error: 'Failed to save settings.' }
    }
  }
)

ipcMain.handle('shell:openExternalUrl', async (_e, url: string) => {
  try {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url)
      return { ok: true }
    }
  } catch {
    // ignore
  }
  return { ok: false }
})

ipcMain.handle('theme:getMode', () => {
  const cfg = readAppSettingsSync()
  return resolveThemePair(cfg?.themeMode)
})

ipcMain.handle('settings:setTheme', (_e, mode: 'light' | 'dark' | 'system') => {
  try {
    const valid = mode === 'light' || mode === 'system' || mode === 'dark' ? mode : 'dark'
    nativeTheme.themeSource = valid
    broadcastThemeState(valid)
    return { ok: true, isDark: nativeTheme.shouldUseDarkColors }
  } catch {
    return { ok: false, isDark: true }
  }
})

ipcMain.handle('settings:setTaskbarVisible', (_e, visible: boolean) => {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setSkipTaskbar(!visible)
    }
    return { ok: true }
  } catch {
    return { ok: false }
  }
})

ipcMain.handle('settings:setLoginItem', (_e, enabled: boolean) => {
  try {
    if (isDev) {
      // Safely guard in Electron dev mode so electron.exe doesn't register an unpackaged dev entry
      return { ok: true, openAtLogin: Boolean(enabled) }
    }
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      openAsHidden: true,
      path: process.execPath,
    })
    return { ok: true, openAtLogin: app.getLoginItemSettings().openAtLogin }
  } catch (err) {
    console.warn('[Settings] setLoginItemSettings warning:', err)
    return { ok: false, openAtLogin: false }
  }
})

ipcMain.handle('settings:getMediaPermissions', () => {
  const safeStatus = (mediaType: 'microphone' | 'camera'): string => {
    try {
      return systemPreferences.getMediaAccessStatus(mediaType) || 'unknown'
    } catch {
      return 'unknown'
    }
  }
  return {
    micStatus: safeStatus('microphone'),
    camStatus: safeStatus('camera'),
    platform: process.platform,
  }
})

ipcMain.handle('settings:openSystemPrivacy', async (_e, kind: 'microphone' | 'camera' | 'screen') => {
  try {
    if (process.platform === 'win32') {
      const target =
        kind === 'camera'
          ? 'ms-settings:privacy-webcam'
          : kind === 'microphone'
          ? 'ms-settings:privacy-microphone'
          : 'ms-settings:privacy'
      await shell.openExternal(target)
      return { ok: true }
    }
    if (process.platform === 'darwin') {
      const target =
        kind === 'camera'
          ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera'
          : kind === 'microphone'
          ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
          : 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      await shell.openExternal(target)
      return { ok: true }
    }
    return { ok: false }
  } catch {
    return { ok: false }
  }
})

// ── GitHub Releases Auto-Updater (Packaged builds only) ─────────────────────
interface UpdaterStatePayload {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  currentVersion: string
  isPackaged: boolean
  version?: string
  percent?: number
  releaseNotes?: string
  error?: string
}

let updaterInitialized = false
let latestUpdaterState: UpdaterStatePayload = {
  status: 'idle',
  currentVersion: app.getVersion() || '1.0.0',
  isPackaged: app.isPackaged,
}

function broadcastUpdaterState(patch: Partial<UpdaterStatePayload>) {
  latestUpdaterState = {
    ...latestUpdaterState,
    ...patch,
    currentVersion: app.getVersion() || '1.0.0',
    isPackaged: app.isPackaged,
  }
  safeSend(mainWindow, 'updater:status', latestUpdaterState)
}

function normalizeReleaseNotes(notes: unknown): string | undefined {
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes
      .map((entry) =>
        entry && typeof entry === 'object' && typeof (entry as { note?: unknown }).note === 'string'
          ? (entry as { note: string }).note
          : ''
      )
      .filter(Boolean)
      .join('\n')
  }
  return undefined
}

function setupAutoUpdater() {
  if (updaterInitialized || !app.isPackaged) return
  updaterInitialized = true

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdaterState({ status: 'checking', error: undefined })
  })

  autoUpdater.on('update-available', (info) => {
    const releaseNotes = normalizeReleaseNotes(info?.releaseNotes)
    broadcastUpdaterState({
      status: 'available',
      version: info?.version,
      releaseNotes,
      percent: 0,
      error: undefined,
    })
    safeSend(mainWindow, 'updater:update-available', {
      version: info?.version,
      releaseNotes,
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    broadcastUpdaterState({
      status: 'not-available',
      version: info?.version || app.getVersion() || '1.0.0',
      error: undefined,
    })
    safeSend(mainWindow, 'updater:update-not-available', {
      version: info?.version || app.getVersion() || '1.0.0',
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0)))
    broadcastUpdaterState({
      status: 'downloading',
      percent,
      error: undefined,
    })
    safeSend(mainWindow, 'updater:download-progress', {
      percent,
      transferred: progress?.transferred ?? 0,
      total: progress?.total ?? 0,
      bytesPerSecond: progress?.bytesPerSecond ?? 0,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    broadcastUpdaterState({
      status: 'downloaded',
      version: info?.version || latestUpdaterState.version,
      percent: 100,
      error: undefined,
    })
    safeSend(mainWindow, 'updater:update-downloaded', {
      version: info?.version || latestUpdaterState.version,
    })
  })

  autoUpdater.on('error', (err) => {
    const message = err instanceof Error ? err.message : String(err || 'Update error')
    console.warn('[Updater] Error:', message)
    broadcastUpdaterState({
      status: 'error',
      error: message,
    })
    safeSend(mainWindow, 'updater:error', { message })
  })
}

ipcMain.handle('updater:getStatus', () => {
  return {
    ...latestUpdaterState,
    currentVersion: app.getVersion() || '1.0.0',
    isPackaged: app.isPackaged,
  }
})

ipcMain.handle('updater:check', async (_e, channel: 'stable' | 'beta' = 'stable') => {
  const currentVersion = app.getVersion() || '1.0.0'
  if (!app.isPackaged) {
    return {
      ok: true,
      packaged: false,
      currentVersion,
      latestVersion: currentVersion,
      upToDate: true,
      checkedAtMs: Date.now(),
      channel,
    }
  }
  try {
    setupAutoUpdater()
    autoUpdater.allowPrerelease = channel === 'beta'
    const result = await autoUpdater.checkForUpdates()
    const nextVer = result?.updateInfo?.version || currentVersion
    const upToDate = nextVer === currentVersion && latestUpdaterState.status !== 'available'
    return {
      ok: true,
      packaged: true,
      currentVersion,
      latestVersion: nextVer,
      upToDate,
      checkedAtMs: Date.now(),
      channel,
    }
  } catch (err) {
    return {
      ok: false,
      packaged: true,
      currentVersion,
      latestVersion: currentVersion,
      upToDate: true,
      checkedAtMs: Date.now(),
      channel,
      error: err instanceof Error ? err.message : 'Failed to check for updates.',
    }
  }
})

ipcMain.handle('updater:download', async () => {
  if (!app.isPackaged) {
    return { ok: false, error: 'Updates can only be downloaded in packaged builds.' }
  }
  try {
    setupAutoUpdater()
    broadcastUpdaterState({ status: 'downloading', percent: 0, error: undefined })
    await autoUpdater.downloadUpdate()
    return { ok: true }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Download failed.'
    broadcastUpdaterState({ status: 'error', error: message })
    return { ok: false, error: message }
  }
})

ipcMain.handle('updater:install', () => {
  if (!app.isPackaged) {
    return { ok: false }
  }
  isQuitting = true
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true)
  })
  return { ok: true }
})

ipcMain.handle('settings:checkUpdates', async (_e, channel: 'stable' | 'beta' = 'stable') => {
  const currentVersion = app.getVersion() || '1.0.0'
  if (!app.isPackaged) {
    await new Promise((r) => setTimeout(r, 250))
    return {
      currentVersion,
      latestVersion: currentVersion,
      upToDate: true,
      checkedAtMs: Date.now(),
      channel,
    }
  }
  try {
    setupAutoUpdater()
    autoUpdater.allowPrerelease = channel === 'beta'
    const result = await autoUpdater.checkForUpdates()
    const nextVer = result?.updateInfo?.version || currentVersion
    return {
      currentVersion,
      latestVersion: nextVer,
      upToDate: nextVer === currentVersion && latestUpdaterState.status !== 'available',
      checkedAtMs: Date.now(),
      channel,
    }
  } catch {
    return {
      currentVersion,
      latestVersion: currentVersion,
      upToDate: true,
      checkedAtMs: Date.now(),
      channel,
    }
  }
})

// List saved & imported projects in active, fallback, and legacy recordings folders for the Studio Library
ipcMain.handle('recordings:list', async () => {
  const primaryDir = getDefaultRecordingsDir()
  const fallbackDir = getFallbackRecordingsDir()
  const scanDirs = Array.from(
    new Set([primaryDir, fallbackDir, ...getLegacyFallbackRecordingsDirs()])
  )
  const seenVideoPaths = new Set<string>()
  const toMediaUrl = (p: string) =>
    `local-media://media?path=${encodeURIComponent(p)}`

  const items: Array<{
    id: string
    name: string
    videoPath: string
    eventsPath: string
    camPath: string | null
    videoUrl: string
    thumbnailUrl: string | null
    folder: string
    createdAtMs: number
    lastEditedMs: number
    durationMs: number
    sizeBytes: number
    hasWebcam: boolean
    displayTitle?: string | null
  }> = []

  for (const dir of scanDirs) {
    if (!fs.existsSync(dir)) continue
    const thumbsDir = path.join(dir, '.thumbs')
    const entries = fs.readdirSync(dir, { withFileTypes: true })

    for (const entry of entries) {
      if (!entry.isFile()) continue
      const lower = entry.name.toLowerCase()
      if (!lower.endsWith('.webm') && !lower.endsWith('.mp4')) continue
      if (lower.endsWith('_cam.webm') || lower.startsWith('.tmp_')) continue

      const videoPath = path.join(dir, entry.name)
      const normKey = path.resolve(videoPath).toLowerCase()
      if (seenVideoPaths.has(normKey)) continue
      seenVideoPaths.add(normKey)

      const extLen = lower.endsWith('.webm') ? 5 : 4
      const baseName = entry.name.slice(0, -extLen)
      const eventsPath = path.join(dir, `${baseName}_events.json`)
      const projectPath = path.join(dir, `${baseName}_project.json`)
      const defaultCamPath = path.join(dir, `${baseName}_cam.webm`)
      const thumbPath = path.join(thumbsDir, `${baseName}.jpg`)

      let stat: fs.Stats
      try {
        stat = fs.statSync(videoPath)
      } catch {
        continue
      }

      let durationMs = 0
      let camPath: string | null = fs.existsSync(defaultCamPath) ? defaultCamPath : null
      let displayTitle: string | null = null
      let lastEditedMs = stat.mtimeMs

      if (fs.existsSync(eventsPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(eventsPath, 'utf-8'))
          if (typeof parsed?.durationMs === 'number' && Number.isFinite(parsed.durationMs)) {
            durationMs = parsed.durationMs
          }
          if (typeof parsed?.camPath === 'string' && fs.existsSync(parsed.camPath)) {
            camPath = parsed.camPath
          }
          if (typeof parsed?.displayName === 'string' && parsed.displayName.trim()) {
            displayTitle = parsed.displayName.trim()
          }
          const evStat = fs.statSync(eventsPath)
          lastEditedMs = Math.max(lastEditedMs, evStat.mtimeMs)
        } catch {
          // ignore malformed json
        }
      }

      if (fs.existsSync(projectPath)) {
        try {
          const proj = JSON.parse(fs.readFileSync(projectPath, 'utf-8'))
          if (typeof proj?.projectTitle === 'string' && proj.projectTitle.trim()) {
            displayTitle = proj.projectTitle.trim()
          }
          const pStat = fs.statSync(projectPath)
          lastEditedMs = Math.max(lastEditedMs, pStat.mtimeMs)
        } catch {
          // ignore malformed project json
        }
      }

      items.push({
        id: baseName,
        name: entry.name,
        videoPath,
        eventsPath,
        camPath,
        videoUrl: toMediaUrl(videoPath),
        thumbnailUrl: fs.existsSync(thumbPath) ? toMediaUrl(thumbPath) : null,
        folder: dir,
        createdAtMs: stat.birthtimeMs || stat.mtimeMs,
        lastEditedMs,
        durationMs,
        sizeBytes: stat.size,
        hasWebcam: Boolean(camPath && fs.existsSync(camPath)),
        displayTitle,
      })
    }
  }

  items.sort((a, b) => b.createdAtMs - a.createdAtMs)
  return items
})

// List rendered .mp4 exports inside recordings/exports/ (including fallback & legacy dirs)
ipcMain.handle('recordings:listExports', async () => {
  const primaryDir = getDefaultRecordingsDir()
  const fallbackDir = getFallbackRecordingsDir()
  const scanRoots = Array.from(
    new Set([primaryDir, fallbackDir, ...getLegacyFallbackRecordingsDirs()])
  )
  const seenExportPaths = new Set<string>()
  const toMediaUrl = (p: string) =>
    `local-media://media?path=${encodeURIComponent(p)}`

  const out: Array<{
    id: string
    name: string
    filePath: string
    folder: string
    videoUrl: string
    thumbnailUrl: string | null
    createdAtMs: number
    sizeBytes: number
  }> = []

  for (const dir of scanRoots) {
    const exportsDir = path.join(dir, 'exports')
    if (!fs.existsSync(exportsDir)) continue

    const thumbsDir = path.join(dir, '.thumbs')
    const primaryThumbsDir = path.join(primaryDir, '.thumbs')
    const entries = fs.readdirSync(exportsDir, { withFileTypes: true })

    for (const entry of entries) {
      if (!entry.isFile()) continue
      const lower = entry.name.toLowerCase()
      if (!lower.endsWith('.mp4') || lower.startsWith('.tmp_')) continue
      const filePath = path.join(exportsDir, entry.name)
      const normKey = path.resolve(filePath).toLowerCase()
      if (seenExportPaths.has(normKey)) continue
      seenExportPaths.add(normKey)

      let stat: fs.Stats
      try {
        stat = fs.statSync(filePath)
      } catch {
        continue
      }
      const id = `exp_${entry.name.slice(0, -4)}`
      const thumbPath = path.join(thumbsDir, `${id}.jpg`)
      const primaryThumbPath = path.join(primaryThumbsDir, `${id}.jpg`)
      const resolvedThumb = fs.existsSync(thumbPath)
        ? thumbPath
        : fs.existsSync(primaryThumbPath)
        ? primaryThumbPath
        : null
      out.push({
        id,
        name: entry.name,
        filePath,
        folder: exportsDir,
        videoUrl: toMediaUrl(filePath),
        thumbnailUrl: resolvedThumb ? toMediaUrl(resolvedThumb) : null,
        createdAtMs: stat.birthtimeMs || stat.mtimeMs,
        sizeBytes: stat.size,
      })
    }
  }

  out.sort((a, b) => b.createdAtMs - a.createdAtMs)
  return out
})

// Persist cached JPEG thumbnail under recordings/.thumbs/<id>.jpg
ipcMain.handle(
  'recordings:saveThumbnail',
  async (_e, { id, jpegBytes }: { id: string; jpegBytes: Uint8Array }) => {
    const dir = getDefaultRecordingsDir()
    const thumbsDir = path.join(dir, '.thumbs')
    if (!fs.existsSync(thumbsDir)) {
      fs.mkdirSync(thumbsDir, { recursive: true })
    }
    const safeId = id.replace(/[^a-zA-Z0-9._-]/g, '_')
    const thumbPath = path.join(thumbsDir, `${safeId}.jpg`)
    fs.writeFileSync(thumbPath, Buffer.from(jpegBytes))
    return `local-media://media?path=${encodeURIComponent(thumbPath)}`
  }
)

// Open native file picker to import an external .mp4 / .webm into recordings/
ipcMain.handle('recordings:import', async () => {
  const win = mainWindow ?? BrowserWindow.getFocusedWindow() ?? undefined
  const res = await dialog.showOpenDialog(win as BrowserWindow, {
    title: `Import Video into ${APP_NAME} Library`,
    filters: [{ name: 'Video Files', extensions: ['mp4', 'webm'] }],
    properties: ['openFile'],
  })
  if (res.canceled || !res.filePaths?.length) {
    return { ok: false as const }
  }

  const srcPath = res.filePaths[0]
  if (!fs.existsSync(srcPath)) {
    return { ok: false as const }
  }

  const dir = getDefaultRecordingsDir()
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  const ext = path.extname(srcPath).toLowerCase() === '.mp4' ? '.mp4' : '.webm'
  const origBase = path.basename(srcPath, path.extname(srcPath))
  const cleanSlug = origBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'video'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const baseName = `imp_${stamp}_${cleanSlug}`
  const destVideoPath = path.join(dir, `${baseName}${ext}`)
  const destEventsPath = path.join(dir, `${baseName}_events.json`)

  fs.copyFileSync(srcPath, destVideoPath)
  fs.writeFileSync(
    destEventsPath,
    JSON.stringify(
      {
        recordingStart: Date.now(),
        durationMs: 0,
        screenWidth: 1920,
        screenHeight: 1080,
        camPath: null,
        displayName: origBase,
        events: [],
      },
      null,
      2
    )
  )

  return {
    ok: true as const,
    videoPath: destVideoPath,
    eventsPath: destEventsPath,
    name: origBase,
  }
})

async function safeUnlinkWithRetry(target: string, retries = 8, delayMs = 80): Promise<void> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await fs.promises.unlink(target)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') return
      if ((code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') && attempt < retries) {
        await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)))
        continue
      }
      return
    }
  }
}

// Delete a recording (or export) and its associated telemetry, webcam & thumbnail files
ipcMain.handle(
  'recordings:delete',
  async (
    _e,
    { videoPath, eventsPath, camPath }: { videoPath: string; eventsPath?: string; camPath?: string | null }
  ) => {
    const primaryDir = path.resolve(getDefaultRecordingsDir())
    const fallbackDir = path.resolve(getFallbackRecordingsDir())
    const legacyDirs = getLegacyFallbackRecordingsDirs().map((d) => path.resolve(d))
    const uniqueDirs = Array.from(new Set([primaryDir, fallbackDir, ...legacyDirs]))
    const allowedRoots = uniqueDirs.map((root) =>
      process.platform === 'win32' ? root.toLowerCase() : root
    )
    const isAllowedPath = (resolved: string) => {
      const cmp = process.platform === 'win32' ? resolved.toLowerCase() : resolved
      return allowedRoots.some((root) => cmp === root || cmp.startsWith(root + path.sep))
    }

    const targets: string[] = []
    const queueDelete = (target?: string | null) => {
      if (!target) return
      const resolved = path.resolve(target)
      if (!isAllowedPath(resolved)) return
      targets.push(resolved)
    }

    queueDelete(videoPath)
    queueDelete(eventsPath)
    queueDelete(camPath)

    if (videoPath) {
      const base = path.basename(videoPath, path.extname(videoPath))
      queueDelete(videoPath.replace(/\.(webm|mp4)$/i, '_project.json'))
      for (const root of uniqueDirs) {
        const thumbsDir = path.join(root, '.thumbs')
        queueDelete(path.join(thumbsDir, `${base}.jpg`))
        queueDelete(path.join(thumbsDir, `exp_${base}.jpg`))
      }
    }

    await Promise.all(targets.map((t) => safeUnlinkWithRetry(t)))
    return { ok: true }
  }
)

// Companion rec_<timestamp>_project.json auto-save & restore
function getCompanionProjectPath(videoPath: string): string {
  return videoPath.replace(/\.(webm|mp4)$/i, '_project.json')
}

ipcMain.handle(
  'project:saveState',
  async (_e, { videoPath, state }: { videoPath: string; state: unknown }) => {
    if (!videoPath) return { ok: false }
    const projPath = getCompanionProjectPath(videoPath)
    try {
      fs.writeFileSync(projPath, JSON.stringify(state, null, 2), 'utf-8')
      return { ok: true, projectPath: projPath }
    } catch (err) {
      console.warn('[Project] Failed to save companion project JSON:', err)
      return { ok: false }
    }
  }
)

ipcMain.handle('project:loadState', async (_e, videoPath: string) => {
  if (!videoPath) return null
  const projPath = getCompanionProjectPath(videoPath)
  if (!fs.existsSync(projPath)) return null
  try {
    const raw = JSON.parse(fs.readFileSync(projPath, 'utf-8'))
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
})

// Load recorded video URL, optional webcam URL, and sanitized telemetry JSON for the Editor
ipcMain.handle(
  'editor:loadSession',
  async (_e, { videoPath, eventsPath }: { videoPath: string; eventsPath: string }) => {
    if (!videoPath || !fs.existsSync(videoPath)) {
      throw new Error(`Recording video file not found: ${videoPath}`)
    }

    let parsed: Record<string, unknown> = {}
    if (eventsPath && fs.existsSync(eventsPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(eventsPath, 'utf-8'))
        if (raw && typeof raw === 'object') {
          parsed = raw as Record<string, unknown>
        }
      } catch (err) {
        console.warn('[Editor] Failed to parse events JSON:', err)
      }
    }

    const telemetry = {
      recordingStart: typeof parsed.recordingStart === 'number' ? parsed.recordingStart : 0,
      durationMs:
        typeof parsed.durationMs === 'number' && Number.isFinite(parsed.durationMs)
          ? parsed.durationMs
          : 0,
      screenWidth:
        typeof parsed.screenWidth === 'number' && parsed.screenWidth > 0
          ? parsed.screenWidth
          : 1920,
      screenHeight:
        typeof parsed.screenHeight === 'number' && parsed.screenHeight > 0
          ? parsed.screenHeight
          : 1080,
      nativeCursorHidden:
        typeof parsed.nativeCursorHidden === 'boolean' ? parsed.nativeCursorHidden : false,
      camPath: typeof parsed.camPath === 'string' ? parsed.camPath : null,
      events: Array.isArray(parsed.events) ? parsed.events : [],
      liveAnnotations: Array.isArray(parsed.liveAnnotations) ? parsed.liveAnnotations : [],
      fullCamSegments: Array.isArray(parsed.fullCamSegments) ? parsed.fullCamSegments : [],
    }
    console.log(
      '[FullCam] editor:loadSession returning segments:',
      telemetry.fullCamSegments.length,
      JSON.stringify(telemetry.fullCamSegments)
    )

    const inferredCamPath =
      telemetry.camPath ?? videoPath.replace(/\.(webm|mp4)$/i, '_cam.webm')
    const hasCam = Boolean(inferredCamPath && fs.existsSync(inferredCamPath))

    const toMediaUrl = (p: string) =>
      `local-media://media?path=${encodeURIComponent(p)}`

    return {
      videoUrl: toMediaUrl(videoPath),
      camUrl: hasCam && inferredCamPath ? toMediaUrl(inferredCamPath) : null,
      telemetry,
    }
  }
)

// Helper: safely decode audio from .webm in a separate FFmpeg process (never crashes Chromium renderer)
function extractAudioPcmWithFfmpeg(
  videoPath: string,
  sampleRate: number,
  channels: number
): Promise<Buffer> {
  return new Promise((resolve) => {
    try {
      if (!videoPath || !fs.existsSync(videoPath)) {
        resolve(Buffer.alloc(0))
        return
      }
      const ffmpegBin = getFfmpegBinary()
      const proc = spawn(
        ffmpegBin,
        [
          '-v', 'error',
          '-i', videoPath,
          '-vn',
          '-ac', String(channels),
          '-ar', String(sampleRate),
          '-f', 's16le',
          'pipe:1',
        ],
        { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
      )
      trackChildProcess(proc)
      const chunks: Buffer[] = []
      proc.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
      proc.on('error', () => resolve(Buffer.alloc(0)))
      proc.on('close', (code) => {
        if (code === 0 && chunks.length > 0) {
          resolve(Buffer.concat(chunks))
        } else {
          resolve(Buffer.alloc(0))
        }
      })
    } catch {
      resolve(Buffer.alloc(0))
    }
  })
}

// Compute 50ms RMS waveform energy windows via FFmpeg (avoids Chromium decodeAudioData crash)
ipcMain.handle('editor:analyzeWaveform', async (_e, videoPath: string) => {
  try {
    const sampleRate = 8000
    const pcm = await extractAudioPcmWithFfmpeg(videoPath, sampleRate, 1)
    if (pcm.length < 4) return { windowMs: 50, rmsWindows: [] }

    const windowSamples = Math.floor(sampleRate * 0.05) // 400 samples per 50ms
    const totalSamples = Math.floor(pcm.length / 2)
    const numWindows = Math.floor(totalSamples / windowSamples)
    const rmsWindows: number[] = []

    for (let w = 0; w < numWindows; w++) {
      const startSample = w * windowSamples
      let sumSq = 0
      for (let i = 0; i < windowSamples; i++) {
        const s = pcm.readInt16LE((startSample + i) * 2) / 32768
        sumSq += s * s
      }
      rmsWindows.push(Math.sqrt(sumSq / windowSamples))
    }
    return { windowMs: 50, rmsWindows }
  } catch (err) {
    console.warn('[Editor] analyzeWaveform failed:', err)
    return { windowMs: 50, rmsWindows: [] }
  }
})

// Extract 48kHz stereo s16le PCM via FFmpeg for synchronized MP4 audio mixing
ipcMain.handle('editor:extractAudioPcm', async (_e, videoPath: string) => {
  try {
    const sampleRate = 48000
    const channels = 2
    const pcm = await extractAudioPcmWithFfmpeg(videoPath, sampleRate, channels)
    if (pcm.length < 4) return null
    return {
      pcm: new Uint8Array(pcm),
      sampleRate,
      channels,
    }
  } catch (err) {
    console.warn('[Editor] extractAudioPcm failed:', err)
    return null
  }
})

// Background Music: Native audio file picker, FFmpeg PCM decode, and cached userData studio loops
ipcMain.handle('music:pickFile', async () => {
  const targetWin =
    mainWindow && !mainWindow.isDestroyed() ? mainWindow : BrowserWindow.getFocusedWindow()
  const opts: Electron.OpenDialogOptions = {
    title: 'Import Background Music',
    properties: ['openFile'],
    filters: [
      {
        name: 'Audio Files',
        extensions: ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac'],
      },
    ],
  }
  const res = targetWin
    ? await dialog.showOpenDialog(targetWin, opts)
    : await dialog.showOpenDialog(opts)
  if (res.canceled || res.filePaths.length === 0) return null
  const filePath = res.filePaths[0]
  return {
    filePath,
    name: path.basename(filePath),
  }
})

ipcMain.handle('music:loadPcm', async (_e, filePath: string) => {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null
    const sampleRate = 48000
    const channels = 2
    const pcm = await extractAudioPcmWithFfmpeg(filePath, sampleRate, channels)
    if (pcm.length < 4) return null
    return {
      pcm: new Uint8Array(pcm),
      sampleRate,
      channels,
    }
  } catch (err) {
    console.warn('[Music] loadPcm failed:', err)
    return null
  }
})

function getStudioLoopsDir(): string {
  return path.join(app.getPath('userData'), 'studio-loops')
}

ipcMain.handle('music:readCachedLoop', async (_e, presetId: string) => {
  try {
    const safeId = presetId.replace(/[^a-z0-9_-]/gi, '')
    if (!safeId) return null
    const wavPath = path.join(getStudioLoopsDir(), `${safeId}.wav`)
    if (!fs.existsSync(wavPath)) return null
    const wav = fs.readFileSync(wavPath)
    return new Uint8Array(wav)
  } catch {
    return null
  }
})

ipcMain.handle(
  'music:saveCachedLoop',
  async (_e, { presetId, wavBytes }: { presetId: string; wavBytes: Uint8Array }) => {
    try {
      const safeId = presetId.replace(/[^a-z0-9_-]/gi, '')
      if (!safeId || !wavBytes || wavBytes.byteLength === 0) return { ok: false }
      const dir = getStudioLoopsDir()
      fs.mkdirSync(dir, { recursive: true })
      const wavPath = path.join(dir, `${safeId}.wav`)
      fs.writeFileSync(wavPath, Buffer.from(wavBytes))
      return { ok: true, filePath: wavPath }
    } catch {
      return { ok: false }
    }
  }
)

// ── Local Zero-Crash Audio Transcription Engine (16kHz WAV -> Whisper CLI / Windows Speech / RMS fallback) ──
interface TranscribedWord {
  word: string
  start: number
  end: number
}
interface TranscribedSegment {
  id: string
  startTime: number
  endTime: number
  text: string
  words: TranscribedWord[]
}

function emitTranscribeProgress(pct: number, stage: string) {
  safeSend(mainWindow, 'editor:transcribeProgress', { pct, stage })
}

function buildWordsEvenly(text: string, startMs: number, endMs: number): TranscribedWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []
  const s = Math.max(0, Math.round(startMs))
  const e = Math.max(s + 180, Math.round(endMs))
  const span = e - s
  const weights = tokens.map((t) => Math.max(2, t.length))
  const total = weights.reduce((a, b) => a + b, 0) || tokens.length
  const out: TranscribedWord[] = []
  let cur = s
  for (let i = 0; i < tokens.length; i++) {
    const step = (weights[i] / total) * span
    const next = i === tokens.length - 1 ? e : Math.round(cur + step)
    out.push({ word: tokens[i], start: Math.round(cur), end: Math.max(Math.round(cur) + 40, next) })
    cur = next
  }
  return out
}

function tryRunWhisperCli(
  binName: string,
  wavPath: string,
  outDir: string
): Promise<TranscribedSegment[] | null> {
  return new Promise((resolve) => {
    let settled = false
    let proc: ChildProcess | null = null
    const finish = (res: TranscribedSegment[] | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(res)
    }
    const timer = setTimeout(() => {
      terminateChildProcess(proc, true)
      finish(null)
    }, 45000)

    try {
      proc = spawn(
        binName,
        [wavPath, '--model', 'tiny', '--output_format', 'json', '--word_timestamps', 'True', '--output_dir', outDir],
        { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true }
      )
      trackChildProcess(proc)
      proc.on('error', () => finish(null))
      proc.on('close', (code) => {
        if (code !== 0) {
          finish(null)
          return
        }
        try {
          const base = path.basename(wavPath, path.extname(wavPath))
          const jsonPath = path.join(outDir, `${base}.json`)
          if (!fs.existsSync(jsonPath)) {
            finish(null)
            return
          }
          const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'))
          const rawSegs = Array.isArray(raw?.segments) ? raw.segments : []
          const parsed: TranscribedSegment[] = []
          for (let i = 0; i < rawSegs.length; i++) {
            const s = rawSegs[i]
            const text = String(s?.text ?? '').trim()
            if (!text) continue
            const startTime = Math.max(0, Math.round(Number(s?.start ?? 0) * 1000))
            const endTime = Math.max(startTime + 200, Math.round(Number(s?.end ?? 0) * 1000))
            const rawWords = Array.isArray(s?.words) ? s.words : []
            const words: TranscribedWord[] =
              rawWords.length > 0
                ? rawWords
                    .map((w: { word?: unknown; start?: unknown; end?: unknown }) => ({
                      word: String(w?.word ?? '').trim(),
                      start: Math.max(startTime, Math.round(Number(w?.start ?? 0) * 1000)),
                      end: Math.max(startTime + 40, Math.round(Number(w?.end ?? 0) * 1000)),
                    }))
                    .filter((w: TranscribedWord) => w.word.length > 0)
                : buildWordsEvenly(text, startTime, endTime)
            parsed.push({
              id: `cap-w-${Date.now()}-${i}`,
              startTime,
              endTime,
              text,
              words,
            })
          }
          finish(parsed.length > 0 ? parsed : null)
        } catch {
          finish(null)
        }
      })
    } catch {
      finish(null)
    }
  })
}

function tryWindowsOfflineSpeechRecognition(wavPath: string): Promise<TranscribedSegment[] | null> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  return new Promise((resolve) => {
    let settled = false
    let proc: ChildProcess | null = null
    const finish = (res: TranscribedSegment[] | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(res)
    }
    const timer = setTimeout(() => {
      terminateChildProcess(proc, true)
      finish(null)
    }, 28000)

    const safeWav = wavPath.replace(/'/g, "''")
    const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
try {
  $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $rec.SetInputToWaveFile('${safeWav}')
  $items = @()
  while ($true) {
    $res = $rec.Recognize()
    if ($null -eq $res) { break }
    $txt = ($res.Text).Trim()
    if (-not [string]::IsNullOrEmpty($txt)) {
      $startMs = [Math]::Round($res.Audio.AudioPosition.TotalMilliseconds)
      $durMs = [Math]::Max(250, [Math]::Round($res.Audio.Duration.TotalMilliseconds))
      $items += [PSCustomObject]@{ startTime = $startMs; endTime = ($startMs + $durMs); text = $txt }
    }
  }
  ConvertTo-Json -InputObject @($items) -Compress
} finally {
  $rec.Dispose()
}
`.trim()

    try {
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
      proc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      })
      trackChildProcess(proc)
      const chunks: Buffer[] = []
      proc.stdout?.on('data', (c: Buffer) => chunks.push(c))
      proc.on('error', () => finish(null))
      proc.on('close', (code) => {
        if (code !== 0) {
          finish(null)
          return
        }
        try {
          const text = Buffer.concat(chunks).toString('utf8').trim()
          const arr = text ? JSON.parse(text) : []
          if (!Array.isArray(arr) || arr.length === 0) {
            finish(null)
            return
          }
          const segs: TranscribedSegment[] = arr
            .filter((item) => item && typeof item.text === 'string' && item.text.trim())
            .map((item, idx) => {
              const s = Math.max(0, Math.round(Number(item.startTime) || 0))
              const e = Math.max(s + 260, Math.round(Number(item.endTime) || s + 1200))
              const cleanText = item.text.trim()
              return {
                id: `cap-win-${Date.now()}-${idx}`,
                startTime: s,
                endTime: e,
                text: cleanText,
                words: buildWordsEvenly(cleanText, s, e),
              }
            })
          finish(segs.length > 0 ? segs : null)
        } catch {
          finish(null)
        }
      })
    } catch {
      finish(null)
    }
  })
}

function buildSpeechActivitySegmentsFromWav(wavPath: string, fallbackDurMs: number): TranscribedSegment[] {
  const safeDur = Math.max(1000, fallbackDurMs)
  const makeDefaultChunks = () => {
    const out: TranscribedSegment[] = []
    let idx = 0
    for (let t = 0; t < safeDur; t += 3200) {
      const end = Math.min(safeDur, t + 2900)
      const txt = `Caption ${idx + 1} (click to edit)`
      out.push({ id: `cap-act-${Date.now()}-${idx++}`, startTime: t, endTime: end, text: txt, words: buildWordsEvenly(txt, t, end) })
    }
    return out
  }

  try {
    const buf = fs.readFileSync(wavPath)
    if (buf.length <= 44 + 1600) return makeDefaultChunks()
    const pcm = buf.subarray(44)
    const sampleRate = 16000
    const winSamples = Math.floor(sampleRate * 0.05) // 50ms = 800 samples
    const totalSamples = Math.floor(pcm.length / 2)
    const numWins = Math.floor(totalSamples / winSamples)
    const rms: number[] = []
    let peak = 0
    for (let w = 0; w < numWins; w++) {
      let sumSq = 0
      const base = w * winSamples
      for (let i = 0; i < winSamples; i++) {
        const s = pcm.readInt16LE((base + i) * 2) / 32768
        sumSq += s * s
      }
      const r = Math.sqrt(sumSq / winSamples)
      if (r > peak) peak = r
      rms.push(r)
    }

    const thresh = Math.max(0.012, peak * 0.14)
    const spans: Array<{ start: number; end: number }> = []
    let activeStart: number | null = null
    let quietMs = 0
    for (let i = 0; i < rms.length; i++) {
      const tMs = i * 50
      if (rms[i] >= thresh) {
        if (activeStart === null) activeStart = Math.max(0, tMs - 80)
        quietMs = 0
      } else if (activeStart !== null) {
        quietMs += 50
        if (quietMs >= 420) {
          const endMs = Math.min(safeDur, tMs - quietMs + 140)
          if (endMs - activeStart >= 350) spans.push({ start: activeStart, end: endMs })
          activeStart = null
          quietMs = 0
        }
      }
    }
    if (activeStart !== null && safeDur - activeStart >= 300) {
      spans.push({ start: activeStart, end: safeDur })
    }
    if (spans.length === 0) return makeDefaultChunks()

    const out: TranscribedSegment[] = []
    let idx = 0
    for (const sp of spans) {
      const len = sp.end - sp.start
      const parts = len > 4200 ? Math.ceil(len / 3200) : 1
      const step = len / parts
      for (let p = 0; p < parts; p++) {
        const s = Math.round(sp.start + p * step)
        const e = Math.round(sp.start + (p + 1) * step)
        const txt = `Caption ${idx + 1} (click to edit)`
        out.push({
          id: `cap-act-${Date.now()}-${idx++}`,
          startTime: s,
          endTime: Math.max(s + 300, e),
          text: txt,
          words: buildWordsEvenly(txt, s, Math.max(s + 300, e)),
        })
      }
    }
    return out
  } catch {
    return makeDefaultChunks()
  }
}

ipcMain.handle(
  'editor:transcribeAudio',
  async (_e, { videoPath, durationMs = 0 }: { videoPath: string; durationMs?: number }) => {
    const tmpDir = path.join(os.tmpdir(), `recstudio_asr_${Date.now()}`)
    const wavPath = path.join(tmpDir, 'audio_16k.wav')
    try {
      if (!videoPath || !fs.existsSync(videoPath)) {
        return { ok: false, engine: 'none', segments: [], message: 'Recording file not found.' }
      }
      fs.mkdirSync(tmpDir, { recursive: true })
      emitTranscribeProgress(12, 'Extracting 16kHz mono audio…')

      const wavOk = await runFfmpegCommand(
        ['-v', 'error', '-y', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', wavPath],
        20000
      )
      if (!wavOk || !fs.existsSync(wavPath) || fs.statSync(wavPath).size < 2048) {
        emitTranscribeProgress(100, 'No audio track found')
        const fallbackSegs = buildSpeechActivitySegmentsFromWav(wavPath, durationMs)
        return {
          ok: true,
          engine: 'speech-activity' as const,
          segments: fallbackSegs,
          message: 'No speech audio stream detected — created timed editable placeholders.',
        }
      }

      emitTranscribeProgress(35, 'Checking local Whisper ASR…')
      for (const cli of ['whisper', 'faster-whisper', 'whisper-ctranslate2']) {
        const whisperSegs = await tryRunWhisperCli(cli, wavPath, tmpDir)
        if (whisperSegs && whisperSegs.length > 0) {
          emitTranscribeProgress(100, `Transcribed with ${cli}`)
          return {
            ok: true,
            engine: 'whisper' as const,
            segments: whisperSegs,
            message: `Transcribed ${whisperSegs.length} caption segments locally via ${cli}.`,
          }
        }
      }

      emitTranscribeProgress(62, 'Running offline Windows speech engine…')
      const winSegs = await tryWindowsOfflineSpeechRecognition(wavPath)
      if (winSegs && winSegs.length > 0) {
        emitTranscribeProgress(100, 'Transcribed locally')
        return {
          ok: true,
          engine: 'windows-speech' as const,
          segments: winSegs,
          message: `Transcribed ${winSegs.length} segments offline via Windows Speech.`,
        }
      }

      emitTranscribeProgress(88, 'Detecting speech activity segments…')
      const activitySegs = buildSpeechActivitySegmentsFromWav(wavPath, durationMs)
      emitTranscribeProgress(100, 'Ready to edit captions')
      return {
        ok: true,
        engine: 'speech-activity' as const,
        segments: activitySegs,
        message: 'Created speech-synced caption slots (edit inline, import .srt, or paste script).',
      }
    } catch (err) {
      console.warn('[ASR] Local transcription fallback:', err)
      return {
        ok: true,
        engine: 'speech-activity' as const,
        segments: buildSpeechActivitySegmentsFromWav(wavPath, durationMs),
        message: 'Audio transcription unavailable — created editable timed placeholders.',
      }
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      } catch {
        // ignore cleanup error
      }
    }
  }
)

// ── Groq Whisper Speech-to-Text (FFmpeg MP3 compression + chunking + REST API) ──

function probeMediaDurationSec(mediaPath: string): Promise<number | null> {
  return new Promise((resolve) => {
    let settled = false
    let proc: ChildProcess | null = null
    let stderr = ''
    const finish = (dur: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(dur)
    }
    const timer = setTimeout(() => {
      terminateChildProcess(proc, true)
      finish(null)
    }, 10000)

    try {
      const ffmpegBin = getFfmpegBinary()
      proc = spawn(ffmpegBin, ['-i', mediaPath], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      })
      trackChildProcess(proc)
      proc.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString()
        if (stderr.length > 6000) stderr = stderr.slice(-6000)
      })
      proc.on('error', () => finish(null))
      proc.on('close', () => {
        const m = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr)
        if (!m) {
          finish(null)
          return
        }
        const hrs = parseInt(m[1], 10)
        const mins = parseInt(m[2], 10)
        const secs = parseFloat(m[3])
        const total = hrs * 3600 + mins * 60 + secs
        finish(Number.isFinite(total) && total > 0 ? total : null)
      })
    } catch {
      finish(null)
    }
  })
}

export interface GroqTranscriptSegment {
  id: string
  start: number // seconds
  end: number // seconds
  text: string
}

ipcMain.handle('transcribe:selectMediaFile', async () => {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
  const opts: Electron.OpenDialogOptions = {
    title: 'Select Video or Audio File to Transcribe',
    properties: ['openFile'],
    filters: [
      {
        name: 'Video & Audio Files',
        extensions: ['mp4', 'mov', 'mkv', 'webm', 'mp3', 'wav', 'm4a'],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled || res.filePaths.length === 0) return null
  const filePath = res.filePaths[0]
  return {
    filePath,
    fileName: path.basename(filePath),
  }
})

ipcMain.handle(
  'transcribe:exportFile',
  async (
    _e,
    {
      content,
      defaultName,
      extension,
    }: { content: string; defaultName: string; extension: 'srt' | 'txt' }
  ) => {
    try {
      const ext = extension === 'srt' ? 'srt' : 'txt'
      const cleanBase = (defaultName || 'transcript').replace(/\.[^/.]+$/, '').trim() || 'transcript'
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
      const opts: Electron.SaveDialogOptions = {
        title: `Export Transcript (.${ext.toUpperCase()})`,
        defaultPath: path.join(app.getPath('documents'), `${cleanBase}.${ext}`),
        filters: [
          ext === 'srt'
            ? { name: 'SubRip Subtitle (*.srt)', extensions: ['srt'] }
            : { name: 'Plain Text (*.txt)', extensions: ['txt'] },
        ],
      }
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
      if (res.canceled || !res.filePath) {
        return { ok: false, canceled: true }
      }
      fs.writeFileSync(res.filePath, content ?? '', 'utf-8')
      return { ok: true, filePath: res.filePath }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to export transcript file.',
      }
    }
  }
)

ipcMain.handle(
  'transcribe:run',
  async (
    _e,
    {
      filePath,
      language,
      model,
    }: { filePath: string; language?: string; model?: string }
  ) => {
    const cfg = readAppSettingsSync() ?? {}
    const apiKey = typeof cfg.groqApiKey === 'string' ? cfg.groqApiKey.trim() : ''
    if (!apiKey) {
      return {
        ok: false,
        error: 'Groq API key is missing. Add your key from console.groq.com/keys and click Save.',
      }
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return {
        ok: false,
        error: 'Selected media file could not be found on disk.',
      }
    }

    const resolvedModel = normalizeGroqModel(model ?? cfg.groqModel)
    const resolvedLanguage =
      typeof language === 'string' && language.trim()
        ? language.trim()
        : typeof cfg.groqLanguage === 'string' && cfg.groqLanguage.trim()
        ? cfg.groqLanguage.trim()
        : 'auto'

    const tmpDir = path.join(
      os.tmpdir(),
      `recstudio_groq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    )
    const mp3Path = path.join(tmpDir, 'speech_16k.mp3')

    try {
      fs.mkdirSync(tmpDir, { recursive: true })
      emitTranscribeProgress(10, 'Extracting audio...')

      const mp3Ok = await runFfmpegCommand(
        ['-v', 'error', '-y', '-i', filePath, '-vn', '-ar', '16000', '-ac', '1', '-b:a', '64k', mp3Path],
        300000
      )
      if (!mp3Ok || !fs.existsSync(mp3Path) || fs.statSync(mp3Path).size < 256) {
        return {
          ok: false,
          error: 'Could not extract audio from this file. Make sure it contains an audio track.',
        }
      }

      const MAX_SINGLE_BYTES = 24 * 1024 * 1024 // 24 MB safety margin under Groq 25 MB limit
      const mp3Size = fs.statSync(mp3Path).size
      const chunksToSend: Array<{ chunkPath: string; offsetSec: number }> = []

      if (mp3Size <= MAX_SINGLE_BYTES) {
        chunksToSend.push({ chunkPath: mp3Path, offsetSec: 0 })
      } else {
        emitTranscribeProgress(22, 'Splitting long audio into 20-min chunks...')
        const chunkPattern = path.join(tmpDir, 'chunk_%03d.mp3')
        const splitOk = await runFfmpegCommand(
          ['-v', 'error', '-y', '-i', mp3Path, '-f', 'segment', '-segment_time', '1200', '-c', 'copy', chunkPattern],
          300000
        )
        if (!splitOk) {
          return {
            ok: false,
            error: 'Extracted audio exceeded 24 MB and chunk splitting failed.',
          }
        }
        const chunkFiles = fs
          .readdirSync(tmpDir)
          .filter((name) => /^chunk_\d+\.mp3$/i.test(name))
          .sort()
        if (chunkFiles.length === 0) {
          return {
            ok: false,
            error: 'Audio splitting produced no chunks.',
          }
        }
        let runningOffsetSec = 0
        for (const chunkName of chunkFiles) {
          const fullChunkPath = path.join(tmpDir, chunkName)
          chunksToSend.push({ chunkPath: fullChunkPath, offsetSec: runningOffsetSec })
          const probedDur = await probeMediaDurationSec(fullChunkPath)
          runningOffsetSec += probedDur && probedDur > 0 ? probedDur : 1200
        }
      }

      const mergedSegments: GroqTranscriptSegment[] = []
      const textParts: string[] = []
      let detectedLanguage = resolvedLanguage === 'auto' ? 'en' : resolvedLanguage

      for (let idx = 0; idx < chunksToSend.length; idx++) {
        const { chunkPath, offsetSec } = chunksToSend[idx]
        const pct = Math.min(92, Math.round(32 + ((idx + 0.35) / chunksToSend.length) * 58))
        emitTranscribeProgress(
          pct,
          chunksToSend.length > 1
            ? `Transcribing with Groq (${idx + 1}/${chunksToSend.length})...`
            : 'Transcribing with Groq...'
        )

        const fileBytes = fs.readFileSync(chunkPath)
        const form = new globalThis.FormData()
        form.append(
          'file',
          new globalThis.Blob([new Uint8Array(fileBytes)], { type: 'audio/mpeg' }),
          path.basename(chunkPath)
        )
        form.append('model', resolvedModel)
        form.append('response_format', 'verbose_json')
        form.append('timestamp_granularities[]', 'segment')
        if (resolvedLanguage === 'roman-ur') {
          form.append('language', 'ur')
          form.append(
            'prompt',
            'Transcribe strictly in Roman Urdu using English Latin letters only (for example: Assalam o Alaikum dosto, aaj ki video mein hum dekhein ge ke yeh kaise kaam karta hai). Do not use Arabic, Nastaliq, or Devanagari characters.'
          )
        } else if (resolvedLanguage !== 'auto') {
          form.append('language', resolvedLanguage)
        }

        const resp = await globalThis.fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
          body: form,
        })

        if (!resp.ok) {
          let apiMsg = ''
          try {
            const errJson = (await resp.json()) as { error?: { message?: string } }
            apiMsg = errJson?.error?.message || ''
          } catch {
            try {
              apiMsg = await resp.text()
            } catch {
              apiMsg = ''
            }
          }
          if (resp.status === 401 || resp.status === 403) {
            return {
              ok: false,
              error: 'Invalid or unauthorized Groq API key. Please check your key and save again.',
            }
          }
          if (resp.status === 429) {
            return {
              ok: false,
              error: apiMsg || 'Groq API rate limit reached. Please wait a moment and try again.',
            }
          }
          if (resp.status === 413) {
            return {
              ok: false,
              error: 'Audio upload exceeded Groq 25 MB limit.',
            }
          }
          return {
            ok: false,
            error: apiMsg || `Groq API error (HTTP ${resp.status}).`,
          }
        }

        const data = (await resp.json()) as {
          text?: string
          language?: string
          segments?: Array<{ id?: number | string; start?: number; end?: number; text?: string }>
        }

        if (typeof data.language === 'string' && data.language.trim()) {
          detectedLanguage = data.language.trim()
        }
        if (typeof data.text === 'string' && data.text.trim()) {
          textParts.push(data.text.trim())
        }

        if (Array.isArray(data.segments) && data.segments.length > 0) {
          for (let sIdx = 0; sIdx < data.segments.length; sIdx++) {
            const rawSeg = data.segments[sIdx]
            const segText = typeof rawSeg?.text === 'string' ? rawSeg.text.trim() : ''
            if (!segText) continue
            const start = Math.max(0, Number(rawSeg.start || 0) + offsetSec)
            const end = Math.max(start + 0.2, Number(rawSeg.end || start + 1) + offsetSec)
            mergedSegments.push({
              id: `groq-${Date.now()}-${mergedSegments.length}`,
              start,
              end,
              text: segText,
            })
          }
        } else if (typeof data.text === 'string' && data.text.trim()) {
          const fallbackDur = (await probeMediaDurationSec(chunkPath)) ?? 5
          mergedSegments.push({
            id: `groq-${Date.now()}-${mergedSegments.length}`,
            start: offsetSec,
            end: offsetSec + fallbackDur,
            text: data.text.trim(),
          })
        }
      }

      emitTranscribeProgress(100, 'Transcription ready')
      const fullText =
        textParts.join(' ').trim() || mergedSegments.map((s) => s.text).join(' ').trim()
      return {
        ok: true,
        text: fullText,
        segments: mergedSegments,
        language: detectedLanguage,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected transcription error.'
      return {
        ok: false,
        error: msg.includes('fetch') ? 'Network error reaching Groq API. Check your internet connection.' : msg,
      }
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
)

// ── MP4 Export (FFmpeg pipe with optional GPU acceleration) ──────────────────

type VideoEncoderId = 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264'
interface GpuProbeResult {
  available: boolean
  encoder: VideoEncoderId
  label: string
  encoderArgs?: string[]
}

const CPU_ENCODER_ARGS = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p']

let cachedGpuProbe: GpuProbeResult | null = null

function testFfmpegEncoder(ffmpegBin: string, encoderArgs: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const proc = spawn(
        ffmpegBin,
        [
          '-v', 'error',
          '-f', 'lavfi',
          '-i', 'color=c=black:s=256x256:d=0.1',
          ...encoderArgs,
          '-f', 'null',
          '-',
        ],
        { stdio: 'ignore', windowsHide: true }
      )
      trackChildProcess(proc)
      const timer = setTimeout(() => {
        terminateChildProcess(proc, true)
        resolve(false)
      }, 4500)
      proc.on('error', () => {
        clearTimeout(timer)
        resolve(false)
      })
      proc.on('close', (code) => {
        clearTimeout(timer)
        resolve(code === 0)
      })
    } catch {
      resolve(false)
    }
  })
}

async function probeGpuEncoder(ffmpegBin: string): Promise<GpuProbeResult> {
  if (cachedGpuProbe) return cachedGpuProbe

  const candidates: Array<{ encoder: VideoEncoderId; label: string; args: string[] }> = [
    {
      encoder: 'h264_nvenc',
      label: 'NVIDIA NVENC',
      args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20', '-pix_fmt', 'yuv420p'],
    },
    {
      encoder: 'h264_nvenc',
      label: 'NVIDIA NVENC (Compat)',
      args: ['-c:v', 'h264_nvenc', '-preset', 'fast', '-pix_fmt', 'yuv420p'],
    },
    {
      encoder: 'h264_qsv',
      label: 'Intel QuickSync',
      args: ['-c:v', 'h264_qsv', '-preset', 'faster', '-global_quality', '20', '-pix_fmt', 'yuv420p'],
    },
    {
      encoder: 'h264_qsv',
      label: 'Intel QuickSync (Compat)',
      args: ['-c:v', 'h264_qsv', '-pix_fmt', 'yuv420p'],
    },
    {
      encoder: 'h264_amf',
      label: 'AMD AMF',
      args: ['-c:v', 'h264_amf', '-quality', 'balanced', '-pix_fmt', 'yuv420p'],
    },
    {
      encoder: 'h264_amf',
      label: 'AMD AMF (Compat)',
      args: ['-c:v', 'h264_amf', '-pix_fmt', 'yuv420p'],
    },
  ]

  for (const cand of candidates) {
    if (await testFfmpegEncoder(ffmpegBin, cand.args)) {
      cachedGpuProbe = {
        available: true,
        encoder: cand.encoder,
        label: cand.label,
        encoderArgs: cand.args,
      }
      return cachedGpuProbe
    }
  }

  cachedGpuProbe = {
    available: false,
    encoder: 'libx264',
    label: 'CPU (libx264)',
    encoderArgs: CPU_ENCODER_ARGS,
  }
  return cachedGpuProbe
}

ipcMain.handle('export:probeGpu', async () => {
  try {
    const res = await probeGpuEncoder(getFfmpegBinary())
    return { available: res.available, encoder: res.encoder, label: res.label }
  } catch {
    return { available: false, encoder: 'libx264' as const, label: 'CPU (libx264)' }
  }
})

function probeHasAudioStream(ffmpegBin: string, videoPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const proc = spawn(ffmpegBin, ['-hide_banner', '-i', videoPath], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      })
      trackChildProcess(proc)
      let out = ''
      proc.stderr?.on('data', (d: Buffer) => {
        out += d.toString()
      })
      const timer = setTimeout(() => {
        terminateChildProcess(proc, true)
        resolve(false)
      }, 2500)
      proc.on('close', () => {
        clearTimeout(timer)
        resolve(/Stream #\d+:\d+.*Audio:/i.test(out))
      })
      proc.on('error', () => {
        clearTimeout(timer)
        resolve(false)
      })
    } catch {
      resolve(false)
    }
  })
}

ipcMain.handle('export:getDefaultFolder', (_e, videoPath?: string) => {
  const dir = resolvePreferredExportDir(videoPath)
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
  } catch {
    // ignore mkdir failures; still return resolved absolute path
  }
  return dir
})

ipcMain.handle('export:selectFolder', async (_e, currentDir?: string) => {
  const fallbackDir = resolvePreferredExportDir()
  const defaultPath =
    typeof currentDir === 'string' && currentDir.trim().length > 0 && fs.existsSync(currentDir)
      ? currentDir
      : fs.existsSync(fallbackDir)
      ? fallbackDir
      : getDefaultRecordingsDir()
  const win =
    BrowserWindow.getFocusedWindow() ??
    (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null)
  const dialogOptions: Electron.OpenDialogOptions = {
    title: 'Select Export Folder',
    defaultPath,
    properties: ['openDirectory', 'createDirectory'],
  }
  const res = win
    ? await dialog.showOpenDialog(win, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)
  if (res.canceled || res.filePaths.length === 0) return null
  const chosen = path.resolve(res.filePaths[0])
  savePreferredExportDir(chosen)
  return chosen
})

ipcMain.handle('export:openInFolder', (_e, filePath: string) => {
  if (!filePath || typeof filePath !== 'string') return
  try {
    if (fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath)
      return
    }
    const parent = path.dirname(filePath)
    if (fs.existsSync(parent)) {
      shell.openPath(parent)
    }
  } catch {
    // ignore
  }
})

ipcMain.handle(
  'export:start',
  async (
    _e,
    {
      videoPath,
      fps,
      audioWav,
      sfxWav,
      useGpu,
      voiceEnhancerEnabled,
      outputDir,
    }: {
      videoPath: string
      fps: number
      audioWav?: Uint8Array | null
      sfxWav?: Uint8Array | null
      useGpu?: boolean
      voiceEnhancerEnabled?: boolean
      outputDir?: string
    }
  ) => {
    isExportCancelled = false
    if (activeExport) {
      activeExport.cancelled = true
      terminateChildProcess(activeExport.proc, true)
      if (activeExport.outputPath && fs.existsSync(activeExport.outputPath)) {
        try {
          fs.unlinkSync(activeExport.outputPath)
        } catch {
          // ignore
        }
      }
      if (activeExport.tempAudioPath && fs.existsSync(activeExport.tempAudioPath)) {
        try {
          fs.unlinkSync(activeExport.tempAudioPath)
        } catch {
          // ignore
        }
      }
      if (activeExport.tempSfxPath && fs.existsSync(activeExport.tempSfxPath)) {
        try {
          fs.unlinkSync(activeExport.tempSfxPath)
        } catch {
          // ignore
        }
      }
      activeExport = null
    }

    const ffmpegBin = getFfmpegBinary()
    const explicitDir = typeof outputDir === 'string' ? outputDir.trim() : ''
    const exportsDir = explicitDir || resolvePreferredExportDir(videoPath)
    if (!fs.existsSync(exportsDir)) {
      fs.mkdirSync(exportsDir, { recursive: true })
    }
    if (explicitDir) {
      savePreferredExportDir(exportsDir)
    }

    const baseName = path.basename(videoPath, path.extname(videoPath))
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const outputPath = path.join(exportsDir, `${baseName}_${stamp}.mp4`)

    let tempAudioPath: string | null = null
    if (audioWav && audioWav.byteLength > 0) {
      tempAudioPath = path.join(exportsDir, `.tmp_audio_${stamp}.wav`)
      fs.writeFileSync(tempAudioPath, Buffer.from(audioWav))
    }

    let tempSfxPath: string | null = null
    if (sfxWav && sfxWav.byteLength > 0) {
      tempSfxPath = path.join(exportsDir, `.tmp_sfx_${stamp}.wav`)
      fs.writeFileSync(tempSfxPath, Buffer.from(sfxWav))
    }

    const probe = useGpu
      ? await probeGpuEncoder(ffmpegBin)
      : {
          available: false,
          encoder: 'libx264' as const,
          label: 'CPU (libx264)',
          encoderArgs: CPU_ENCODER_ARGS,
        }

    const hasMainAudio =
      Boolean(tempAudioPath) ||
      (audioWav === undefined && (await probeHasAudioStream(ffmpegBin, videoPath)))
    const hasSfxAudio = Boolean(tempSfxPath)

    const args: string[] = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(fps || 30),
      '-i', 'pipe:0',
    ]

    if (hasMainAudio && hasSfxAudio && tempSfxPath) {
      const mainSrc = tempAudioPath ?? videoPath
      args.push('-i', mainSrc, '-i', tempSfxPath)
      const enhanceFilter = voiceEnhancerEnabled
        ? 'highpass=f=80,afftdn=nf=-25,acompressor=threshold=-18dB:ratio=3:attack=5:release=50'
        : 'anull'
      args.push(
        '-filter_complex',
        `[1:a]${enhanceFilter}[a1];[2:a]anull[a2];[a1][a2]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[aout]`,
        '-map', '0:v:0',
        '-map', '[aout]'
      )
    } else if (hasMainAudio) {
      if (tempAudioPath) {
        args.push('-i', tempAudioPath, '-map', '0:v:0', '-map', '1:a:0')
      } else {
        args.push('-i', videoPath, '-map', '0:v:0', '-map', '1:a?')
      }
      if (voiceEnhancerEnabled) {
        args.push(
          '-af',
          'highpass=f=80,afftdn=nf=-25,acompressor=threshold=-18dB:ratio=3:attack=5:release=50'
        )
      }
    } else if (hasSfxAudio && tempSfxPath) {
      args.push('-i', tempSfxPath, '-map', '0:v:0', '-map', '1:a:0')
    } else {
      args.push('-map', '0:v:0')
    }

    const chosenEncoderArgs = probe.encoderArgs ?? CPU_ENCODER_ARGS
    args.push(...chosenEncoderArgs)

    if (hasMainAudio || hasSfxAudio) {
      args.push('-c:a', 'aac', '-b:a', '192k')
    }

    args.push('-movflags', '+faststart', '-shortest', outputPath)

    const cleanupTempAudio = () => {
      if (tempAudioPath && fs.existsSync(tempAudioPath)) {
        try {
          fs.unlinkSync(tempAudioPath)
        } catch {
          // ignore
        }
      }
      if (tempSfxPath && fs.existsSync(tempSfxPath)) {
        try {
          fs.unlinkSync(tempSfxPath)
        } catch {
          // ignore
        }
      }
    }

    const proc = spawn(ffmpegBin, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true })
    trackChildProcess(proc)
    let stderrBuf = ''
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString()
      if (stderrBuf.length > 8000) {
        stderrBuf = stderrBuf.slice(-8000)
      }
    })

    const sessionRef = {
      proc,
      outputPath,
      tempAudioPath,
      tempSfxPath,
      exportsDir,
      stderr: stderrBuf,
      cancelled: false,
      donePromise: null as unknown as Promise<{ outputPath: string; folder: string }>,
    }

    const donePromise = new Promise<{ outputPath: string; folder: string }>((resolve, reject) => {
      proc.on('error', (err) => {
        cleanupTempAudio()
        if (sessionRef.cancelled || isExportCancelled) {
          resolve({ outputPath: '', folder: exportsDir })
          return
        }
        reject(err)
      })
      proc.on('close', (code) => {
        cleanupTempAudio()
        if (sessionRef.cancelled || isExportCancelled) {
          if (fs.existsSync(outputPath)) {
            safeUnlinkWithRetry(outputPath).catch(() => {})
          }
          resolve({ outputPath: '', folder: exportsDir })
          return
        }
        if (code === 0) {
          resolve({ outputPath, folder: exportsDir })
        } else {
          reject(new Error(`FFmpeg exited with code ${code}: ${stderrBuf.slice(-600)}`))
        }
      })
    })

    sessionRef.donePromise = donePromise
    activeExport = sessionRef
    return { outputPath, exportsDir, encoder: probe.encoder, encoderLabel: probe.label }
  }
)

ipcMain.handle('export:writeFrame', async (_e, frameBytes: Uint8Array) => {
  const session = activeExport
  if (isExportCancelled || !session || session.cancelled) {
    return { ok: false, cancelled: true }
  }
  if (!session.proc.stdin || session.proc.stdin.destroyed) {
    if (isExportCancelled || session.cancelled) {
      return { ok: false, cancelled: true }
    }
    throw new Error('No active export stream')
  }
  if (session.proc.exitCode !== null) {
    if (isExportCancelled || session.cancelled) {
      return { ok: false, cancelled: true }
    }
    throw new Error(`Export encoder exited unexpectedly (code ${session.proc.exitCode})`)
  }
  const buf = Buffer.from(frameBytes)
  const canContinue = session.proc.stdin.write(buf)
  if (!canContinue) {
    const drainResult = await new Promise<'ok' | 'cancelled'>((resolve, reject) => {
      const cleanup = () => {
        session.proc.stdin?.off('drain', onDrain)
        session.proc.off('close', onExit)
        session.proc.off('error', onExit)
      }
      const onDrain = () => {
        cleanup()
        resolve(isExportCancelled || session.cancelled ? 'cancelled' : 'ok')
      }
      const onExit = () => {
        cleanup()
        if (isExportCancelled || session.cancelled) {
          resolve('cancelled')
          return
        }
        reject(new Error('Export encoder terminated during frame write'))
      }
      session.proc.stdin?.once('drain', onDrain)
      session.proc.once('close', onExit)
      session.proc.once('error', onExit)
    })
    if (drainResult === 'cancelled') {
      return { ok: false, cancelled: true }
    }
  }
  if (isExportCancelled || session.cancelled) {
    return { ok: false, cancelled: true }
  }
  return { ok: true, cancelled: false }
})

ipcMain.handle('export:finish', async () => {
  const session = activeExport
  if (isExportCancelled || !session || session.cancelled) {
    return { ok: false, cancelled: true }
  }
  try {
    session.proc.stdin?.end()
    const result = await session.donePromise
    if (isExportCancelled || session.cancelled || !result.outputPath) {
      if (fs.existsSync(session.outputPath)) {
        await safeUnlinkWithRetry(session.outputPath).catch(() => {})
      }
      return { ok: false, cancelled: true }
    }
    return { ok: true, cancelled: false, outputPath: result.outputPath, folder: result.folder }
  } finally {
    if (activeExport === session) {
      activeExport = null
    }
  }
})

ipcMain.handle('export:cancel', async () => {
  isExportCancelled = true
  const session = activeExport
  if (!session) return { ok: true, cancelled: true }
  session.cancelled = true
  activeExport = null
  terminateChildProcess(session.proc, true)
  try {
    if (fs.existsSync(session.outputPath)) {
      await safeUnlinkWithRetry(session.outputPath)
    }
    if (session.tempAudioPath && fs.existsSync(session.tempAudioPath)) {
      await safeUnlinkWithRetry(session.tempAudioPath)
    }
    if (session.tempSfxPath && fs.existsSync(session.tempSfxPath)) {
      await safeUnlinkWithRetry(session.tempSfxPath)
    }
  } catch {
    // ignore
  }
  return { ok: true, cancelled: true }
})

// Resize window cleanly when entering/leaving Editor mode
ipcMain.handle('window:setMode', (_e, mode: 'recorder' | 'editor') => {
  if (!mainWindow) return
  if (mainWindow.isMaximized()) return
  if (mode === 'editor') {
    const [w, h] = mainWindow.getSize()
    if (w < 1260 || h < 780) {
      mainWindow.setSize(Math.max(w, 1260), Math.max(h, 780), true)
      mainWindow.center()
    }
  } else {
    mainWindow.setSize(1120, 760, true)
    mainWindow.center()
  }
})
