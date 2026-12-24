import { describe, expect, it } from 'vitest'
import { parseRegionFrame } from '@shared/protocol'
import { IPC } from '@shared/ipcChannels'

const validFrame = {
  seq: 3,
  displayId: '1',
  tsMs: 1000,
  processingMs: 4.2,
  regions: [
    { id: 1, rectDip: { x: 0, y: 0, width: 100, height: 50 }, confidence: 0.9, meanLuma: 4, state: 'stable', hits: 3, misses: 0 }
  ],
  stats: { meanLuma: 30, overlayAreaRatio: 0.2, frameHash: 12345 }
}

describe('parseRegionFrame', () => {
  it('accepts a valid frame', () => {
    const parsed = parseRegionFrame(validFrame)
    expect(parsed).not.toBeNull()
    expect(parsed?.regions).toHaveLength(1)
    expect(parsed?.regions[0].rectDip.width).toBe(100)
  })

  it('rejects NaN values', () => {
    const bad = { ...validFrame, tsMs: Number.NaN }
    expect(parseRegionFrame(bad)).toBeNull()
  })

  it('rejects negative sizes', () => {
    const bad = {
      ...validFrame,
      regions: [{ ...validFrame.regions[0], rectDip: { x: 0, y: 0, width: -1, height: 10 } }]
    }
    expect(parseRegionFrame(bad)).toBeNull()
  })

  it('rejects too many regions', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ ...validFrame.regions[0], id: i + 1 }))
    expect(parseRegionFrame({ ...validFrame, regions: many }, 5)).toBeNull()
  })

  it('rejects an unknown state and a missing stats block', () => {
    expect(parseRegionFrame({ ...validFrame, regions: [{ ...validFrame.regions[0], state: 'weird' }] })).toBeNull()
    expect(parseRegionFrame({ ...validFrame, stats: null })).toBeNull()
  })
})

describe('IPC channels', () => {
  it('are unique and namespaced', () => {
    const values = Object.values(IPC)
    expect(new Set(values).size).toBe(values.length)
    for (const channel of values) expect(channel).toMatch(/^[a-z]+:[a-zA-Z]+$/)
  })
})
