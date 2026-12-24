/** Sliding-window event rate counter. All times are milliseconds. */
export class FpsCounter {
  private readonly windowMs: number
  private readonly stamps: number[] = []

  constructor(windowMs = 1000) {
    this.windowMs = Math.max(1, windowMs)
  }

  /** Record one event at tsMs and return the current rate. */
  tick(tsMs: number): number {
    this.stamps.push(tsMs)
    this.prune(tsMs)
    return this.fps()
  }

  /** Current rate based on the last recorded timestamp. */
  fps(): number {
    return (this.stamps.length * 1000) / this.windowMs
  }

  /** Remove events that fell out of the window at tsMs, then return the rate. */
  sample(tsMs: number): number {
    this.prune(tsMs)
    return this.fps()
  }

  reset(): void {
    this.stamps.length = 0
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs
    let drop = 0
    while (drop < this.stamps.length && this.stamps[drop] <= cutoff) drop++
    if (drop > 0) this.stamps.splice(0, drop)
  }
}
