import type { PatternType, Rect } from '@shared/types'

export interface Rgb {
  r: number
  g: number
  b: number
}

export const GRADIENT_STEPS = 11
export const CHECKER_SIZE_DIP = 64

/** Pure pattern colour at a display-local DIP pixel. Used by the renderer and tests. */
export function patternPixel(
  type: PatternType,
  x: number,
  y: number,
  width: number,
  _height: number,
  measurementRect: Rect | null
): Rgb {
  switch (type) {
    case 'black':
      return { r: 0, g: 0, b: 0 }
    case 'white':
      return { r: 255, g: 255, b: 255 }
    case 'gradient': {
      const step = Math.min(GRADIENT_STEPS - 1, Math.max(0, Math.floor((x / Math.max(1, width)) * GRADIENT_STEPS)))
      const v = Math.round((step * 255) / (GRADIENT_STEPS - 1))
      return { r: v, g: v, b: v }
    }
    case 'checker': {
      const cell = (Math.floor(x / CHECKER_SIZE_DIP) + Math.floor(y / CHECKER_SIZE_DIP)) % 2
      const v = cell === 0 ? 255 : 0
      return { r: v, g: v, b: v }
    }
    case 'measurement': {
      if (
        measurementRect &&
        x >= measurementRect.x &&
        y >= measurementRect.y &&
        x < measurementRect.x + measurementRect.width &&
        y < measurementRect.y + measurementRect.height
      ) {
        return { r: 0, g: 0, b: 0 }
      }
      return { r: 255, g: 255, b: 255 }
    }
    default:
      return { r: 0, g: 0, b: 0 }
  }
}
