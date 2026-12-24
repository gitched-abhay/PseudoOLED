import { describe, expect, it } from 'vitest'
import { FeedbackGuard } from '@core/detection/feedbackGuard'

describe('FeedbackGuard', () => {
  it('flags a large drop to near black right after overlays appear', () => {
    const g = new FeedbackGuard()
    // Bright frame, no overlays yet: this is the baseline.
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 110, frameHash: 1, overlayCount: 0 })).toBe('ok')
    // Overlays are on and the captured frame went nearly black across most of the display.
    expect(g.check({ overlayAreaRatio: 0.92, meanLuma: 4, frameHash: 2, overlayCount: 1 })).toBe('suspect')
    expect(g.consecutive).toBe(1)
  })

  it('keeps counting while the overlay was just cleared and the frame stays near black', () => {
    const g = new FeedbackGuard()
    g.check({ overlayAreaRatio: 0, meanLuma: 110, frameHash: 1, overlayCount: 0 })
    expect(g.check({ overlayAreaRatio: 0.92, meanLuma: 4, frameHash: 2, overlayCount: 1 })).toBe('suspect')
    expect(g.check({ overlayAreaRatio: 0.92, meanLuma: 4, frameHash: 3, overlayCount: 0 })).toBe('suspect')
    expect(g.check({ overlayAreaRatio: 0.92, meanLuma: 4, frameHash: 4, overlayCount: 0 })).toBe('suspect')
    expect(g.consecutive).toBe(3)
  })

  it('accepts a dark-themed page with high coverage while luma stays normal', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 30, frameHash: 1, overlayCount: 0 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0.92, meanLuma: 28, frameHash: 2, overlayCount: 1 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0.92, meanLuma: 26, frameHash: 3, overlayCount: 2 })).toBe('ok')
    expect(g.consecutive).toBe(0)
  })

  it('accepts a screen that was already near black before overlays appeared', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0.95, meanLuma: 3, frameHash: 1, overlayCount: 0 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0.95, meanLuma: 2, frameHash: 1, overlayCount: 1 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0.95, meanLuma: 2, frameHash: 1, overlayCount: 1 })).toBe('ok')
    expect(g.consecutive).toBe(0)
  })

  it('accepts low coverage even when the frame drops dark', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 80, frameHash: 1, overlayCount: 0 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0.4, meanLuma: 5, frameHash: 2, overlayCount: 1 })).toBe('ok')
  })

  it('does not flag content that fades to black long after overlays appeared', () => {
    const g = new FeedbackGuard()
    g.check({ overlayAreaRatio: 0, meanLuma: 110, frameHash: 1, overlayCount: 0 })
    for (let i = 0; i < 10; i++) {
      expect(g.check({ overlayAreaRatio: 0.3, meanLuma: 90, frameHash: 10 + i, overlayCount: 1 })).toBe('ok')
    }
    expect(g.check({ overlayAreaRatio: 0.95, meanLuma: 2, frameHash: 99, overlayCount: 1 })).toBe('ok')
  })

  it('resets consecutive count on a normal frame', () => {
    const g = new FeedbackGuard()
    g.check({ overlayAreaRatio: 0, meanLuma: 110, frameHash: 1, overlayCount: 0 })
    expect(g.check({ overlayAreaRatio: 0.9, meanLuma: 4, frameHash: 2, overlayCount: 1 })).toBe('suspect')
    expect(g.check({ overlayAreaRatio: 0.9, meanLuma: 30, frameHash: 3, overlayCount: 1 })).toBe('ok')
    expect(g.consecutive).toBe(0)
  })

  it('flags identical frames when the overlay count dropped to zero', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0.5, meanLuma: 40, frameHash: 99, overlayCount: 2 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 40, frameHash: 99, overlayCount: 0 })).toBe('suspect')
  })

  it('does not flag identical frames when there were no overlays before', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 40, frameHash: 99, overlayCount: 0 })).toBe('ok')
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 40, frameHash: 99, overlayCount: 0 })).toBe('ok')
  })

  it('reset clears history', () => {
    const g = new FeedbackGuard()
    g.check({ overlayAreaRatio: 0, meanLuma: 110, frameHash: 5, overlayCount: 0 })
    g.reset()
    expect(g.check({ overlayAreaRatio: 0.95, meanLuma: 4, frameHash: 6, overlayCount: 1 })).toBe('ok')
    g.reset()
    g.check({ overlayAreaRatio: 0.5, meanLuma: 40, frameHash: 5, overlayCount: 2 })
    g.reset()
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 40, frameHash: 5, overlayCount: 0 })).toBe('ok')
  })
})
