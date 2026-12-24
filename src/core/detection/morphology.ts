/**
 * Binary morphology with a square structuring element (radius r, kernel 2r+1).
 * Out-of-bounds pixels are neutral: erode ignores them (all in-bounds neighbours must be 1),
 * dilate ignores them (any in-bounds neighbour may be 1). No wrap-around.
 *
 * Masks are packed into 32-bit rows during the operation, so a 640x360 mask takes 20 words
 * per row and each 3x3 pass is a handful of shifts. Radius r is r iterations of a 3x3 pass.
 */

function wordsPerRow(w: number): number {
  return (w + 31) >> 5
}

function lastMask(w: number): number {
  const rem = w & 31
  return rem === 0 ? 0xffffffff : ((1 << rem) - 1) >>> 0
}

function toBits(src: Uint8Array, w: number, h: number, invalidOnes: boolean): Uint32Array {
  const W = wordsPerRow(w)
  const bits = new Uint32Array(W * h)
  const lm = lastMask(w)
  for (let y = 0; y < h; y++) {
    const row = y * w
    const wb = y * W
    for (let k = 0; k < W; k++) {
      const x0 = k * 32
      const n = Math.min(32, w - x0)
      let word = 0
      for (let b = 0; b < n; b++) {
        if (src[row + x0 + b] === 1) word |= 1 << b
      }
      if (invalidOnes) word |= ~lm
      bits[wb + k] = word >>> 0
    }
  }
  return bits
}

function fromBits(bits: Uint32Array, w: number, h: number, out: Uint8Array): void {
  const W = wordsPerRow(w)
  for (let y = 0; y < h; y++) {
    const row = y * w
    const wb = y * W
    for (let k = 0; k < W; k++) {
      const x0 = k * 32
      const n = Math.min(32, w - x0)
      const word = bits[wb + k]
      for (let b = 0; b < n; b++) {
        out[row + x0 + b] = (word >>> b) & 1
      }
    }
  }
}

function dilateStep(bits: Uint32Array, w: number, h: number, scratch: Uint32Array): void {
  const W = wordsPerRow(w)
  // Horizontal pass: bits -> scratch
  for (let y = 0; y < h; y++) {
    const rb = y * W
    for (let k = 0; k < W; k++) {
      const cur = bits[rb + k]
      const left = k > 0 ? bits[rb + k - 1] >>> 31 : 0
      const right = k < W - 1 ? bits[rb + k + 1] << 31 : 0
      scratch[rb + k] = (cur | (cur << 1) | left | (cur >>> 1) | right) >>> 0
    }
    scratch[rb + W - 1] &= lastMask(w)
  }
  // Vertical pass: scratch -> bits
  for (let y = 0; y < h; y++) {
    const rb = y * W
    const up = y > 0 ? rb - W : -1
    const down = y < h - 1 ? rb + W : -1
    for (let k = 0; k < W; k++) {
      let word = scratch[rb + k]
      if (up >= 0) word |= scratch[up + k]
      if (down >= 0) word |= scratch[down + k]
      bits[rb + k] = word >>> 0
    }
  }
}

function erodeStep(bits: Uint32Array, w: number, h: number, scratch: Uint32Array): void {
  const W = wordsPerRow(w)
  const lm = lastMask(w)
  const invalid = (~lm) >>> 0
  // Ensure columns beyond w count as foreground (neutral for AND).
  for (let y = 0; y < h; y++) bits[y * W + W - 1] |= invalid
  // Horizontal pass: bits -> scratch
  for (let y = 0; y < h; y++) {
    const rb = y * W
    for (let k = 0; k < W; k++) {
      const cur = bits[rb + k]
      const left = ((cur << 1) | (k > 0 ? bits[rb + k - 1] >>> 31 : 1)) >>> 0
      const right = ((cur >>> 1) | (k < W - 1 ? bits[rb + k + 1] << 31 : 0x80000000)) >>> 0
      scratch[rb + k] = (cur & left & right) >>> 0
    }
  }
  // Vertical pass: scratch -> bits
  for (let y = 0; y < h; y++) {
    const rb = y * W
    const up = y > 0 ? rb - W : -1
    const down = y < h - 1 ? rb + W : -1
    for (let k = 0; k < W; k++) {
      let word = scratch[rb + k]
      if (up >= 0) word &= scratch[up + k]
      if (down >= 0) word &= scratch[down + k]
      bits[rb + k] = word >>> 0
    }
  }
}

function normalizeRadius(radius: number): number {
  if (!Number.isFinite(radius) || radius < 1) return 0
  return Math.floor(radius)
}

function run(src: Uint8Array, w: number, h: number, r: number, mode: 'erode' | 'dilate'): Uint8Array {
  const out = new Uint8Array(w * h)
  if (r === 0) {
    out.set(src)
    return out
  }
  const W = wordsPerRow(w)
  const scratch = new Uint32Array(W * h)
  const lm = lastMask(w)
  const invalid = (~lm) >>> 0
  if (mode === 'dilate') {
    // dilate then erode for closing: dilation first keeps invalid bits clear.
    let bits = toBits(src, w, h, false)
    for (let i = 0; i < r; i++) dilateStep(bits, w, h, scratch)
    fromBits(bits, w, h, out)
    return out
  }
  let bits = toBits(src, w, h, true)
  for (let i = 0; i < r; i++) erodeStep(bits, w, h, scratch)
  for (let y = 0; y < h; y++) bits[y * W + W - 1] &= lm
  fromBits(bits, w, h, out)
  return out
}

/** Erosion: shrinks foreground, removes specks. Returns a new buffer. */
export function erodeMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  return run(src, w, h, normalizeRadius(radius), 'erode')
}

/** Dilation: grows foreground, joins gaps. Returns a new buffer. */
export function dilateMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  return run(src, w, h, normalizeRadius(radius), 'dilate')
}

/** Opening (erode then dilate): removes small foreground specks and thin protrusions. */
export function openMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const r = normalizeRadius(radius)
  if (r === 0) return src.slice()
  return run(erodeMask(src, w, h, r), w, h, r, 'dilate')
}

/** Closing (dilate then erode): fills small holes and joins nearby foreground pieces. */
export function closeMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const r = normalizeRadius(radius)
  if (r === 0) return src.slice()
  return run(dilateMask(src, w, h, r), w, h, r, 'erode')
}
