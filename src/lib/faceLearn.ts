// What MyMedia learns from the user's answers about faces (pure, tested).
//
// SFace's fingerprints make two children of one family almost as alike as two photos of the same child.
// For each named person, a linear test is learnt that tells them from the people who look like them: on
// one side the faces the user put in that person, on the other the faces the user put in the named people
// who look like them, and the faces the user said are not them ("No", taken out). Fisher's discriminant,
// with a ridge (few examples): w = (Sw + λI)⁻¹ (μ₊ − μ₋). A face well on the others' side is not asked
// about ("Is this X?"). Naming on its own (very alike faces) does not use it: it did not help there.

export interface LearnFace {
  emb: Int8Array
  /** The (resolved) person of the face, or null. */
  personId: string | null
  /** Put in its person by the user. */
  manual: boolean
  /** The (resolved) people the user said this face is not. */
  rejected: readonly string[]
}

export interface Discriminant {
  w: Float64Array
  /** Projection of the middle between the two sides. */
  t: number
  /** Half the distance between the two sides' means: +1 is the person's mean, −1 the others'. */
  scale: number
  positives: number
  negatives: number
}

/** Two named people whose faces are this alike on average may be mixed up (brothers, sisters…). */
export const CONFUSABLE = 0.3
/** At least this many faces on each side to learn anything. */
export const MIN_POSITIVES = 3
export const MIN_NEGATIVES = 2
/**
 * The ridge: with few faces the test stays close to plain likeness. With REFUSE_SIDE, measured on a
 * library of 7,449 faces (December 2026, 5 folds): of the questions answered "No", 61 % would not have
 * been asked; of the faces the user confirmed, 94 % would still have been.
 */
export const RIDGE = 2
/** A person is refused for a face only this far on the others' side (0 = the middle). */
export const REFUSE_SIDE = 0.5

const DIM_SCALE = 1 / 127

function toFloat(emb: Int8Array): Float64Array {
  const v = new Float64Array(emb.length)
  for (let i = 0; i < emb.length; i++) v[i] = emb[i] * DIM_SCALE
  return v
}

function mean(vs: Float64Array[], dim: number): Float64Array {
  const m = new Float64Array(dim)
  for (const v of vs) for (let i = 0; i < dim; i++) m[i] += v[i]
  for (let i = 0; i < dim; i++) m[i] /= vs.length || 1
  return m
}

function cosine(a: Float64Array, b: Float64Array): number {
  let ab = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i]
    aa += a[i] * a[i]
    bb += b[i] * b[i]
  }
  return ab / (Math.sqrt(aa * bb) || 1)
}

/** Solves A x = b for a symmetric positive definite A (Cholesky). A is overwritten. */
export function solveSpd(a: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length
  for (let j = 0; j < n; j++) {
    let d = a[j][j]
    for (let k = 0; k < j; k++) d -= a[j][k] * a[j][k]
    const l = Math.sqrt(Math.max(d, 1e-12))
    a[j][j] = l
    for (let i = j + 1; i < n; i++) {
      let s = a[i][j]
      for (let k = 0; k < j; k++) s -= a[i][k] * a[j][k]
      a[i][j] = s / l
    }
  }
  const y = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let s = b[i]
    for (let k = 0; k < i; k++) s -= a[i][k] * y[k]
    y[i] = s / a[i][i]
  }
  const x = new Float64Array(n)
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i]
    for (let k = i + 1; k < n; k++) s -= a[k][i] * x[k]
    x[i] = s / a[i][i]
  }
  return x
}

function project(w: Float64Array, v: Float64Array): number {
  let s = 0
  for (let i = 0; i < w.length; i++) s += w[i] * v[i]
  return s
}

/** Fisher's discriminant between two sets of faces; null if the two sides cannot be told apart. */
export function discriminant(pos: Float64Array[], neg: Float64Array[], ridge = RIDGE): Discriminant | null {
  const dim = pos[0].length
  const mp = mean(pos, dim)
  const mn = mean(neg, dim)
  // Within-class scatter (each side around its own mean), normalized, plus the ridge.
  const sw = Array.from({ length: dim }, () => new Float64Array(dim))
  for (const [vs, m] of [
    [pos, mp],
    [neg, mn],
  ] as const) {
    for (const v of vs) {
      for (let i = 0; i < dim; i++) {
        const di = v[i] - m[i]
        if (di === 0) continue
        const row = sw[i]
        for (let j = 0; j <= i; j++) row[j] += di * (v[j] - m[j])
      }
    }
  }
  const n = pos.length + neg.length
  for (let i = 0; i < dim; i++) {
    for (let j = 0; j <= i; j++) {
      sw[i][j] /= n
      sw[j][i] = sw[i][j]
    }
    sw[i][i] += ridge / dim
  }
  const diff = new Float64Array(dim)
  for (let i = 0; i < dim; i++) diff[i] = mp[i] - mn[i]
  const w = solveSpd(sw, diff)
  const pp = pos.reduce((s, v) => s + project(w, v), 0) / pos.length
  const pn = neg.reduce((s, v) => s + project(w, v), 0) / neg.length
  if (!(pp > pn)) return null
  return { w, t: (pp + pn) / 2, scale: (pp - pn) / 2, positives: pos.length, negatives: neg.length }
}

/** Where a face falls: +1 like the person's own faces, −1 like the others', 0 in the middle. */
export function sideOf(d: Discriminant, emb: Int8Array): number {
  return (project(d.w, toFloat(emb)) - d.t) / d.scale
}

/**
 * The tests learnt for the named people, from the user's own answers. A person gets one when the user
 * placed at least MIN_POSITIVES of their faces and there are at least MIN_NEGATIVES faces to tell them
 * from (the user's faces of the named people who look like them, the faces the user said are not them).
 */
export function learnFromAnswers(faces: readonly LearnFace[], isNamed: (personId: string) => boolean, ridge = RIDGE, confusable = CONFUSABLE): Map<string, Discriminant> {
  const byPerson = new Map<string, Float64Array[]>()
  const refusedFor = new Map<string, Float64Array[]>()
  for (const f of faces) {
    const v = f.manual && f.personId && isNamed(f.personId) ? toFloat(f.emb) : null
    if (v) byPerson.set(f.personId!, [...(byPerson.get(f.personId!) ?? []), v])
    for (const r of f.rejected) if (isNamed(r)) refusedFor.set(r, [...(refusedFor.get(r) ?? []), toFloat(f.emb)])
  }
  const centres = new Map([...byPerson].map(([p, vs]) => [p, mean(vs, vs[0].length)]))
  const out = new Map<string, Discriminant>()
  for (const [p, pos] of byPerson) {
    if (pos.length < MIN_POSITIVES) continue
    const neg = [...(refusedFor.get(p) ?? [])]
    for (const [q, vs] of byPerson) if (q !== p && cosine(centres.get(p)!, centres.get(q)!) >= confusable) neg.push(...vs)
    if (neg.length < MIN_NEGATIVES) continue
    const d = discriminant(pos, neg, ridge)
    if (d) out.set(p, d)
  }
  return out
}

/** A person may be given to this face (named or asked about): no test learnt, or the face on their side. */
export function learntAllows(learnt: ReadonlyMap<string, Discriminant>, personId: string, emb: Int8Array, refuseSide = REFUSE_SIDE): boolean {
  const d = learnt.get(personId)
  return !d || sideOf(d, emb) >= -refuseSide
}
