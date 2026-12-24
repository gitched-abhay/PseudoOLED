import type { DetectedRegion, Rect, TrackedRegion, TrackState } from '@shared/types'

export interface SmoothOptions {
  /** Exponential smoothing factor for bounds, 0..1. */
  alpha: number
  /** Consecutive matches before a track becomes visible. */
  birthFrames: number
  /** Consecutive misses before a visible track is removed. */
  deathFrames: number
  /** Minimum intersection-over-union for a match. */
  iouThreshold: number
  /** Fallback match when IoU is too low: centroid distance in DIP. */
  centroidDistanceDip: number
}

export const DEFAULT_SMOOTH_OPTIONS: SmoothOptions = {
  alpha: 0.35,
  birthFrames: 2,
  deathFrames: 8,
  iouThreshold: 0.3,
  centroidDistanceDip: 24
}

interface Track {
  id: number
  x: number
  y: number
  w: number
  h: number
  confidence: number
  meanLuma: number
  hits: number
  misses: number
  visible: boolean
  state: TrackState
}

function iou(a: Rect, b: Rect): number {
  const ox = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const oy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  const inter = ox * oy
  if (inter <= 0) return 0
  const union = a.width * a.height + b.width * b.height - inter
  return union > 0 ? inter / union : 0
}

function centroidDistance(a: Rect, b: Rect): number {
  const ax = a.x + a.width / 2
  const ay = a.y + a.height / 2
  const bx = b.x + b.width / 2
  const by = b.y + b.height / 2
  return Math.hypot(ax - bx, ay - by)
}

/**
 * Stateful temporal tracker. Removes flicker with a birth/death hysteresis, stabilises bounds
 * with exponential smoothing and keeps a stable id per region for overlay interpolation.
 * Only visible tracks (birth, stable, dying) are returned; pending tracks are kept internally.
 */
export class RegionSmoother {
  private tracks: Track[] = []
  private nextId = 1

  reset(): void {
    this.tracks = []
    this.nextId = 1
  }

  update(next: DetectedRegion[], _tsMs: number, opts: SmoothOptions): TrackedRegion[] {
    const tracks = this.tracks
    const matchedTrack = new Set<number>()
    const matchedDet = new Set<number>()

    // Greedy matching by best IoU first.
    const iouCandidates: Array<{ ti: number; di: number; score: number }> = []
    for (let ti = 0; ti < tracks.length; ti++) {
      const tr = tracks[ti]
      const rect: Rect = { x: tr.x, y: tr.y, width: tr.w, height: tr.h }
      for (let di = 0; di < next.length; di++) {
        const score = iou(rect, next[di].rect)
        if (score > opts.iouThreshold) iouCandidates.push({ ti, di, score })
      }
    }
    iouCandidates.sort((a, b) => b.score - a.score || a.ti - b.ti || a.di - b.di)
    for (const c of iouCandidates) {
      if (matchedTrack.has(c.ti) || matchedDet.has(c.di)) continue
      matchedTrack.add(c.ti)
      matchedDet.add(c.di)
      this.match(tracks[c.ti], next[c.di], opts)
    }

    // Centroid fallback for whatever is still unmatched.
    const distCandidates: Array<{ ti: number; di: number; dist: number }> = []
    for (let ti = 0; ti < tracks.length; ti++) {
      if (matchedTrack.has(ti)) continue
      const tr = tracks[ti]
      const rect: Rect = { x: tr.x, y: tr.y, width: tr.w, height: tr.h }
      for (let di = 0; di < next.length; di++) {
        if (matchedDet.has(di)) continue
        const dist = centroidDistance(rect, next[di].rect)
        if (dist < opts.centroidDistanceDip) distCandidates.push({ ti, di, dist })
      }
    }
    distCandidates.sort((a, b) => a.dist - b.dist || a.ti - b.ti || a.di - b.di)
    for (const c of distCandidates) {
      if (matchedTrack.has(c.ti) || matchedDet.has(c.di)) continue
      matchedTrack.add(c.ti)
      matchedDet.add(c.di)
      this.match(tracks[c.ti], next[c.di], opts)
    }

    // Update unmatched existing tracks: pending ones are dropped, visible ones age and die.
    const existingCount = tracks.length
    const survivors: Track[] = []
    for (let ti = 0; ti < existingCount; ti++) {
      const tr = tracks[ti]
      if (matchedTrack.has(ti)) {
        survivors.push(tr)
        continue
      }
      if (!tr.visible) continue // pending track lost its detection
      tr.misses++
      if (tr.misses >= opts.deathFrames) continue
      tr.state = 'dying'
      survivors.push(tr)
    }

    // Unmatched detections start new tracks.
    for (let di = 0; di < next.length; di++) {
      if (matchedDet.has(di)) continue
      const d = next[di]
      const visible = opts.birthFrames <= 1
      survivors.push({
        id: this.nextId++,
        x: d.rect.x,
        y: d.rect.y,
        w: d.rect.width,
        h: d.rect.height,
        confidence: d.confidence,
        meanLuma: d.meanLuma,
        hits: 1,
        misses: 0,
        visible,
        state: visible ? 'birth' : 'pending'
      })
    }
    this.tracks = survivors

    const out: TrackedRegion[] = []
    for (const tr of this.tracks) {
      if (!tr.visible) continue
      out.push({
        id: tr.id,
        rectDip: this.roundedRect(tr),
        confidence: tr.confidence,
        meanLuma: tr.meanLuma,
        state: tr.state,
        hits: tr.hits,
        misses: tr.misses
      })
    }
    return out
  }

  private match(tr: Track, d: DetectedRegion, opts: SmoothOptions): void {
    const alpha = Math.min(1, Math.max(0, opts.alpha))
    tr.x += alpha * (d.rect.x - tr.x)
    tr.y += alpha * (d.rect.y - tr.y)
    tr.w += alpha * (d.rect.width - tr.w)
    tr.h += alpha * (d.rect.height - tr.h)
    tr.confidence = d.confidence
    tr.meanLuma = d.meanLuma
    tr.hits++
    tr.misses = 0
    if (tr.visible) {
      tr.state = 'stable'
    } else if (tr.hits >= opts.birthFrames) {
      tr.visible = true
      tr.state = 'birth'
    } else {
      tr.state = 'pending'
    }
  }

  private roundedRect(tr: Track): Rect {
    const left = Math.round(tr.x)
    const top = Math.round(tr.y)
    const right = Math.round(tr.x + tr.w)
    const bottom = Math.round(tr.y + tr.h)
    return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
  }
}
