import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  desktopCapturer,
  globalShortcut,
  nativeImage,
  shell
} from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { MIN_WINDOWS_BUILD } from '@shared/defaults'
import { IPC } from '@shared/ipcChannels'
import type { AppState, DisplayInfo, MetricsSnapshot, Rect } from '@shared/types'
import { loadRendererPage } from './appPaths'
import { CaptureCoordinator, type CaptureWindowLike } from './capture/captureCoordinator'
import { DisplayManager } from './capture/displayManager'
import { registerIpc, unregisterIpc } from './ipc'
import { OverlayManager, type OverlayWindowLike, type OverlayWindowOptions } from './overlays/overlayManager'
import { EngineController } from './services/engineController'
import { GpuSampler } from './services/gpuCounters'
import { Logger, nullLogger, type LoggerLike } from './services/logger'
import { PerformanceMonitor } from './services/performanceMonitor'
import { SafetyController } from './services/safetyController'
import { SettingsStore } from './services/settingsStore'
import { CalibrationController, type PatternWindowLike } from './windows/testPatternWindow'

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

const PRELOAD = join(__dirname, '../preload/index.js')
const WEB_PREFS = {
  preload: PRELOAD,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true
}

let dashboardWin: BrowserWindow | null = null
let tray: Tray | null = null
let engine: EngineController | null = null
let coordinator: CaptureCoordinator | null = null
let overlays: OverlayManager | null = null
let calibration: CalibrationController | null = null
let safety: SafetyController | null = null
let settings: SettingsStore | null = null
let perf: PerformanceMonitor | null = null
let logger: LoggerLike = nullLogger
let quitting = false
let cleanedUp = false
let safeModeInitial = false
let overlaySupported = false
let osBuild = 0
let logsDir = ''

function assetPath(name: string): string {
  return app.isPackaged ? join(process.resourcesPath, 'assets', name) : join(app.getAppPath(), 'assets', name)
}

function broadcast(channel: string, payload: unknown): void {
  if (!dashboardWin || dashboardWin.isDestroyed() || dashboardWin.webContents.isDestroyed()) return
  dashboardWin.webContents.send(channel, payload)
}

function getAppState(): AppState {
  const s = settings
  const e = engine
  const sf = safety
  const p = perf
  const current = s ? s.get() : null
  return {
    version: app.getVersion(),
    settings: current as AppState['settings'],
    engine:
      e?.snapshot() ??
      ({
        state: 'idle',
        enabled: false,
        reason: null,
        displayIds: [],
        overlayCount: 0,
        threshold: 24,
        safeMode: true,
        overlaySupported
      } as AppState['engine']),
    displays: new DisplayManager().list(),
    metrics:
      p?.snapshot() ??
      ({
        analysisFps: 0,
        captureFps: 0,
        latencyMsP50: 0,
        latencyMsP95: 0,
        cpuPercent: 0,
        memoryMb: 0,
        gpuPercent: null,
        regionCount: 0,
        dropCount: 0,
        tsMs: Date.now()
      } as MetricsSnapshot),
    shortcut: sf?.registeredShortcut() ?? current?.emergencyShortcut ?? '',
    shortcutRegistered: sf?.isRegistered() ?? false,
    osSupported: overlaySupported,
    osBuild,
    userDataPath: app.getPath('userData')
  }
}

function broadcastState(): void {
  broadcast(IPC.evtState, getAppState())
}

function showDashboard(): void {
  if (!dashboardWin || dashboardWin.isDestroyed()) return
  dashboardWin.show()
  dashboardWin.focus()
}

function appWindowRects(): Rect[] {
  if (!dashboardWin || dashboardWin.isDestroyed() || !dashboardWin.isVisible() || dashboardWin.isMinimized()) return []
  const b = dashboardWin.getBounds()
  return [{ x: b.x, y: b.y, width: b.width, height: b.height }]
}

function createDashboardWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 980,
    minHeight: 660,
    backgroundColor: '#000000',
    title: 'PseudoOLED',
    icon: existsSync(assetPath('icon.png')) ? assetPath('icon.png') : undefined,
    show: false,
    autoHideMenuBar: true,
    webPreferences: WEB_PREFS
  })
  win.setContentProtection(true)
  win.once('ready-to-show', () => {
    if (settings?.get().startMinimizedToTray) return
    win.show()
  })
  win.on('close', (event) => {
    if (quitting) return
    if (settings?.get().startMinimizedToTray) {
      event.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => {
    if (dashboardWin === win) dashboardWin = null
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void loadRendererPage(win, 'index')
  return win
}

function createCaptureWindow(): CaptureWindowLike {
  const win = new BrowserWindow({
    show: false,
    width: 2,
    height: 2,
    x: -10000,
    y: -10000,
    skipTaskbar: true,
    focusable: false,
    backgroundColor: '#000000',
    webPreferences: { ...WEB_PREFS, backgroundThrottling: false }
  })
  void loadRendererPage(win, 'capture')
  return win as unknown as CaptureWindowLike
}

function createOverlayWindow(options: OverlayWindowOptions): OverlayWindowLike {
  const win = new BrowserWindow({
    x: options.x,
    y: options.y,
    width: options.width,
    height: options.height,
    transparent: true,
    frame: false,
    backgroundColor: '#00000000',
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    alwaysOnTop: true,
    type: 'toolbar',
    webPreferences: { ...WEB_PREFS, backgroundThrottling: false }
  })
  if (typeof win.setVisibleOnAllWorkspaces === 'function') win.setVisibleOnAllWorkspaces(false)
  void loadRendererPage(win, 'overlay')
  return win as unknown as OverlayWindowLike
}

function createPatternWindow(display: DisplayInfo): PatternWindowLike {
  const b = display.boundsDip
  const win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    backgroundColor: '#000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: 'PseudoOLED test pattern',
    webPreferences: WEB_PREFS
  })
  win.setBounds(b)
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault()
      calibration?.close()
      engine?.clearMeasurementTargets()
      broadcastState()
    }
  })
  void loadRendererPage(win, 'testpattern')
  return win as unknown as PatternWindowLike
}

function setupTray(): void {
  const iconPath = assetPath('tray.png')
  if (!existsSync(iconPath)) {
    logger.warn('tray: icon missing, tray disabled', { iconPath })
    return
  }
  try {
    tray = new Tray(nativeImage.createFromPath(iconPath))
    tray.setToolTip('PseudoOLED')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open PseudoOLED', click: () => showDashboard() },
        { type: 'separator' },
        { label: 'Stop overlays now', click: () => safety?.emergencyDisable('tray') },
        { type: 'separator' },
        { label: 'Quit PseudoOLED', click: () => app.quit() }
      ])
    )
    tray.on('click', () => showDashboard())
  } catch (error) {
    logger.warn('tray: setup failed', { error: String(error) })
    tray = null
  }
}

function cleanup(): void {
  if (cleanedUp) return
  cleanedUp = true
  quitting = true
  try {
    engine?.shutdown()
  } catch {
    // Continue cleanup.
  }
  try {
    coordinator?.destroy()
  } catch {
    // Continue cleanup.
  }
  try {
    calibration?.closeAll()
  } catch {
    // Continue cleanup.
  }
  try {
    overlays?.destroyAll()
  } catch {
    // Continue cleanup.
  }
  try {
    unregisterIpc()
  } catch {
    // Continue cleanup.
  }
  try {
    safety?.dispose()
  } catch {
    // Continue cleanup.
  }
  try {
    globalShortcut.unregisterAll()
  } catch {
    // Continue cleanup.
  }
  try {
    perf?.stop()
  } catch {
    // Continue cleanup.
  }
  try {
    settings?.flush()
  } catch {
    // Continue cleanup.
  }
  try {
    tray?.destroy()
    tray = null
  } catch {
    // Continue cleanup.
  }
  const log = logger
  log.info('app: cleanup complete')
}

function osBuildNumber(): number {
  if (process.platform !== 'win32') return 0
  const parts = release().split('.')
  const build = Number.parseInt(parts[2] ?? '0', 10)
  return Number.isFinite(build) ? build : 0
}

async function bootstrap(): Promise<void> {
  Menu.setApplicationMenu(null)
  osBuild = osBuildNumber()
  overlaySupported = osBuild >= MIN_WINDOWS_BUILD

  const userData = app.getPath('userData')
  logsDir = join(userData, 'logs')
  try {
    mkdirSync(logsDir, { recursive: true })
  } catch {
    // Logger falls back to memory only.
  }
  logger = new Logger({ dir: logsDir, mirrorToConsole: !app.isPackaged })
  logger.info('app: start', { version: app.getVersion(), osBuild, overlaySupported, packaged: app.isPackaged })

  settings = new SettingsStore({ dir: userData, logger })
  const displayManager = new DisplayManager()
  const gpu = new GpuSampler()
  perf = new PerformanceMonitor({
    getAppMetrics: () => app.getAppMetrics(),
    logger,
    gpu,
    onPush: (metrics) => broadcast(IPC.evtMetrics, metrics)
  })

  // These closures run only after all services are assigned below.
  let dashboardRef: BrowserWindow | null = null
  dashboardWin = createDashboardWindow()
  dashboardRef = dashboardWin

  overlays = new OverlayManager({
    createWindow: createOverlayWindow,
    displays: () => displayManager.list(),
    logger
  })

  calibration = new CalibrationController({
    createWindow: (display) => createPatternWindow(display),
    displays: () => displayManager.list(),
    logger
  })

  safety = new SafetyController({
    dir: userData,
    shortcuts: {
      register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
      unregister: (accelerator) => globalShortcut.unregister(accelerator)
    },
    onEmergencyDisable: (reason) => {
      logger.warn('app: emergency disable requested', { reason })
      calibration?.close()
      engine?.emergencyDisable(reason)
      broadcastState()
    },
    logger
  })
  safeModeInitial = safety.hadUncleanSession()
  if (safeModeInitial) logger.warn('app: previous session ended with overlays active; entering safe mode')

  const captureAdapter = {
    startDisplay: (display: DisplayInfo) => coordinator!.startDisplay(display),
    stopDisplay: (displayId: string) => coordinator!.stopDisplay(displayId),
    stopAll: () => coordinator!.stopAll(),
    refreshConfig: () => coordinator!.refreshConfig()
  }

  engine = new EngineController({
    settings: () => settings!.get(),
    displays: () => displayManager.list(),
    overlays,
    capture: captureAdapter,
    safety,
    getAppWindowRects: () => appWindowRects(),
    logger,
    overlaySupported,
    onStateChanged: () => broadcastState(),
    onPreview: (preview) => broadcast(IPC.evtPreview, preview),
    onAccuracy: (result) => broadcast(IPC.evtAccuracy, result)
  })
  engine.initSafeMode(safeModeInitial)

  coordinator = new CaptureCoordinator({
    createWindow: createCaptureWindow,
    getSources: async () => {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      return sources.map((s) => ({ id: s.id, display_id: s.display_id }))
    },
    getConfig: (displayId) => engine!.getCaptureConfig(displayId),
    logger
  })

  coordinator.on('frame', (frame) => {
    perf?.recordFrame(frame)
    engine?.onRegionFrame(frame)
  })
  coordinator.on('heartbeat', (heartbeat) => perf?.recordHeartbeat(heartbeat))
  coordinator.on('fault', (fault) => engine?.onCaptureFault(fault.displayId, fault.message))

  displayManager.onChange(() => {
    logger.info('displays: changed', { displays: displayManager.list().map((d) => ({ id: d.id, bounds: d.boundsDip })) })
    engine?.onDisplaysChanged()
    perf?.resetForIdle()
    broadcastState()
  })

  registerIpc(
    {
      getState: getAppState,
      settings,
      engine,
      capture: coordinator,
      safety,
      calibration,
      logger,
      onSettingsApplied: () => {
        const s = settings!.get()
        safety?.register(s.emergencyShortcut)
        try {
          app.setLoginItemSettings({ openAtLogin: s.startWithWindows })
        } catch {
          // Optional feature; ignore failures.
        }
        broadcastState()
      },
      broadcastState: () => broadcastState(),
      openLogsDir: async () => {
        await shell.openPath(logsDir)
      }
    },
    () => app.quit()
  )

  // Register the emergency shortcut at startup, even before the engine runs.
  safety.register(settings.get().emergencyShortcut)
  perf.start()
  setupTray()

  app.on('second-instance', () => showDashboard())
  app.on('activate', () => showDashboard())
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => {
    quitting = true
    cleanup()
  })
  if (dashboardRef === null) showDashboard()
  startSmokeRun()
}

/**
 * Opt-in live smoke check for development (`PSEUDO_OLED_SMOKE_MS=8000 npm start`).
 * Turns the engine on, logs state and metrics after the given time, then stops overlays
 * and quits. Never runs unless the environment variable is set.
 */
function startSmokeRun(): void {
  const raw = process.env.PSEUDO_OLED_SMOKE_MS
  if (!raw) return
  const duration = Math.min(60000, Math.max(2000, Number.parseInt(raw, 10) || 0))
  if (!duration) return
  logger.info('smoke: scheduled', { durationMs: duration })
  setTimeout(() => {
    void engine?.enable()
  }, 500)
  setTimeout(() => {
    logger.info('smoke: report', {
      engine: engine?.snapshot() ?? null,
      metrics: perf?.snapshot() ?? null,
      appState: getAppState().engine
    })
    safety?.emergencyDisable('smoke')
  }, 500 + duration)
  setTimeout(() => {
    app.quit()
  }, 500 + duration + 1200)
}

app.on('second-instance', () => showDashboard())

process.on('uncaughtException', (error) => {
  try {
    logger.error('app: uncaught exception', { message: error.message, stack: error.stack })
  } catch {
    // Ignore.
  }
  try {
    cleanup()
  } finally {
    app.exit(1)
  }
})

process.on('unhandledRejection', (reason) => {
  try {
    logger.error('app: unhandled rejection', { reason: String(reason) })
  } catch {
    // Ignore.
  }
})

if (gotLock) {
  app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      try {
        logger.error('app: bootstrap failed', { error: String(error) })
      } finally {
        cleanup()
        app.quit()
      }
    })
}
