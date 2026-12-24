export type RGB = [number, number, number]

export function makeFrame(width: number, height: number, bg: RGB = [255, 255, 255]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = bg[0]
    data[i * 4 + 1] = bg[1]
    data[i * 4 + 2] = bg[2]
    data[i * 4 + 3] = 255
  }
  return data
}

export function fillRect(
  frame: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  rw: number,
  rh: number,
  color: RGB
): void {
  const x0 = Math.max(0, Math.floor(x))
  const y0 = Math.max(0, Math.floor(y))
  const x1 = Math.min(width, Math.floor(x + rw))
  const y1 = Math.min(height, Math.floor(y + rh))
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const i = (py * width + px) * 4
      frame[i] = color[0]
      frame[i + 1] = color[1]
      frame[i + 2] = color[2]
      frame[i + 3] = 255
    }
  }
}
