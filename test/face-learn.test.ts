import { describe, expect, it } from 'vitest'
import { quantize } from '../src/lib/classifier'
import { faceSimilarity, suggestFor } from '../src/lib/faces'
import { learnFromAnswers, learntAllows, sideOf, solveSpd, type LearnFace } from '../src/lib/faceLearn'

const DIM = 16
/** A seeded random number generator (the same faces at every run). */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296 - 0.5
  }
}
const rand = rng(7)

/**
 * Two children of one family: the same strong "family" direction, told apart only by a small one
 * (dimension 1), with noise of photo to photo (light, pose) much bigger on other dimensions.
 */
function child(sign: 1 | -1): Int8Array {
  const v = new Float32Array(DIM)
  v[0] = 1
  v[1] = 0.25 * sign
  for (let i = 2; i < DIM; i++) v[i] = rand() * 0.9
  return quantize(v)
}

const noa = Array.from({ length: 8 }, () => child(1))
const ari = Array.from({ length: 8 }, () => child(-1))
const named = (p: string) => p === 'noa' || p === 'ari'
const answers: LearnFace[] = [
  ...noa.map((emb) => ({ emb, personId: 'noa', manual: true, rejected: [] })),
  ...ari.map((emb) => ({ emb, personId: 'ari', manual: true, rejected: [] })),
]

describe('learning from the answers', () => {
  it('solves linear systems', () => {
    const x = solveSpd([Float64Array.from([4, 2]), Float64Array.from([2, 3])], Float64Array.from([2, 1]))
    expect(x[0]).toBeCloseTo(0.5)
    expect(x[1]).toBeCloseTo(0)
  })

  it('tells apart two children that look alike to SFace', () => {
    const tests = learnFromAnswers(answers, named)
    expect(tests.has('noa') && tests.has('ari')).toBe(true)
    // New photos: alike to both children for SFace…
    const newNoa = Array.from({ length: 20 }, () => child(1))
    const sims = newNoa.map((f) => [Math.max(...noa.map((n) => faceSimilarity(f, n))), Math.max(...ari.map((a) => faceSimilarity(f, a)))])
    expect(sims.filter(([toNoa, toAri]) => toAri > toNoa).length).toBeGreaterThan(0)
    // …but the test learnt puts nearly all of them on Noa's side, never on Ari's.
    const onNoa = newNoa.filter((f) => sideOf(tests.get('noa')!, f) > 0).length
    expect(onNoa).toBeGreaterThanOrEqual(17)
    expect(newNoa.filter((f) => learntAllows(tests, 'noa', f)).length).toBeGreaterThanOrEqual(18)
    expect(newNoa.filter((f) => learntAllows(tests, 'ari', f)).length).toBeLessThanOrEqual(8)
  })

  it('learns from "No" answers too', () => {
    // Only Noa named and placed; the user said "No" to three of Ari's faces for Noa.
    const tests = learnFromAnswers(
      [...noa.slice(0, 4).map((emb) => ({ emb, personId: 'noa', manual: true, rejected: [] })), ...ari.slice(0, 3).map((emb) => ({ emb, personId: null, manual: false, rejected: ['noa'] }))],
      (p) => p === 'noa',
    )
    expect(tests.has('noa')).toBe(true)
  })

  it('learns nothing with too few answers: plain likeness as before', () => {
    const tests = learnFromAnswers(answers.slice(0, 2), named)
    expect(tests.size).toBe(0)
    expect(learntAllows(tests, 'noa', ari[0])).toBe(true)
  })

  it('a question refused by what was learnt is not asked, and nobody close is asked about instead', () => {
    const both = (p: string) => p === 'noa' || p === 'ari'
    const scores = new Map([
      ['ari', 0.58],
      ['noa', 0.56],
    ])
    expect(suggestFor(scores, both)).toBeUndefined() // too close: no question already
    const apart = new Map([
      ['ari', 0.62],
      ['noa', 0.5],
    ])
    expect(suggestFor(apart, both)).toBe('ari')
    // Learnt: this face is not on Ari's side. Not asked about Ari, and not about Noa either (too low).
    expect(suggestFor(apart, both, new Set(), (p) => p !== 'ari')).toBeUndefined()
    expect(suggestFor(new Map([['ari', 0.62], ['noa', 0.57]]), both, new Set(), (p) => p !== 'ari')).toBeUndefined()
  })
})
