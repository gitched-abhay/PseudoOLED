import { IPC } from '@shared/ipcChannels'
import type { OverlayFrame, OverlayMode, Rect } from '@shared/types'
import { heartbeatExpired, rectIou } from './overlayMath'

interface Item {
  rect: Rect
  target: Rect
  alpha: number
  targetAlpha: number
}

const canvas = document.getElementById('overlay') as HTMLCanvasElement
const ctx = canvas.getContext('2d')

let dpr = window.devicePixelRatio || 1
let items: Item[] = []
let mode: OverlayMode = 'fill'
let layerOpacity = 1
let targetLayerOpacity = 1
let lastFrameAt = 0
let lastSeq = -1
let rafId = 0
let lastTick = 0

function resize(): void {
  dpr = window.devicePixelRatio || 1
  const w = window.innerWidth
  const h = window.innerHeight
  canvas.width = Math.max(1, Math.round(w * dpr))
  canvas.height = Math.max(1, Math.round(h * dpr))
  canvas.style.width = `${w}px`
  canvas.style.height = `${h}px`
  draw()
}

function clearAll(): void {
  items = []
  layerOpacity = 0
  targetLayerOpacity = 0
  lastTick = 0
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
}

function draw(): void {
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  for (const item of items) {
    if (item.alpha <= 0.01) continue
    const x = Math.round(item.rect.x * dpr)
    const y = Math.round(item.rect.y * dpr)
    const w = Math.round(item.rect.width * dpr)
    const h = Math.round(item.rect.height * dpr)
    if (w <= 0 || h <= 0) continue
    if (mode === 'boundary') {
      ctx.strokeStyle = `rgba(245, 165, 36, ${Math.max(0, Math.min(1, item.alpha))})`
      ctx.lineWidth = Math.max(1, Math.round(dpr))
      ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
    } else {
      const a = Math.max(0, Math.min(1, item.alpha * layerOpacity))
      ctx.fillStyle = `rgba(0, 0, 0, ${a})`
      ctx.fillRect(x, y, w, h)
    }
  }
}

function tick(now: number): void {
  rafId = 0
  const dt = lastTick ? Math.min(50, now - lastTick) : 16
  lastTick = now
  // Exponential approach with an 80 ms time constant for bounds and fades.
  const k = 1 - Math.exp(-dt / 80)
  let moving = false
  for (const item of items) {
    const dx = item.target.x - item.rect.x
    const dy = item.target.y - item.rect.y
    const dw = item.target.width - item.rect.width
    const dh = item.target.height - item.rect.height
    item.rect.x += dx * k
    item.rect.y += dy * k
    item.rect.width += dw * k
    item.rect.height += dh * k
    item.alpha += (item.targetAlpha - item.alpha) * k
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dw) + Math.abs(dh) > 0.25) moving = true
    if (Math.abs(item.targetAlpha - item.alpha) > 0.01) moving = true
  }
  layerOpacity += (targetLayerOpacity - layerOpacity) * k
  if (Math.abs(targetLayerOpacity - layerOpacity) > 0.01) moving = true
  items = items.filter((item) => !(item.targetAlpha === 0 && item.alpha < 0.01))
  draw()
  if (moving) {
    rafId = requestAnimationFrame(tick)
  } else {
    lastTick = 0
  }
}

function schedule(): void {
  if (!rafId) {
    lastTick = 0
    rafId = requestAnimationFrame(tick)
  }
}

function applyFrame(frame: OverlayFrame): void {
  if (frame.rectsDip.length === 0) {
    clearAll()
    return
  }
  const next = frame.rectsDip
  mode = frame.mode
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const animate = frame.animate !== false && !reduceMotion
  targetLayerOpacity = frame.opacity
  if (!animate) {
    layerOpacity = targetLayerOpacity
    items = next.map((r) => ({ rect: { ...r }, target: { ...r }, alpha: 1, targetAlpha: 1 }))
    draw()
    return
  }

  const pairs: Array<{ item: number; rect: number; score: number }> = []
  for (let i = 0; i < items.length; i++) {
    for (let j = 0; j < next.length; j++) {
      const score = rectIou(items[i].target, next[j])
      if (score > 0.2) pairs.push({ item: i, rect: j, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)
  const matchedItems = new Set<number>()
  const matchedRects = new Set<number>()
  for (const p of pairs) {
    if (matchedItems.has(p.item) || matchedRects.has(p.rect)) continue
    matchedItems.add(p.item)
    matchedRects.add(p.rect)
    const item = items[p.item]
    item.target = { ...next[p.rect] }
    item.targetAlpha = 1
  }
  for (let i = 0; i < items.length; i++) {
    if (!matchedItems.has(i)) items[i].targetAlpha = 0
  }
  for (let j = 0; j < next.length; j++) {
    if (matchedRects.has(j)) continue
    items.push({ rect: { ...next[j] }, target: { ...next[j] }, alpha: 0, targetAlpha: 1 })
  }
  schedule()
}

window.pseudo.on(IPC.overlayFrame, (payload) => {
  const frame = payload as OverlayFrame
  if (!frame || !Array.isArray(frame.rectsDip)) return
  if (typeof frame.seq === 'number' && frame.seq <= lastSeq) return
  lastSeq = frame.seq
  lastFrameAt = performance.now()
  applyFrame(frame)
})

window.pseudo.on(IPC.overlayClear, () => {
  lastFrameAt = 0
  clearAll()
})

// Renderer-side watchdog: a hung main process can never leave black boxes on screen.
setInterval(() => {
  if (heartbeatExpired(lastFrameAt, performance.now())) {
    lastFrameAt = 0
    clearAll()
  }
}, 250)

window.addEventListener('resize', resize)
resize()
