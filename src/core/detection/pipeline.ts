import type { DetectionConfig, DetectedRegion, FrameStats, Rect, TrackedRegion } from '@shared/types'
import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import { mapAnalysisRectToDip, rectArea } from '@core/coords/coordinateMapper'
import { computeLuminance, meanLuminance } from '@core/analysis/luminance'
import { thresholdDark } from '@core/analysis/threshold'
import { closeMask, openMask } from './morphology'
import { connectedComponents } from './connectedComponents'
import { computeRawRegion, type FeatureOptions, type RawRegion } from './features'
import { filterRawRegions, toDetectedRegions } from './regionFilter'
import { mergeRawRegions } from './regionMerger'
import { subtractRects } from './exclusion'
import { RegionSmoother } from './temporalSmoother'

export interface PipelineOptions {
  detection: DetectionConfig
  geometry: AnalysisGeometry
}

export interface PipelineState {
  prevMask: Uint8Array | null
  smoother: RegionSmoother
  buffers: {
    luma: Uint8Array | null
    darkRaw: Uint8Array | null
    prevCopy: Uint8Array | null
    brightRaw: Uint8Array | null
    brightOpen: Uint8Array | null
    brightMask: Uint8Array | null
    darkOpen: Uint8Array | null
  }
}

export interface PipelineResult {
  regions: TrackedRegion[]
  stats: FrameStats
  timings: Record<string, number>
}

export function createPipelineState(): PipelineState {
  return {
    prevMask: null,
    smoother: new RegionSmoother(),
    buffers: {
      luma: null,
      darkRaw: null,
      prevCopy: null,
      brightRaw: null,
      brightOpen: null,
      brightMask: null,
      darkOpen: null
    }
  }
}

const MERGE_GAP_DIP = 8

/** Run the full detection pipeline on one RGBA analysis frame. */
export function runPipeline(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tsMs: number,
  options: PipelineOptions,
  state: PipelineState
): PipelineResult {
  const tStart = performance.now()
  const timings: Record<string, number> = {}
  const det = options.detection
  const geometry = options.geometry
  const n = width * height
  const buf = state.buffers
  if (!buf.luma || buf.luma.length !== n) {
    buf.luma = new Uint8Array(n)
    buf.darkRaw = new Uint8Array(n)
    buf.prevCopy = new Uint8Array(n)
    buf.brightRaw = new Uint8Array(n)
    buf.brightOpen = new Uint8Array(n)
    buf.brightMask = new Uint8Array(n)
    buf.darkOpen = new Uint8Array(n)
  }
  const luma = buf.luma as Uint8Array
  const darkRaw = buf.darkRaw as Uint8Array
  const prevCopy = buf.prevCopy as Uint8Array
  const brightRaw = buf.brightRaw as Uint8Array
  const brightOpen = buf.brightOpen as Uint8Array
  const brightMask = buf.brightMask as Uint8Array
  const darkOpen = buf.darkOpen as Uint8Array

  let t = performance.now()
  computeLuminance(rgba, luma, width, height)
  const frameMeanLuma = meanLuminance(luma)
  timings.luma = performance.now() - t

  t = performance.now()
  const low = det.luminanceThreshold
  const high = det.hysteresis
  const prev = state.prevMask && state.prevMask.length === n ? state.prevMask : null
  thresholdDark(luma, darkRaw, width, height, { low, high }, prev)
  // Keep the raw mask for the next frame's hysteresis by swapping two reusable buffers.
  prevCopy.set(darkRaw)
  state.prevMask = prevCopy
  buf.prevCopy = prev && prev !== prevCopy ? prev : new Uint8Array(n)
  timings.threshold = performance.now() - t

  t = performance.now()
  const dipPerPxX = geometry.analysisSize.width > 0 ? geometry.boundsDip.width / geometry.analysisSize.width : 1
  const closeRadius = Math.min(9, Math.max(0, Math.round(det.morphCloseRadiusDip / Math.max(1e-9, dipPerPxX))))
  darkOpen.set(openMask(darkRaw, width, height, 1))
  const darkMask = closeMask(darkOpen, width, height, closeRadius)
  timings.morphology = performance.now() - t

  t = performance.now()
  const components = connectedComponents(darkMask, width, height, luma)
  const featureOpts: FeatureOptions = {
    luminanceThreshold: low,
    hysteresis: high,
    minRegionAreaDip2: det.minRegionAreaDip2
  }
  let raw: RawRegion[] = components.map((c) =>
    computeRawRegion(
      { x: c.minX, y: c.minY, width: c.maxX - c.minX + 1, height: c.maxY - c.minY + 1 },
      c.pixelCount,
      c.luminanceSum,
      geometry,
      featureOpts
    )
  )
  const filterOpts = {
    minWidthDip: det.minRegionWidthDip,
    minHeightDip: det.minRegionHeightDip,
    minAreaDip2: det.minRegionAreaDip2,
    minFillRatio: det.minFillRatio,
    confidenceThreshold: det.confidenceThreshold,
    maxRegions: det.maxRegions
  }
  raw = filterRawRegions(raw, filterOpts, geometry)
  if (raw.length > 1) {
    raw = mergeRawRegions(raw, MERGE_GAP_DIP, geometry, (rect, pixelCount, luminanceSum) =>
      computeRawRegion(rect, pixelCount, luminanceSum, geometry, featureOpts)
    )
    raw = filterRawRegions(raw, filterOpts, geometry)
  }
  let detected: DetectedRegion[] = toDetectedRegions(raw, geometry)
  timings.detect = performance.now() - t

  // Large enclosed bright areas (icons, windows, blocks) are cut out so overlays never cover them.
  t = performance.now()
  const brightLevel = low + Math.max(0, high)
  let brightCount = 0
  for (let i = 0; i < n; i++) {
    const bright = luma[i] > brightLevel ? 1 : 0
    brightRaw[i] = bright
    brightCount += bright
  }
  const brightHoles: Rect[] = []
  if (brightCount > 0 && brightCount < n) {
    brightOpen.set(openMask(brightRaw, width, height, 1))
    brightMask.set(closeMask(brightOpen, width, height, closeRadius))
  }
  const brightComps = brightCount > 0 && brightCount < n ? connectedComponents(brightMask, width, height) : []
  for (const c of brightComps) {
    const r = mapAnalysisRectToDip(
      { x: c.minX, y: c.minY, width: c.maxX - c.minX + 1, height: c.maxY - c.minY + 1 },
      geometry
    )
    if (
      r.width >= det.minRegionWidthDip &&
      r.height >= det.minRegionHeightDip &&
      r.width * r.height >= det.minRegionAreaDip2
    ) {
      brightHoles.push(r)
    }
  }
  const containedHoles = (region: Rect): Rect[] => {
    const out: Rect[] = []
    for (const h of brightHoles) {
      const inside =
        h.x >= region.x &&
        h.y >= region.y &&
        h.x + h.width <= region.x + region.width &&
        h.y + h.height <= region.y + region.height
      const same = h.x === region.x && h.y === region.y && h.width === region.width && h.height === region.height
      if (inside && !same) out.push(h)
    }
    return out
  }
  const pieces: DetectedRegion[] = []
  for (const d of detected) {
    let rects: Rect[] = [d.rect]
    const holes = containedHoles(d.rect)
    if (holes.length) rects = subtractRects(rects, holes)
    if (det.holesDip.length) rects = subtractRects(rects, det.holesDip)
    for (const rect of rects) {
      if (rect.width <= 0 || rect.height <= 0) continue
      pieces.push({ ...d, rect })
    }
  }
  const maxPieces = Math.max(1, det.maxRegions * 4)
  if (pieces.length > maxPieces) {
    pieces.sort((a, b) => rectArea(b.rect) * b.confidence - rectArea(a.rect) * a.confidence)
    pieces.length = maxPieces
  }
  detected = pieces
  timings.holes = performance.now() - t

  t = performance.now()
  const regions = state.smoother.update(detected, tsMs, {
    alpha: det.temporalAlpha,
    birthFrames: det.birthFrames,
    deathFrames: det.deathFrames,
    iouThreshold: 0.3,
    centroidDistanceDip: 24
  })
  timings.smooth = performance.now() - t

  const displayArea = Math.max(1, geometry.boundsDip.width * geometry.boundsDip.height)
  let overlayArea = 0
  for (const r of regions) overlayArea += rectArea(r.rectDip)
  const overlayAreaRatio = Math.min(1, Math.max(0, overlayArea / displayArea))

  let hash = 2166136261
  for (let i = 0; i < n; i += 97) {
    hash ^= luma[i]
    hash = Math.imul(hash, 16777619)
  }

  const stats: FrameStats = { meanLuma: frameMeanLuma, overlayAreaRatio, frameHash: hash >>> 0 }
  timings.total = performance.now() - tStart
  return { regions, stats, timings }
}
