import { IPC } from '@shared/ipcChannels'
import type { PatternType, Rect } from '@shared/types'
import { CHECKER_SIZE_DIP, GRADIENT_STEPS, patternPixel } from './patternMath'

interface SetPayload {
  type: PatternType
  measurementRectDip: Rect | null
  hint: string
}

const canvas = document.getElementById('pattern') as HTMLCanvasElement
const ctx = canvas.getContext('2d')
const hintEl = document.getElementById('hint') as HTMLDivElement
let current: SetPayload | null = null

function render(): void {
  if (!ctx || !current) return
  const dpr = window.devicePixelRatio || 1
  const w = window.innerWidth
  const h = window.innerHeight
  const px = (v: number): number => Math.round(v * dpr)

  if (current.type === 'gradient') {
    for (let i = 0; i < GRADIENT_STEPS; i++) {
      const x0 = Math.floor((i * w) / GRADIENT_STEPS)
      const x1 = Math.floor(((i + 1) * w) / GRADIENT_STEPS)
      const c = patternPixel('gradient', x0, 0, w, h, null)
      ctx.fillStyle = `rgb(${c.r}, ${c.g}, ${c.b})`
      ctx.fillRect(px(x0), 0, px(x1 - x0), px(h))
    }
  } else if (current.type === 'checker') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, px(w), px(h))
    ctx.fillStyle = '#000000'
    const cellsX = Math.ceil(w / CHECKER_SIZE_DIP)
    const cellsY = Math.ceil(h / CHECKER_SIZE_DIP)
    for (let cy = 0; cy < cellsY; cy++) {
      for (let cx = 0; cx < cellsX; cx++) {
        if ((cx + cy) % 2 !== 0) {
          ctx.fillRect(px(cx * CHECKER_SIZE_DIP), px(cy * CHECKER_SIZE_DIP), px(CHECKER_SIZE_DIP), px(CHECKER_SIZE_DIP))
        }
      }
    }
  } else if (current.type === 'measurement') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, px(w), px(h))
    const r = current.measurementRectDip
    if (r) {
      ctx.fillStyle = '#000000'
      ctx.fillRect(px(r.x), px(r.y), px(r.width), px(r.height))
    }
  } else {
    const c = patternPixel(current.type, 0, 0, w, h, null)
    ctx.fillStyle = `rgb(${c.r}, ${c.g}, ${c.b})`
    ctx.fillRect(0, 0, px(w), px(h))
  }
  hintEl.style.color = current.type === 'black' ? '#8A8F98' : '#5b6068'
  hintEl.textContent = current.hint
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.max(1, Math.round(window.innerWidth * dpr))
  canvas.height = Math.max(1, Math.round(window.innerHeight * dpr))
  canvas.style.width = `${window.innerWidth}px`
  canvas.style.height = `${window.innerHeight}px`
  render()
}

window.pseudo.on(IPC.testpatternSet, (payload) => {
  current = payload as SetPayload
  hintEl.style.opacity = '1'
  render()
  setTimeout(() => {
    hintEl.style.opacity = '0.35'
  }, 1800)
})

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    window.pseudo.send(IPC.testpatternClose, {})
  }
})
window.addEventListener('resize', resize)
resize()
