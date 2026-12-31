import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, openDb } from '../db/db'
import type { ImportOutcome } from './importer'

const state = { rootId: 'root', readOnly: false, set: vi.fn() }
vi.mock('../store', () => ({ app: () => state }))

let slow = false
vi.mock('../lib/lowData', () => ({ lowData: () => slow, watchLowData: () => () => undefined }))

const analyzed = { duplicate: false }
let outcome: ImportOutcome = { status: 'done', size: 1 }
const runImport = vi.fn(async (_items: unknown[], _dest: string, _opts: unknown, onItem: (k: string, o: ImportOutcome) => void) => {
  onItem('k', outcome)
  return { count: outcome.status === 'done' ? 1 : 0, before: 0, after: 0 }
})
vi.mock('./importer', () => ({
  analyze: async (files: File[]) => files.map((file) => ({ key: 'k', file, relDir: [], duplicate: analyzed.duplicate })),
  runImport: (...a: Parameters<typeof runImport>) => runImport(...a),
}))

const { drainCameraQueue, enqueuePhoto, keepForLater, NoRoomError, removeWaiting, retryDelay, retryNow } = await import('./cameraQueue')

const photo = () => new File([new Uint8Array([1, 2, 3])], 'IMG_1.jpg', { type: 'image/jpeg', lastModified: 1_700_000_000_000 })

const video = () => new File([new Uint8Array([4, 5, 6])], 'VID_1.mp4', { type: 'video/mp4', lastModified: 1_700_000_000_000 })

let n = 0
beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: true })
  openDb(`test${n++}@x`)
  await db().folders.put({ id: 'album', name: 'Album', parentId: 'root' } as never)
  analyzed.duplicate = false
  slow = false
  outcome = { status: 'done', size: 1 }
  runImport.mockClear()
  state.set.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('photos taken with the camera button', () => {
  it('are kept on the device, then removed once Drive has them', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await enqueuePhoto(photo(), 'album')
    expect(await db().pendingUploads.count()).toBe(1)
    vi.stubGlobal('navigator', { onLine: true })
    await drainCameraQueue()
    expect(runImport).toHaveBeenCalledTimes(1)
    expect(runImport.mock.calls[0][1]).toBe('album')
    expect(runImport.mock.calls[0][2]).toMatchObject({ via: 'camera', compress: true })
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('stay on the device after a failure, to be tried again later', async () => {
    outcome = { status: 'error', message: 'Google Drive 401' }
    await enqueuePhoto(photo(), 'album')
    await drainCameraQueue()
    const [p] = await db().pendingUploads.toArray()
    expect(p.attempts).toBe(1)
    expect(p.lastError).toBe('Google Drive 401')
    expect(p.nextTry).toBeGreaterThan(Date.now())
    // Not tried again before its time.
    await drainCameraQueue()
    expect(runImport).toHaveBeenCalledTimes(1)
  })

  it('are not sent twice when Drive already has them', async () => {
    analyzed.duplicate = true
    await enqueuePhoto(photo(), 'album')
    await drainCameraQueue()
    expect(runImport).not.toHaveBeenCalled()
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('go into MyMedia itself when their album was removed', async () => {
    await enqueuePhoto(photo(), 'gone')
    await drainCameraQueue()
    expect(runImport.mock.calls[0][1]).toBe('root')
    expect(state.set).toHaveBeenCalledWith({ toast: { key: 'camera.albumGone' } })
  })

  it('videos are sent without compression', async () => {
    await enqueuePhoto(video(), 'album', 'video')
    await drainCameraQueue()
    expect(runImport.mock.calls[0][2]).toMatchObject({ via: 'camera', compress: false })
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('a video being sent does not hold the photos back', async () => {
    let finish = () => {}
    runImport.mockImplementationOnce(async (_i, _d, _o, onItem) => {
      await new Promise<void>((r) => (finish = r))
      onItem('k', { status: 'done', size: 1 })
      return { count: 1, before: 0, after: 0 }
    })
    await enqueuePhoto(video(), 'album', 'video')
    await vi.waitFor(() => expect(runImport).toHaveBeenCalledTimes(1))
    await enqueuePhoto(photo(), 'album')
    await vi.waitFor(async () => expect((await db().pendingUploads.toArray()).map((p) => p.name)).toEqual(['VID_1.mp4']))
    finish()
    await drainCameraQueue()
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('videos wait on a slow connection, photos do not, until the user asks', async () => {
    slow = true
    await enqueuePhoto(video(), 'album', 'video')
    await enqueuePhoto(photo(), 'album')
    await drainCameraQueue()
    expect((await db().pendingUploads.toArray()).map((p) => p.name)).toEqual(['VID_1.mp4'])
    await retryNow()
    await drainCameraQueue()
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('wait longer after each failure', () => {
    expect(retryDelay(1)).toBe(30_000)
    expect(retryDelay(2)).toBe(120_000)
    expect(retryDelay(9)).toBe(30 * 60_000)
  })
})

describe('files added without a network', () => {
  const chosen = (over = {}) => ({ file: photo(), mimeType: 'image/jpeg', relDir: ['Trip'], source: { from: 'Phone' }, again: false, ...over })

  it('are kept, then sent as they were chosen', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await keepForLater([chosen(), chosen()], 'album', false)
    expect(await db().pendingUploads.count()).toBe(2)
    expect(runImport).not.toHaveBeenCalled()
    vi.stubGlobal('navigator', { onLine: true })
    await drainCameraQueue()
    expect(runImport).toHaveBeenCalledTimes(2)
    expect(runImport.mock.calls[0][0][0]).toMatchObject({ relDir: ['Trip'], source: { from: 'Phone' } })
    expect(runImport.mock.calls[0][2]).toMatchObject({ compress: false, keepFolders: true })
    expect(runImport.mock.calls[0][2]).not.toHaveProperty('via')
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('already in MyMedia are sent only when ticked all the same', async () => {
    analyzed.duplicate = true
    vi.stubGlobal('navigator', { onLine: false })
    await keepForLater([chosen(), chosen({ again: true })], 'album', true)
    expect(await db().pendingUploads.count()).toBe(2)
    vi.stubGlobal('navigator', { onLine: true })
    await drainCameraQueue()
    expect(runImport).toHaveBeenCalledTimes(1)
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('are refused, all of them, when the device has no room', async () => {
    vi.stubGlobal('navigator', { onLine: false, storage: { estimate: async () => ({ quota: 5, usage: 0 }) } })
    await expect(keepForLater([chosen(), chosen()], 'album', true)).rejects.toBeInstanceOf(NoRoomError)
    expect(await db().pendingUploads.count()).toBe(0)
  })

  it('can be removed while they wait', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await enqueuePhoto(photo(), 'album')
    const [p] = await db().pendingUploads.toArray()
    expect(await removeWaiting(p.id)).toBe(true)
    expect(await db().pendingUploads.count()).toBe(0)
  })
})
