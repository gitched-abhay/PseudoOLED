/** Gamma-encoded Rec.709 luma from RGBA pixels. Output is 0..255. */
export function computeLuminance(rgba: Uint8ClampedArray, out: Uint8Array, width: number, height: number): void {
  const n = width * height
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = Math.round(0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2])
  }
}

export function meanLuminance(luma: Uint8Array): number {
  if (luma.length === 0) return 0
  let sum = 0
  for (let i = 0; i < luma.length; i++) sum += luma[i]
  return sum / luma.length
}
