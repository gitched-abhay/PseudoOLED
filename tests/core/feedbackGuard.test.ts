import { describe, expect, it } from 'vitest'
import { FeedbackGuard } from '@core/detection/feedbackGuard'

describe('FeedbackGuard', () => {
  it('flags overlays covering most of a bright frame', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0.9, meanLuma: 120, frameHash: 1, overlayCount: 1 })).toBe('suspect')
  })

  it('accepts normal coverage and a normal static black screen', () => {
    const g = new FeedbackGuard()
    expect(g.check({ overlayAreaRatio: 0.4, meanLuma: 120, frameHash: 1, overlayCount: 1 })).toBe('ok')
    const g2 = new FeedbackGuard()
    expect(g2.check({ overlayAreaRatio: 0.95, meanLuma: 3, frameHash: 7, overlayCount: 1 })).toBe('ok')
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
    g.check({ overlayAreaRatio: 0.5, meanLuma: 40, frameHash: 5, overlayCount: 2 })
    g.reset()
    expect(g.check({ overlayAreaRatio: 0, meanLuma: 40, frameHash: 5, overlayCount: 0 })).toBe('ok')
  })
})
