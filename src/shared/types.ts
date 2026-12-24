export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface DisplayInfo {
  /** Electron display id as a string. */
  id: string
  label: string
  /** Bounds in DIP. May have negative x/y on multi-monitor layouts. */
  boundsDip: Rect
  scaleFactor: number
  /** Physical pixels. */
  physical: Size
  internal: boolean
}

export type EngineState = 'idle' | 'running' | 'paused' | 'safe' | 'fault'

export interface DetectedRegion {
  /** Rectangle in DIP, clamped to the display. */
  rect: Rect
  areaDip2: number
  /** Foreground pixels divided by bounding-box area, 0..1. */
  fillRatio: number
  meanLuma: number
  confidence: number
}

export type TrackState = 'pending' | 'birth' | 'stable' | 'dying'

export interface TrackedRegion {
  id: number
  /** Rectangle in DIP. */
  rectDip: Rect
  confidence: number
  meanLuma: number
  /** pending tracks are not yet visible; the smoother does not return them. */
  state: TrackState
  hits: number
  misses: number
}

export interface FrameStats {
  meanLuma: number
  /** Overlay area divided by display area, 0..1 (computed after smoothing). */
  overlayAreaRatio: number
  /** Cheap content hash to detect frozen frames. */
  frameHash: number
}

export interface RegionFrame {
  seq: number
  displayId: string
  tsMs: number
  /** Visible tracked regions in DIP, already clipped by exclusion holes. */
  regions: TrackedRegion[]
  stats: FrameStats
  processingMs: number
}

export interface DetectionConfig {
  sensitivity: number
  luminanceThreshold: number
  hysteresis: number
  minRegionWidthDip: number
  minRegionHeightDip: number
  minRegionAreaDip2: number
  minFillRatio: number
  confidenceThreshold: number
  morphCloseRadiusDip: number
  maxRegions: number
  temporalAlpha: number
  birthFrames: number
  deathFrames: number
  /** Holes subtracted from final regions (exclusion zones, dashboard, etc.), display DIP. */
  holesDip: Rect[]
}

export interface ExclusionZone {
  displayId: string
  rectDip: Rect
}

export interface CaptureRuntimeConfig {
  detection: DetectionConfig
  analysisFps: number
  analysisLongestEdge: number
  lowResourceMode: boolean
}

export interface CaptureStartPayload {
  displayId: string
  sourceId: string
  physical: Size
  boundsDip: Rect
  config: CaptureRuntimeConfig
}

export interface CaptureHeartbeat {
  displayId: string
  captureFps: number
  analysisFps: number
}

export interface CaptureStarted {
  displayId: string
  frameWidth: number
  frameHeight: number
}

export type OverlayMode = 'fill' | 'boundary'

export interface OverlayFrame {
  seq: number
  /** Rectangles relative to the overlay window, in DIP. */
  rectsDip: Rect[]
  opacity: number
  mode: OverlayMode
  tsMs: number
  /** False in low-resource mode or when reduced motion is requested. */
  animate?: boolean
}

export interface Settings {
  version: number
  enabled: boolean
  paused: boolean
  /** Empty means all displays. */
  selectedDisplayIds: string[]
  sensitivity: number
  luminanceThreshold: number
  hysteresis: number
  minRegionWidthDip: number
  minRegionHeightDip: number
  minRegionAreaDip2: number
  minFillRatio: number
  confidenceThreshold: number
  morphCloseRadiusDip: number
  overlayOpacity: number
  overlayPaddingDip: number
  analysisFps: number
  analysisLongestEdge: number
  temporalAlpha: number
  birthFrames: number
  deathFrames: number
  maxRegions: number
  exclusionZones: ExclusionZone[]
  emergencyShortcut: string
  lowResourceMode: boolean
  previewMode: boolean
  showBoundaries: boolean
  startMinimizedToTray: boolean
  startWithWindows: boolean
}

export interface EngineSnapshot {
  state: EngineState
  enabled: boolean
  reason: string | null
  displayIds: string[]
  overlayCount: number
  threshold: number
  safeMode: boolean
  overlaySupported: boolean
}

export interface MetricsSnapshot {
  analysisFps: number
  captureFps: number
  latencyMsP50: number
  latencyMsP95: number
  cpuPercent: number
  memoryMb: number
  gpuPercent: number | null
  regionCount: number
  dropCount: number
  tsMs: number
}

export interface PreviewDisplay {
  display: DisplayInfo
  regions: Rect[]
}

export interface PreviewFrame {
  tsMs: number
  displays: PreviewDisplay[]
}

export interface ToastMessage {
  id: number
  kind: 'info' | 'warn' | 'error' | 'ok'
  text: string
}

export interface PatternSpec {
  type: PatternType
  displayId: string
}

export type PatternType = 'black' | 'white' | 'gradient' | 'checker' | 'measurement'

export interface AccuracyResult {
  displayId: string
  expectedDip: Rect
  detectedDip: Rect | null
  maxEdgeErrorDip: number | null
  tsMs: number
}

export interface AppState {
  version: string
  settings: Settings
  engine: EngineSnapshot
  displays: DisplayInfo[]
  metrics: MetricsSnapshot
  shortcut: string
  shortcutRegistered: boolean
  osSupported: boolean
  osBuild: number
  userDataPath: string
}
