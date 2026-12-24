export interface ThresholdOptions {
  /** Pixels at or below this luma are dark. */
  low: number
  /** Extra band: pixels up to low + high stay dark if a 4-neighbour was dark in the previous mask. */
  high: number
}

/**
 * Global threshold with hysteresis. Writes 1 for dark pixels and 0 for others.
 * prevMask is the raw mask from the previous frame (before morphology); null on the first frame.
 */
export function thresholdDark(
  luma: Uint8Array,
  outMask: Uint8Array,
  width: number,
  height: number,
  opts: ThresholdOptions,
  prevMask?: Uint8Array | null
): void {
  const low = opts.low
  const bandHigh = low + Math.max(0, opts.high)
  const n = width * height
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const i = row + x
      const v = luma[i]
      let dark = 0
      if (v <= low) {
        dark = 1
      } else if (v <= bandHigh && prevMask) {
        const up = y > 0 && prevMask[i - width] === 1
        const down = y < height - 1 && prevMask[i + width] === 1
        const left = x > 0 && prevMask[i - 1] === 1
        const right = x < width - 1 && prevMask[i + 1] === 1
        if (up || down || left || right) dark = 1
      }
      outMask[i] = dark
    }
  }
  if (outMask.length > n) {
    // Callers pass exact-size buffers. Nothing to do for shorter views.
  }
}
