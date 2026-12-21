import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, openDb } from '../db/db'
import { predict, quantize } from '../lib/classifier'

const state = { rootId: 'root', settings: { classifyAuto: true, thresholdHigh: 0.85, thresholdMedium: 0.6 } }
vi.mock('../store', () => ({ app: () => state, withStep: (_k: string, fn: () => Promise<void>) => fn() }))
vi.mock('../sync/metaStore', () => ({ markMetaDirty: vi.fn() }))
vi.mock('../sync/moveQueue', () => ({ queueMove: vi.fn() }))
vi.mock('../models/references', () => ({
  ensureAlbum: async (id: string) => id,
  fileHashes: () => [],
  referenceExamples: async () => undefined,
}))
// The real nearest-example rule, without the worker.
vi.mock('../ml/ml', () => ({
  calibrate: async () => ({ tau: 0.02, novelty: null }),
  predictMany: async (set: { ids: string[]; labels: string[]; dim: number; data: Int8Array }, queries: { vec: Int8Array; allowed: string[] | null }[], tau: number) => {
    const labeled = set.ids.map((id, i) => ({ id, label: set.labels[i], vec: set.data.slice(i * set.dim, (i + 1) * set.dim) }))
    return queries.map((q) => predict(q.vec, labeled, q.allowed && new Set(q.allowed), tau))
  },
}))
const { classifyPending } = await import('./engine')

/** A picture mostly of one kind (0, 1, 2…), a little different each time. */
const vec = (kind: number, other: number) => {
  const v = new Float32Array(768)
  v[kind] = 1
  v[100 + other] = 0.5
  return quantize(v)
}
let n = 0
async function photo(id: string, folderId: string, v: Int8Array) {
  await db().media.put({ id, name: `IMG_${++n}.jpg`, type: 'photo', folderId, modifiedTime: 'v' } as never)
  await db().meta.put({ id, updatedAt: 1 } as never)
  await db().embeddings.put({ id, version: 'v', vec: v } as never)
}
const placeOf = async (id: string) => (await db().media.get(id))!.folderId

beforeEach(async () => {
  openDb(`classify${n++}@x`)
  await db().folders.bulkPut([
    { id: 'utils', name: 'UTILS', parentId: 'root' },
    { id: 'book', name: 'Book', parentId: 'utils' },
    { id: 'birds', name: 'Birds', parentId: 'root' },
  ])
  for (let i = 0; i < 6; i++) await photo(`book${i}`, 'book', vec(0, i))
  for (let i = 0; i < 6; i++) await photo(`bird${i}`, 'birds', vec(1, i))
})

describe('automatic sorting', () => {
  it('only proposes the single album of a category, with its confidence among all the albums', async () => {
    await photo('q', 'utils', vec(1, 20)) // a bird left in UTILS, whose only album is Book
    await classifyPending()
    expect(await placeOf('q')).toBe('utils')
    const meta = await db().meta.get('q')
    expect(meta?.suggestions?.[0].folderId).toBe('book')
    expect(meta?.suggestions?.[0].confidence).toBeLessThan(0.1)
    expect(meta?.toCheck).toBe(true)
  })

  it('still sorts when there is a choice', async () => {
    await db().folders.put({ id: 'bills', name: 'Bills', parentId: 'utils' })
    for (let i = 0; i < 3; i++) await photo(`bill${i}`, 'bills', vec(2, i))
    await photo('q', 'utils', vec(0, 20))
    await photo('r', 'root', vec(0, 21))
    await classifyPending()
    expect(await placeOf('q')).toBe('book')
    expect(await placeOf('r')).toBe('book')
  })

  it.each(['book', 'utils'])('puts nothing in an album closed to it (asked on %s)', async (id) => {
    await db().folders.update(id, { noAuto: true })
    await photo('r', 'root', vec(0, 21))
    await photo('same', 'root', vec(0, 1)) // the same photo as an example
    await photo('named', 'root', vec(0, 22))
    await db().media.update('named', { name: 'Book.jpg' })
    await classifyPending()
    for (const p of ['r', 'same', 'named']) {
      expect(await placeOf(p)).toBe('root')
      expect((await db().meta.get(p))?.suggestions?.[0].folderId).toBe('book')
    }
  })
})
