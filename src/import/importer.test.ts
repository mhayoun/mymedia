import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { openDb } from '../db/db'
import type { ImportItem, ImportOutcome } from './importer'

const state = { rootId: 'root', readOnly: false, set: vi.fn(), settings: { compress: { quality: 0.85, maxDimension: 3000, minGain: 0.1 } } }
vi.mock('../store', () => ({ app: () => state }))
vi.mock('../ml/indexer', () => ({ startIndexer: vi.fn(), whileImporting: (fn: () => Promise<unknown>) => fn() }))
vi.mock('../sync/engine', () => ({ holdAutoSync: (fn: () => Promise<unknown>) => fn(), syncNow: vi.fn(), toRecord: (f: { id: string }) => ({ id: f.id, md5: 'x', modifiedTime: 't' }) }))
vi.mock('../sync/metaStore', () => ({ markMetaDirty: vi.fn(async () => undefined) }))
vi.mock('./replace', () => ({ replaceContent: vi.fn() }))
const compressing = { photos: 0, videos: 0, mostPhotos: 0, mixed: false }
const slow = async (kind: 'photos' | 'videos') => {
  compressing[kind]++
  compressing.mostPhotos = Math.max(compressing.mostPhotos, compressing.photos)
  if (compressing.videos && (compressing.photos || compressing.videos > 1)) compressing.mixed = true
  await new Promise((r) => setTimeout(r, 10))
  compressing[kind]--
  return new Blob([new Uint8Array(1)])
}
vi.mock('../compress/media', () => ({
  canCompressVideo: async () => false,
  compressPhoto: vi.fn(() => slow('photos')),
  compressVideo: vi.fn(() => slow('videos')),
  localVideoDuration: vi.fn(),
}))

let running = 0
let most = 0
const madeFolders: string[] = []
vi.mock('../drive/api', () => ({
  DriveError: class extends Error {},
  deleteFilePermanently: vi.fn(),
  ensureFolderPath: vi.fn(async (parent: string, names: string[]) => {
    await new Promise((r) => setTimeout(r, 5))
    const id = `${parent}/${names.join('/')}`
    madeFolders.push(id)
    return id
  }),
  createMediaFile: vi.fn(async (_blob: Blob, meta: { name: string; parents: string[] }) => {
    running++
    most = Math.max(most, running)
    await new Promise((r) => setTimeout(r, 10))
    running--
    return { id: `${meta.parents[0]}:${meta.name}` }
  }),
}))

const { runImport } = await import('./importer')

const item = (i: number, relDir: string[]): ImportItem => ({
  key: `k${i}`,
  file: new File([new Uint8Array([i])], `IMG_${i}.jpg`, { type: 'image/jpeg' }),
  relDir,
  type: 'photo',
  mimeType: 'image/jpeg',
  takenAt: '2024-01-01T10:00:00',
  dateSource: 'exif',
  md5: '',
  duplicate: false,
  estimate: null,
})

describe('import', () => {
  it('sends a few files at a time and makes each album folder once', async () => {
    openDb('import@x')
    const items = Array.from({ length: 12 }, (_, i) => item(i, i % 3 === 0 ? ['Trip'] : i % 3 === 1 ? ['Trip', 'Day 1'] : ['Trip', 'Day 2']))
    const done: string[] = []
    const r = await runImport(items, 'dest', { compress: false, keepFolders: true, from: 'test' }, (key: string, o: ImportOutcome) => {
      if (o.status === 'done') done.push(key)
    })
    expect(r.count).toBe(12)
    expect(done).toHaveLength(12)
    expect(most).toBe(3)
    expect(madeFolders.sort()).toEqual(['dest/Trip', 'dest/Trip/Day 1', 'dest/Trip/Day 2'])
  })

  it('compresses up to 3 photos at once, a video alone', async () => {
    openDb('import2@x')
    const items = Array.from({ length: 12 }, (_, i) => ({
      ...item(100 + i, []),
      file: new File([new Uint8Array(1000)], `F_${i}`, { type: i % 4 === 3 ? 'video/quicktime' : 'image/jpeg' }),
      type: (i % 4 === 3 ? 'video' : 'photo') as 'video' | 'photo',
      estimate: 1,
      md5: `m${i}`,
    }))
    const r = await runImport(items, 'dest', { compress: true, keepFolders: false, from: 'test' }, () => undefined)
    expect(r.count).toBe(12)
    expect(compressing.mostPhotos).toBe(3)
    expect(compressing.mixed).toBe(false)
  })
})
