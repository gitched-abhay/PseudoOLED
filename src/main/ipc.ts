import { ipcMain } from 'electron'
import { IPC } from '@shared/ipcChannels'
import { parseRegionFrame } from '@shared/protocol'
import { sensitivityToThreshold } from '@shared/defaults'
import type { AppState, PatternType } from '@shared/types'
import type { SettingsStore } from './services/settingsStore'
import type { EngineController } from './services/engineController'
import type { CaptureCoordinator } from './capture/captureCoordinator'
import type { SafetyController } from './services/safetyController'
import type { CalibrationController } from './windows/testPatternWindow'
import { nullLogger, type LoggerLike } from './services/logger'

export interface IpcDeps {
  getState(): AppState
  settings: SettingsStore
  engine: EngineController
  capture: CaptureCoordinator
  safety: SafetyController
  calibration: CalibrationController
  /** Called after settings change so the main process can re-register shortcuts and broadcast. */
  onSettingsApplied(): void
  broadcastState(): void
  openLogsDir(): Promise<void>
  logger?: LoggerLike
}

const PATTERNS: readonly PatternType[] = ['black', 'white', 'gradient', 'checker', 'measurement']
const INVOKE_CHANNELS = [
  IPC.appGetState,
  IPC.appOpenLogs,
  IPC.settingsUpdate,
  IPC.settingsReset,
  IPC.engineSet,
  IPC.calibrationPattern,
  IPC.calibrationCompare,
  IPC.appShutdown
]

function sanitizePartial(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Settings update must be an object')
  }
  const partial = { ...(payload as Record<string, unknown>) }
  // Sensitivity drives the luminance threshold unless the caller sets the threshold explicitly.
  if (typeof partial.sensitivity === 'number' && partial.luminanceThreshold === undefined) {
    partial.luminanceThreshold = sensitivityToThreshold(partial.sensitivity)
  }
  return partial
}

export function registerIpc(deps: IpcDeps, requestQuit: () => void): void {
  const logger = deps.logger ?? nullLogger
  for (const channel of INVOKE_CHANNELS) ipcMain.removeHandler(channel)

  ipcMain.handle(IPC.appGetState, () => deps.getState())

  ipcMain.handle(IPC.appOpenLogs, async () => {
    await deps.openLogsDir()
    return true
  })

  ipcMain.handle(IPC.appShutdown, () => {
    setImmediate(requestQuit)
    return true
  })

  ipcMain.handle(IPC.settingsUpdate, (_event, payload) => {
    const next = deps.settings.update(sanitizePartial(payload))
    deps.onSettingsApplied()
    deps.engine.onSettingsChanged()
    deps.broadcastState()
    return next
  })

  ipcMain.handle(IPC.settingsReset, () => {
    const next = deps.settings.reset()
    deps.onSettingsApplied()
    deps.engine.onSettingsChanged()
    deps.broadcastState()
    return next
  })

  ipcMain.handle(IPC.engineSet, async (_event, payload) => {
    const action = (payload as { action?: unknown } | null)?.action
    if (action === 'enable') {
      deps.settings.update({ enabled: true, paused: false })
      await deps.engine.enable()
    } else if (action === 'disable') {
      deps.engine.disable()
      deps.settings.update({ enabled: false, paused: false })
    } else if (action === 'pause') {
      if (deps.engine.getState() === 'running') {
        deps.settings.update({ enabled: true, paused: true })
        deps.engine.pause()
      }
    } else if (action === 'resume') {
      deps.settings.update({ enabled: true, paused: false })
      await deps.engine.resume()
    } else if (action === 'stop') {
      deps.engine.emergencyDisable('dashboard')
    } else {
      throw new Error('Unknown engine action')
    }
    deps.broadcastState()
    return deps.engine.snapshot()
  })

  ipcMain.handle(IPC.calibrationPattern, (_event, payload) => {
    const data = payload as { type?: unknown; displayId?: unknown } | null
    const displayId = typeof data?.displayId === 'string' ? data.displayId : ''
    deps.engine.clearMeasurementTargets()
    if (data?.type === null || data?.type === undefined) {
      deps.calibration.close()
      deps.broadcastState()
      return null
    }
    if (typeof data.type !== 'string' || !PATTERNS.includes(data.type as PatternType)) {
      throw new Error('Unknown pattern type')
    }
    const spec = deps.calibration.show(data.type as PatternType, displayId)
    if (spec) deps.engine.setMeasurementTarget(spec.displayId, deps.calibration.measurementTarget(spec.displayId))
    deps.broadcastState()
    return spec
  })

  ipcMain.handle(IPC.calibrationCompare, () => {
    deps.engine.suppress(4000)
    return true
  })

  ipcMain.on(IPC.captureFrame, (_event, payload) => {
    const frame = parseRegionFrame(payload, 160)
    if (!frame) {
      logger.warn('ipc: dropped invalid region frame')
      return
    }
    deps.capture.handleFrame(frame)
  })

  ipcMain.on(IPC.captureReady, () => {
    deps.capture.handleCaptureReady()
  })

  ipcMain.on(IPC.captureHeartbeat, (_event, payload) => {
    const data = payload as { displayId?: unknown; captureFps?: unknown; analysisFps?: unknown } | null
    if (typeof data?.displayId !== 'string' || typeof data.captureFps !== 'number' || typeof data.analysisFps !== 'number') {
      return
    }
    deps.capture.handleHeartbeat({
      displayId: data.displayId,
      captureFps: Math.max(0, Math.min(240, data.captureFps)),
      analysisFps: Math.max(0, Math.min(240, data.analysisFps))
    })
  })

  ipcMain.on(IPC.captureFault, (_event, payload) => {
    const data = payload as { displayId?: unknown; message?: unknown } | null
    if (typeof data?.displayId !== 'string') return
    deps.capture.handleFault(data.displayId, typeof data.message === 'string' ? data.message : 'Capture error')
  })

  ipcMain.on(IPC.captureStarted, (_event, payload) => {
    const data = payload as { displayId?: unknown; frameWidth?: unknown; frameHeight?: unknown } | null
    if (
      typeof data?.displayId !== 'string' ||
      typeof data.frameWidth !== 'number' ||
      typeof data.frameHeight !== 'number'
    ) {
      return
    }
    deps.capture.handleStarted({ displayId: data.displayId, frameWidth: data.frameWidth, frameHeight: data.frameHeight })
  })

  ipcMain.on(IPC.testpatternClose, () => {
    deps.calibration.close()
    deps.engine.clearMeasurementTargets()
    deps.broadcastState()
  })
}

export function unregisterIpc(): void {
  for (const channel of INVOKE_CHANNELS) ipcMain.removeHandler(channel)
  ipcMain.removeAllListeners(IPC.captureReady)
  ipcMain.removeAllListeners(IPC.captureFrame)
  ipcMain.removeAllListeners(IPC.captureHeartbeat)
  ipcMain.removeAllListeners(IPC.captureFault)
  ipcMain.removeAllListeners(IPC.captureStarted)
  ipcMain.removeAllListeners(IPC.testpatternClose)
}
