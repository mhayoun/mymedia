import { describe, expect, it } from 'vitest'
import { quantize } from '../src/lib/classifier'
import { placeFace, type KnownFace } from '../src/lib/faces'

const v = (...xs: number[]) => quantize(Float32Array.from(xs))
const unit = (cos: number) => v(cos, Math.sqrt(1 - cos * cos), 0)

describe('placing a new face', () => {
  const named = (p: string) => p === 'N'

  it('one alike face of a named person is not enough: the mean of its closest faces counts', () => {
    const known: KnownFace[] = [
      { id: 'n1', personId: 'N', emb: unit(0.6) },
      { id: 'n2', personId: 'N', emb: v(0, 0, 1) },
      { id: 'n3', personId: 'N', emb: v(0, 0, 1) },
    ]
    const r = placeFace(v(1, 0, 0), 0.2, known, named)
    expect(r.personId).toBeNull()
    expect(r.suggested).toBeUndefined()
  })

  it('a named person needs 0.6: between 0.55 and 0.6 it is only suggested, below nothing', () => {
    const known: KnownFace[] = [{ id: 'n1', personId: 'N', emb: unit(0.57) }]
    expect(placeFace(v(1, 0, 0), 0.2, known, named)).toEqual({ personId: null, suggested: 'N' })
    expect(placeFace(v(1, 0, 0), 0.2, [{ id: 'n1', personId: 'N', emb: unit(0.35) }], named)).toEqual({ personId: null, suggested: undefined })
    expect(placeFace(v(1, 0, 0), 0.2, [{ id: 'n1', personId: 'N', emb: unit(0.65) }], named)).toEqual({ personId: 'N' })
  })

  it('a small face is never named on its own, only suggested; it may join an unnamed group', () => {
    const known: KnownFace[] = [
      { id: 'n1', personId: 'N', emb: unit(0.8) },
      { id: 'u1', personId: 'U', emb: unit(0.55) },
    ]
    expect(placeFace(v(1, 0, 0), 0.03, known, named)).toEqual({ personId: 'U', suggested: 'N' })
  })

  it('faces placed by the user count a bit more', () => {
    const auto: KnownFace[] = [{ id: 'n1', personId: 'N', emb: unit(0.58) }]
    expect(placeFace(v(1, 0, 0), 0.2, auto, named).personId).toBeNull()
    expect(placeFace(v(1, 0, 0), 0.2, [{ ...auto[0], manual: true }], named).personId).toBe('N')
  })

  it('is not asked about from 0.4 anymore: 0.55 at least', () => {
    expect(placeFace(v(1, 0, 0), 0.2, [{ id: 'n1', personId: 'N', emb: unit(0.52) }], named).suggested).toBeUndefined()
  })

  it('two named people almost as alike (two children of a family): no question', () => {
    const both = (p: string) => p === 'N' || p === 'M'
    const close: KnownFace[] = [
      { id: 'n1', personId: 'N', emb: unit(0.58) },
      { id: 'm1', personId: 'M', emb: v(0.53, 0, Math.sqrt(1 - 0.53 * 0.53)) },
    ]
    expect(placeFace(v(1, 0, 0), 0.2, close, both).suggested).toBeUndefined()
    const ahead: KnownFace[] = [close[0], { id: 'm1', personId: 'M', emb: v(0.45, 0, Math.sqrt(1 - 0.45 * 0.45)) }]
    expect(placeFace(v(1, 0, 0), 0.2, ahead, both).suggested).toBe('N')
  })

  it('a "No" for a face also holds for faces much like it, also for naming', () => {
    const known: KnownFace[] = [{ id: 'n1', personId: 'N', emb: unit(0.7) }]
    expect(placeFace(v(1, 0, 0), 0.2, known, named).personId).toBe('N')
    // The user said a face almost the same (0.9) is not N.
    const refused = [{ emb: unit(0.9), rejected: ['N'] }]
    expect(placeFace(v(1, 0, 0), 0.2, known, named, refused)).toEqual({ personId: null, suggested: undefined })
    // A refused face that looks little like this one changes nothing.
    expect(placeFace(v(1, 0, 0), 0.2, known, named, [{ emb: v(0, 0, 1), rejected: ['N'] }]).personId).toBe('N')
  })
})
