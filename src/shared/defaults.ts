import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  enabled: false,
  paused: false,
  selectedDisplayIds: [],
  sensitivity: 0.5,
  luminanceThreshold: 24,
  hysteresis: 8,
  minRegionWidthDip: 24,
  minRegionHeightDip: 24,
  minRegionAreaDip2: 1024,
  minFillRatio: 0.35,
  confidenceThreshold: 0.45,
  morphCloseRadiusDip: 4,
  overlayOpacity: 1.0,
  overlayPaddingDip: 2,
  analysisFps: 30,
  analysisLongestEdge: 640,
  temporalAlpha: 0.35,
  birthFrames: 2,
  deathFrames: 8,
  maxRegions: 24,
  exclusionZones: [],
  emergencyShortcut: 'CommandOrControl+Alt+Shift+X',
  lowResourceMode: false,
  previewMode: false,
  showBoundaries: false,
  startMinimizedToTray: false,
  startWithWindows: false
}

/** Map UI sensitivity (0..1) to a luminance threshold (40..8). Higher sensitivity catches darker pixels. */
export function sensitivityToThreshold(sensitivity: number): number {
  const s = Math.min(1, Math.max(0, sensitivity))
  return Math.round(40 - s * 32)
}

export function effectiveFps(settings: Pick<Settings, 'analysisFps' | 'lowResourceMode'>): number {
  return settings.lowResourceMode ? Math.min(10, settings.analysisFps) : settings.analysisFps
}

export function effectiveLongestEdge(settings: Pick<Settings, 'analysisLongestEdge' | 'lowResourceMode'>): number {
  return settings.lowResourceMode ? Math.min(320, settings.analysisLongestEdge) : settings.analysisLongestEdge
}

export const WATCHDOG_MS = 1500
export const SETTINGS_DEBOUNCE_MS = 300
export const METRICS_PUSH_MS = 500
export const PREVIEW_PUSH_MS = 100
export const MIN_WINDOWS_BUILD = 19041
