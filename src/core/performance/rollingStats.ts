/** Fixed-capacity rolling window with nearest-rank percentiles. */
export class RollingStats {
  private readonly capacity: number
  private readonly values: number[] = []
  private next = 0

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity))
  }

  push(value: number): void {
    if (!Number.isFinite(value)) return
    if (this.values.length < this.capacity) {
      this.values.push(value)
    } else {
      this.values[this.next] = value
      this.next = (this.next + 1) % this.capacity
    }
  }

  get count(): number {
    return this.values.length
  }

  clear(): void {
    this.values.length = 0
    this.next = 0
  }

  mean(): number {
    if (this.values.length === 0) return 0
    let sum = 0
    for (const v of this.values) sum += v
    return sum / this.values.length
  }

  /** Nearest-rank percentile: p in 0..100. p50 of [1,2,3,4] is 2. */
  percentile(p: number): number {
    if (this.values.length === 0) return 0
    const sorted = this.values.slice().sort((a, b) => a - b)
    const clamped = Math.min(100, Math.max(0, p))
    const rank = Math.ceil((clamped / 100) * sorted.length)
    const index = Math.min(sorted.length - 1, Math.max(0, rank - 1))
    return sorted[index]
  }

  latest(): number {
    if (this.values.length === 0) return 0
    if (this.values.length < this.capacity) return this.values[this.values.length - 1]
    return this.values[(this.next - 1 + this.capacity) % this.capacity]
  }
}
