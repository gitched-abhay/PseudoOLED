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
  minLumaDrop?: number
  /** Frames after overlays first appear during which a drop to near black counts as suspect. */
  activationWindowFrames?: number
}

/**
 * Guards against the detector reading its own overlays.
 *
 * Reading our own overlays shows up as a large drop in mean luma to near black right after
 * overlays appear, while overlays cover most of the display. A dark-themed page with high
 * coverage keeps its normal luma and is not suspect. A screen that was already near black
 * before overlays appeared is not suspect either: overlays add nothing there.
 *
 * The check only applies for a short window after overlays first appear, so normal content
 * that fades to black later is never flagged.
 *
 * Also suspect: two identical frames while the overlay count dropped to zero (the overlay
 * would be the only reason the content did not change).
 */
export class FeedbackGuard {
  private prev: { hash: number; overlayCount: number } | null = null
  /** Mean luma of the last frame captured with no overlays on screen (or after the window). */
  private baselineLuma: number | null = null
  private framesSinceOverlayStart = 0
  private wasOverlayOn = false
  consecutive = 0

  reset(): void {
    this.prev = null
    this.baselineLuma = null
    this.framesSinceOverlayStart = 0
    this.wasOverlayOn = false
    this.consecutive = 0
  }

  check(input: FeedbackInput, opts: FeedbackOptions = {}): 'ok' | 'suspect' {
    const maxRatio = opts.maxOverlayRatio ?? 0.85
    const nearBlack = opts.nearBlackLuma ?? 16
    const minDrop = opts.minLumaDrop ?? 16
    const windowFrames = opts.activationWindowFrames ?? 8

    const overlayOn = input.overlayCount > 0
    if (overlayOn && !this.wasOverlayOn) this.framesSinceOverlayStart = 0
    else this.framesSinceOverlayStart++
    this.wasOverlayOn = overlayOn

    const droppedToBlack =
      this.baselineLuma !== null &&
      this.framesSinceOverlayStart <= windowFrames &&
      input.overlayAreaRatio > maxRatio &&
      input.meanLuma <= nearBlack &&
      this.baselineLuma - input.meanLuma >= minDrop

    let suspect = droppedToBlack
    if (
      this.prev &&
      this.prev.overlayCount > 0 &&
      input.overlayCount === 0 &&
      this.prev.hash === input.frameHash
    ) {
      suspect = true
    }

    if (!droppedToBlack && (input.overlayCount === 0 || this.framesSinceOverlayStart > windowFrames)) {
      this.baselineLuma = input.meanLuma
    }

    this.prev = { hash: input.frameHash, overlayCount: input.overlayCount }
    this.consecutive = suspect ? this.consecutive + 1 : 0
    return suspect ? 'suspect' : 'ok'
  }
}
