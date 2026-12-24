import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import { createPipelineState, runPipeline, type PipelineState } from '@core/detection/pipeline'
import type { CaptureRuntimeConfig, Size } from '@shared/types'
import type { WorkerIn, WorkerOut } from './protocol'

interface DisplayWorkerState {
  state: PipelineState
  config: CaptureRuntimeConfig | null
  geometry: AnalysisGeometry | null
  canvas: OffscreenCanvas | null
  ctx: OffscreenCanvasRenderingContext2D | null
  sizeKey: string
}

const displays = new Map<string, DisplayWorkerState>()

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerIn>) => void) | null
  postMessage(message: WorkerOut): void
}

function getEntry(displayId: string): DisplayWorkerState {
  let entry = displays.get(displayId)
  if (!entry) {
    entry = {
      state: createPipelineState(),
      config: null,
      geometry: null,
      canvas: null,
      ctx: null,
      sizeKey: ''
    }
    displays.set(displayId, entry)
  }
  return entry
}

function ensureCanvas(entry: DisplayWorkerState, size: Size): boolean {
  const key = `${size.width}x${size.height}`
  if (entry.canvas && entry.sizeKey === key) return false
  entry.canvas = new OffscreenCanvas(size.width, size.height)
  entry.ctx = entry.canvas.getContext('2d', { willReadFrequently: true })
  entry.sizeKey = key
  return true
}

scope.onmessage = (event: MessageEvent<WorkerIn>): void => {
  const msg = event.data
  if (msg.type === 'configure') {
    const entry = getEntry(msg.displayId)
    const sizeChanged = entry.sizeKey !== `${msg.geometry.analysisSize.width}x${msg.geometry.analysisSize.height}`
    entry.config = msg.config
    entry.geometry = msg.geometry
    if (sizeChanged && entry.sizeKey !== '') {
      // Fresh tracking state when the analysis size changes.
      entry.state = createPipelineState()
    }
    ensureCanvas(entry, msg.geometry.analysisSize)
    scope.postMessage({ type: 'configured', displayId: msg.displayId })
    return
  }
  if (msg.type === 'dispose') {
    displays.delete(msg.displayId)
    return
  }
  if (msg.type === 'frame') {
    const entry = getEntry(msg.displayId)
    const t0 = performance.now()
    const geometry = entry.geometry
    const config = entry.config
    const bitmap = msg.bitmap
    if (!geometry || !config || !entry.ctx) {
      bitmap.close()
      return
    }
    const { width, height } = geometry.analysisSize
    entry.ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const image = entry.ctx.getImageData(0, 0, width, height)
    const result = runPipeline(image.data, width, height, msg.tsMs, { detection: config.detection, geometry }, entry.state)
    const processingMs = performance.now() - t0
    scope.postMessage({
      type: 'result',
      displayId: msg.displayId,
      seq: msg.seq,
      tsMs: msg.tsMs,
      regions: result.regions,
      stats: result.stats,
      processingMs,
      timings: result.timings,
      analysisSize: { width, height }
    })
  }
}
