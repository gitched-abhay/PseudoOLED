import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import type { CaptureRuntimeConfig, FrameStats, Size, TrackedRegion } from '@shared/types'

export interface WorkerConfigure {
  type: 'configure'
  displayId: string
  config: CaptureRuntimeConfig
  geometry: AnalysisGeometry
}

export interface WorkerFrame {
  type: 'frame'
  displayId: string
  seq: number
  tsMs: number
  bitmap: ImageBitmap
}

export interface WorkerDispose {
  type: 'dispose'
  displayId: string
}

export type WorkerIn = WorkerConfigure | WorkerFrame | WorkerDispose

export interface WorkerResult {
  type: 'result'
  displayId: string
  seq: number
  tsMs: number
  regions: TrackedRegion[]
  stats: FrameStats
  processingMs: number
  timings: Record<string, number>
  analysisSize: Size
}

export interface WorkerConfigAck {
  type: 'configured'
  displayId: string
}

export type WorkerOut = WorkerResult | WorkerConfigAck
