import type { Rect } from '@shared/types'

export const HEARTBEAT_TIMEOUT_MS = 1500

export function interpolateRects(prev: Rect[], next: Rect[], t: number): Rect[] {
  const k = Math.min(1, Math.max(0, t))
  const shared = Math.min(prev.length, next.length)
  const out: Rect[] = []
  for (let i = 0; i < shared; i++) {
    const a = prev[i]
    const b = next[i]
    out.push({
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      width: a.width + (b.width - a.width) * k,
      height: a.height + (b.height - a.height) * k
    })
  }
  for (let i = shared; i < next.length; i++) out.push({ ...next[i] })
  return out
}

/** True once the overlay has gone too long without a new frame. */
export function heartbeatExpired(lastFrameAtMs: number, nowMs: number, timeoutMs = HEARTBEAT_TIMEOUT_MS): boolean {
  if (lastFrameAtMs <= 0) return false
  return nowMs - lastFrameAtMs >= timeoutMs
}

export function rectIou(a: Rect, b: Rect): number {
  const ox = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const oy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  const inter = ox * oy
  if (inter <= 0) return 0
  const union = a.width * a.height + b.width * b.height - inter
  return union > 0 ? inter / union : 0
}
