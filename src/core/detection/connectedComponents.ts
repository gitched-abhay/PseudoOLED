export interface ComponentStats {
  /** 1-based label in output order (top-to-bottom, then left-to-right). */
  label: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  pixelCount: number
  luminanceSum: number
}

interface Run {
  y: number
  start: number
  end: number
  label: number
}

/**
 * Connected-component analysis on a binary mask (1 = foreground) with 4-connectivity.
 * Uses run-length encoding and union-find. Deterministic order: top, then left.
 */
export function connectedComponents(
  mask: Uint8Array,
  w: number,
  h: number,
  luma?: Uint8Array | null
): ComponentStats[] {
  const parent: number[] = [0]
  const find = (a: number): number => {
    let root = a
    while (parent[root] !== root) root = parent[root]
    let cur = a
    while (parent[cur] !== root) {
      const next = parent[cur]
      parent[cur] = root
      cur = next
    }
    return root
  }
  const union = (a: number, b: number): number => {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) return ra
    if (ra < rb) {
      parent[rb] = ra
      return ra
    }
    parent[ra] = rb
    return rb
  }
  const newLabel = (): number => {
    const label = parent.length
    parent.push(label)
    return label
  }

  const runs: Run[] = []
  let prevRuns: Run[] = []

  for (let y = 0; y < h; y++) {
    const row = y * w
    const currentRuns: Run[] = []
    let x = 0
    while (x < w) {
      if (mask[row + x] !== 1) {
        x++
        continue
      }
      const start = x
      while (x < w && mask[row + x] === 1) x++
      const end = x - 1
      let label = -1
      let lo = 0
      // prevRuns are sorted by start. Skip runs that end before this run starts.
      while (lo < prevRuns.length && prevRuns[lo].end < start) lo++
      for (let k = lo; k < prevRuns.length && prevRuns[k].start <= end; k++) {
        const pr = prevRuns[k]
        if (pr.end >= start) {
          if (label === -1) label = find(pr.label)
          else label = union(label, pr.label)
        }
      }
      if (label === -1) label = newLabel()
      const run: Run = { y, start, end, label }
      runs.push(run)
      currentRuns.push(run)
    }
    prevRuns = currentRuns
  }

  if (runs.length === 0) return []

  // Aggregate per root. New sequential labels are assigned after sorting.
  interface Agg {
    root: number
    minX: number
    minY: number
    maxX: number
    maxY: number
    pixelCount: number
    luminanceSum: number
  }
  const byRoot = new Map<number, Agg>()
  for (const run of runs) {
    const root = find(run.label)
    let agg = byRoot.get(root)
    if (!agg) {
      agg = { root, minX: run.start, minY: run.y, maxX: run.end, maxY: run.y, pixelCount: 0, luminanceSum: 0 }
      byRoot.set(root, agg)
    }
    if (run.start < agg.minX) agg.minX = run.start
    if (run.end > agg.maxX) agg.maxX = run.end
    if (run.y < agg.minY) agg.minY = run.y
    if (run.y > agg.maxY) agg.maxY = run.y
    for (let px = run.start; px <= run.end; px++) {
      agg.pixelCount++
      if (luma) agg.luminanceSum += luma[run.y * w + px]
    }
  }

  const list = Array.from(byRoot.values()).sort((a, b) => a.minY - b.minY || a.minX - b.minX || a.maxX - b.maxX)
  return list.map((agg, index) => ({
    label: index + 1,
    minX: agg.minX,
    minY: agg.minY,
    maxX: agg.maxX,
    maxY: agg.maxY,
    pixelCount: agg.pixelCount,
    luminanceSum: agg.luminanceSum
  }))
}
