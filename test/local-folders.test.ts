import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = {
  rootId: 'root',
  readOnly: false,
  filters: { categoryId: null as string | null, albumId: null as string | null },
  set: () => undefined,
  setFilters: (p: object) => void Object.assign(state.filters, p),
}
vi.mock('../src/store', () => ({ app: () => state }))

/** Folders in Drive: id → name, parent. */
const drive = new Map<string, { name: string; parentId: string }>()
const moved: [string, string, string][] = []
let down = false
let n = 0
class DriveError extends Error {
  status: number
  constructor(status: number) {
    super(String(status))
    this.status = status
  }
}
vi.mock('../src/drive/api', () => ({
  DriveError,
  getFile: async (id: string) => {
    if (down) throw new Error('unreachable')
    if (id !== 'root' && !drive.has(id)) throw new DriveError(404)
    return { id, trashed: false }
  },
  folderNamed: async (name: string, parentId: string) => {
    if (down) throw new Error('unreachable')
    for (const [id, f] of drive) if (f.name === name && f.parentId === parentId) return { id, name }
    const id = `drive${++n}`
    drive.set(id, { name, parentId })
    return { id, name }
  },
  moveFile: async (id: string, to: string, from: string) => void moved.push([id, to, from]),
}))

const { db, openDb } = await import('../src/db/db')
const { addLocalFolder, currentId, driveFolder, dropLocalFolder, flushFolders, localFolders, renameLocalFolder } = await import('../src/sync/localFolders')
const { flushMoves, pendingMoves, queueMove } = await import('../src/sync/moveQueue')

let k = 0
beforeEach(() => {
  drive.clear()
  moved.length = 0
  down = false
  state.filters = { categoryId: null, albumId: null }
  vi.stubGlobal('navigator', { onLine: false })
  openDb(`local${k++}@x`)
})
const waiting = (id: string, destId: string) => db().pendingUploads.put({ id, file: new Blob(['x']), name: 'a.jpg', mimeType: 'image/jpeg', lastModified: 1, destId, createdAt: 1, attempts: 0, nextTry: 0 })

describe('albums created without a network', () => {
  it('are made in Drive later, with all that was put into them', async () => {
    const trip = await addLocalFolder('Nice', 'root')
    const day = await addLocalFolder('Day 1', trip.id)
    await waiting('p', day.id)
    await db().media.put({ id: 'm', folderId: 'root' } as never)
    await queueMove('m', trip.id, 'root')
    await db().media.update('m', { folderId: trip.id })
    state.filters = { categoryId: trip.id, albumId: day.id }

    await flushFolders()
    const [tripId, dayId] = [currentId(trip.id), currentId(day.id)]
    expect(drive.get(tripId)).toEqual({ name: 'Nice', parentId: 'root' })
    expect(drive.get(dayId)).toEqual({ name: 'Day 1', parentId: tripId })
    expect((await db().folders.toArray()).map((f) => f.id).sort()).toEqual([tripId, dayId].sort())
    expect((await db().pendingUploads.get('p'))!.destId).toBe(dayId)
    expect((await db().media.get('m'))!.folderId).toBe(tripId)
    expect(await pendingMoves()).toEqual({ m: { to: tripId, from: 'root' } })
    expect(state.filters).toEqual({ categoryId: tripId, albumId: dayId })
    expect(await localFolders()).toEqual([])
  })

  it('a photo moved into one goes there once Drive has it', async () => {
    const f = await addLocalFolder('Nice', 'root')
    await queueMove('m', f.id, 'inbox')
    await flushMoves()
    expect(moved).toEqual([['m', currentId(f.id), 'inbox']])
  })

  it('use the one of the same name made meanwhile, never a second one', async () => {
    const f = await addLocalFolder('Nice', 'root')
    drive.set('other', { name: 'Nice', parentId: 'root' })
    expect(await driveFolder(f.id)).toBe('other')
    expect(drive.size).toBe(1)
  })

  it('wait while Drive is out of reach', async () => {
    const f = await addLocalFolder('Nice', 'root')
    down = true
    await expect(flushFolders()).rejects.toThrow()
    expect(await localFolders()).toHaveLength(1)
    down = false
    expect(drive.has(await driveFolder(f.id))).toBe(true)
  })

  it('go into MyMedia itself when what they were in was deleted', async () => {
    const f = await addLocalFolder('Nice', 'gone')
    expect(drive.get(await driveFolder(f.id))).toEqual({ name: 'Nice', parentId: 'root' })
  })

  it('can be renamed, and forgotten when empty only', async () => {
    const f = await addLocalFolder('Nise', 'root')
    await renameLocalFolder(f.id, 'Nice')
    expect((await localFolders())[0].name).toBe('Nice')
    await waiting('p', f.id)
    expect(await dropLocalFolder(f.id)).toBe(false)
    await db().pendingUploads.clear()
    expect(await dropLocalFolder(f.id)).toBe(true)
    expect(await db().folders.count()).toBe(0)
    await flushFolders()
    expect(drive.size).toBe(0)
  })
})
