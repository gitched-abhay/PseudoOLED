import type { FrameStats, Rect, RegionFrame, TrackedRegion } from './types'

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function isValidRect(v: unknown): v is Rect {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return (
    isFiniteNumber(r.x) &&
    isFiniteNumber(r.y) &&
    isFiniteNumber(r.width) &&
    isFiniteNumber(r.height) &&
    r.width >= 0 &&
    r.height >= 0
  )
}

function parseTrackedRegion(v: unknown): TrackedRegion | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  if (!isFiniteNumber(r.id) || !isValidRect(r.rectDip)) return null
  if (!isFiniteNumber(r.confidence) || !isFiniteNumber(r.meanLuma)) return null
  if (r.state !== 'pending' && r.state !== 'birth' && r.state !== 'stable' && r.state !== 'dying') return null
  if (!isFiniteNumber(r.hits) || !isFiniteNumber(r.misses)) return null
  return {
    id: r.id,
    rectDip: r.rectDip,
    confidence: r.confidence,
    meanLuma: r.meanLuma,
    state: r.state,
    hits: r.hits,
    misses: r.misses
  }
}

function parseStats(v: unknown): FrameStats | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Record<string, unknown>
  if (!isFiniteNumber(s.meanLuma) || !isFiniteNumber(s.overlayAreaRatio) || !isFiniteNumber(s.frameHash)) {
    return null
  }
  return { meanLuma: s.meanLuma, overlayAreaRatio: s.overlayAreaRatio, frameHash: s.frameHash }
}

/** Parse an untrusted region frame from the capture renderer. Returns null when invalid. */
export function parseRegionFrame(v: unknown, maxRegions = 64): RegionFrame | null {
  if (!v || typeof v !== 'object') return null
  const f = v as Record<string, unknown>
  if (!isFiniteNumber(f.seq) || typeof f.displayId !== 'string' || f.displayId.length === 0) return null
  if (!isFiniteNumber(f.tsMs) || !isFiniteNumber(f.processingMs) || f.processingMs < 0) return null
  if (!Array.isArray(f.regions) || f.regions.length > maxRegions) return null
  const regions: TrackedRegion[] = []
  for (const raw of f.regions) {
    const parsed = parseTrackedRegion(raw)
    if (!parsed) return null
    regions.push(parsed)
  }
  const stats = parseStats(f.stats)
  if (!stats) return null
  return {
    seq: f.seq,
    displayId: f.displayId,
    tsMs: f.tsMs,
    regions,
    stats,
    processingMs: f.processingMs
  }
}
