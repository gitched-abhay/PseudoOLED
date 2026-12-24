import { createPipelineState, runPipeline } from '../src/core/detection/pipeline'
import type { AnalysisGeometry } from '../src/core/coords/coordinateMapper'
import { makeConfig } from '../tests/helpers/detection'
import { fillRect, makeFrame } from '../tests/helpers/frames'

function bench(label: string, w: number, h: number, boundsW: number, boundsH: number): void {
  const geometry: AnalysisGeometry = {
    analysisSize: { width: w, height: h },
    captureSize: { width: boundsW, height: boundsH },
    boundsDip: { x: 0, y: 0, width: boundsW, height: boundsH },
    scaleFactor: 1
  }
  // A busier frame: dark background, a bright header, a bright window and a bright video block.
  const frame = makeFrame(w, h, [4, 4, 6])
  fillRect(frame, w, h, 0, 0, w, Math.round(h * 0.1), [240, 240, 240])
  fillRect(frame, w, h, Math.round(w * 0.55), Math.round(h * 0.25), Math.round(w * 0.3), Math.round(h * 0.4), [220, 190, 90])
  fillRect(frame, w, h, Math.round(w * 0.1), Math.round(h * 0.35), Math.round(w * 0.2), Math.round(h * 0.25), [200, 200, 220])
  const state = createPipelineState()
  const config = makeConfig({ birthFrames: 2, deathFrames: 8 })
  for (let i = 0; i < 20; i++) runPipeline(frame, w, h, i * 16, { detection: config, geometry }, state)
  const totals: number[] = []
  const stages: Record<string, number[]> = {}
  const iterations = 150
  for (let i = 0; i < iterations; i++) {
    const r = runPipeline(frame, w, h, 1000 + i * 16, { detection: config, geometry }, state)
    totals.push(r.timings.total)
    for (const [k, v] of Object.entries(r.timings)) {
      if (k === 'total') continue
      ;(stages[k] ??= []).push(v)
    }
  }
  totals.sort((a, b) => a - b)
  const pct = (arr: number[], p: number): number => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
  const p50 = pct(totals, 0.5)
  const p95 = pct(totals, 0.95)
  const parts = Object.entries(stages)
    .map(([k, v]) => {
      v.sort((a, b) => a - b)
      return `${k} p95=${pct(v, 0.95).toFixed(2)}ms`
    })
    .join(' ')
  console.log(
    `${label}: ${w}x${h} total p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms (budget 60fps=16.7ms, 30fps=33.3ms) | ${parts}`
  )
}

bench('balanced', 640, 360, 1920, 1080)
bench('low-resource', 320, 180, 1920, 1080)
bench('large-display', 640, 360, 2560, 1440)
