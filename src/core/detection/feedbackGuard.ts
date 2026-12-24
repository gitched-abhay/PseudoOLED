export interface FeedbackInput {
  /** Overlay area divided by display area, 0..1. */
  overlayAreaRatio: number
  /** Mean luma of the captured frame, 0..255. */
  meanLuma: number
  /** Hash of the captured frame content. */
  frameHash: number
  /** Number of visible overlay regions applied last frame. */
  overlayCount: number
}

export interface FeedbackOptions {
  maxOverlayRatio?: number
  nearBlackLuma?: number
}

/**
 * Guards against the detector reading its own overlays.
 * Suspect when overlays cover more than 85% of a display that is not near black, or when
 * two frames are identical while the overlay count dropped to zero (the overlay would be
 * the only reason the content did not change).
 */
export class FeedbackGuard {
  private prev: { hash: number; overlayCount: number } | null = null
  consecutive = 0

  reset(): void {
    this.prev = null
    this.consecutive = 0
  }

  check(input: FeedbackInput, opts: FeedbackOptions = {}): 'ok' | 'suspect' {
    const maxRatio = opts.maxOverlayRatio ?? 0.85
    const nearBlack = opts.nearBlackLuma ?? 16
    let suspect = false
    if (input.overlayAreaRatio > maxRatio && input.meanLuma > nearBlack) suspect = true
    if (
      this.prev &&
      this.prev.overlayCount > 0 &&
      input.overlayCount === 0 &&
      this.prev.hash === input.frameHash
    ) {
      suspect = true
    }
    this.prev = { hash: input.frameHash, overlayCount: input.overlayCount }
    this.consecutive = suspect ? this.consecutive + 1 : 0
    return suspect ? 'suspect' : 'ok'
  }
}
