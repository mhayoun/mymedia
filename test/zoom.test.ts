import { describe, expect, it } from 'vitest'
import { keepInside, MAX_ZOOM, NO_ZOOM, zoomAt } from '../src/lib/zoom'

const stage = { w: 400, h: 800 }
const photo = { w: 400, h: 300 }

describe('zoom of the viewer', () => {
  it('keeps the point under the finger in place', () => {
    const p = { x: 100, y: 50 }
    const a = zoomAt(NO_ZOOM, 2, p)
    expect(a).toEqual({ scale: 2, x: -100, y: -50 })
    const b = zoomAt(a, 4, p)
    // The same point of the photo is still under the finger.
    expect((p.x - b.x) / b.scale).toBeCloseTo((p.x - a.x) / a.scale)
  })
  it('stays between the whole photo and the maximum', () => {
    expect(zoomAt({ scale: 2, x: 30, y: 0 }, 0.5, { x: 0, y: 0 })).toEqual(NO_ZOOM)
    expect(zoomAt(NO_ZOOM, 100, { x: 0, y: 0 }).scale).toBe(MAX_ZOOM)
  })
  it('does not let the photo leave the screen', () => {
    // 800 x 600 in 400 x 800: 200 px to each side, and centred in height.
    expect(keepInside({ scale: 2, x: 999, y: 50 }, photo, stage)).toEqual({ scale: 2, x: 200, y: 0 })
  })
})
