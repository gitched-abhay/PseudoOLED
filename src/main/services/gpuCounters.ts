import { execFile } from 'node:child_process'

/**
 * Best-effort GPU utilisation. Uses nvidia-smi when present (NVIDIA GPUs).
 * Returns null when the value cannot be read. Never fabricates a number.
 */
export class GpuSampler {
  private lastValue: number | null = null
  private inFlight = false
  private readonly command: string
  private readonly args: string[]

  constructor(command = 'nvidia-smi', args = ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits']) {
    this.command = command
    this.args = args
  }

  get value(): number | null {
    return this.lastValue
  }

  /** Start one asynchronous sample. The previous value stays visible until the new one arrives. */
  sample(): void {
    if (this.inFlight) return
    this.inFlight = true
    execFile(this.command, this.args, { timeout: 1500, windowsHide: true }, (error, stdout) => {
      this.inFlight = false
      if (error) {
        this.lastValue = null
        return
      }
      const first = String(stdout).trim().split(/\r?\n/)[0]?.trim()
      const parsed = Number.parseFloat(first ?? '')
      this.lastValue = Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? Math.round(parsed) : null
    })
  }
}
