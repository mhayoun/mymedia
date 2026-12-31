// Albums created without a network: made on this device at once, with an id of their own, and in
// Google Drive as soon as it answers. The list is kept on the device until then. Photos can be
// taken, moved or added into them meanwhile: everything that names the album then takes the id Drive gave.

import { db, hasDb } from '../db/db'
import { DriveError, folderNamed, getFile } from '../drive/api'
import type { FolderNode } from '../lib/tree'
import { app } from '../store'
import { replaceMoveTarget } from './moveQueue'

const KEY = 'localFolders'
const PREFIX = 'local-'
const RETRY_MS = 60_000

export const isLocalFolder = (id: string): boolean => id.startsWith(PREFIX)

/** Folders made on this device, kept in the menu until a full load from Drive lists them. */
export const madeHere = new Map<string, FolderNode>()
export function madeFolder(f: FolderNode): void {
  madeHere.set(f.id, f)
}

/** Local id → the id in Drive (this session: a window opened before may still hold the first). */
const given = new Map<string, string>()
export const currentId = (id: string): string => given.get(id) ?? id

/** The albums Drive does not have yet, each after the one it is in. */
export async function localFolders(): Promise<FolderNode[]> {
  return (await db().getKv<FolderNode[]>(KEY)) ?? []
}

/** Albums taken out of the menu with the one they were in: not made in Drive. Within the caller's transaction. */
export async function forgetLocalFolders(ids: string[]): Promise<void> {
  const list = await localFolders()
  if (list.some((f) => ids.includes(f.id))) await db().setKv(KEY, list.filter((f) => !ids.includes(f.id)))
}

export async function addLocalFolder(name: string, parentId: string): Promise<FolderNode> {
  const f: FolderNode = { id: `${PREFIX}${crypto.randomUUID()}`, name, parentId: currentId(parentId) }
  const d = db()
  await d.transaction('rw', [d.folders, d.kv], async () => {
    await d.setKv(KEY, [...(await localFolders()), f])
    await d.folders.put(f)
  })
  return f
}

export async function renameLocalFolder(id: string, name: string): Promise<void> {
  const d = db()
  await d.transaction('rw', [d.folders, d.kv], async () => {
    await d.setKv(KEY, (await localFolders()).map((f) => (f.id === id ? { ...f, name } : f)))
    await d.folders.update(id, { name })
  })
}

/** An empty album Drive never had: simply forgotten. False when it holds something (Drive must then have it first). */
export async function dropLocalFolder(id: string): Promise<boolean> {
  const d = db()
  return d.transaction('rw', [d.folders, d.kv, d.media, d.pendingUploads], async () => {
    const inside =
      (await d.media.where('folderId').equals(id).count()) +
      (await d.folders.where('parentId').equals(id).count()) +
      (await d.pendingUploads.filter((p) => p.destId === id).count())
    if (inside) return false
    await d.setKv(KEY, (await localFolders()).filter((f) => f.id !== id))
    await d.folders.delete(id)
    return true
  })
}

/** Drive has the album: its id takes the place of the local one everywhere on this device. */
async function replace(old: FolderNode, now: FolderNode): Promise<void> {
  // First: if the app is closed just after, the album is still in the list and found again by its name.
  await replaceMoveTarget(old.id, now.id)
  const d = db()
  await d.transaction('rw', [d.folders, d.kv, d.media, d.pendingUploads], async () => {
    await d.folders.delete(old.id)
    if (!(await d.folders.get(now.id))) await d.folders.put(now)
    await d.folders.where('parentId').equals(old.id).modify({ parentId: now.id })
    await d.media.where('folderId').equals(old.id).modify({ folderId: now.id })
    await d.pendingUploads.filter((p) => p.destId === old.id).modify({ destId: now.id })
    await d.setKv(
      KEY,
      (await localFolders()).filter((f) => f.id !== old.id).map((f) => (f.parentId === old.id ? { ...f, parentId: now.id } : f)),
    )
  })
  given.set(old.id, now.id)
  madeFolder(now)
  const { categoryId, albumId } = app().filters
  if (categoryId === old.id || albumId === old.id)
    app().setFilters({ categoryId: categoryId && currentId(categoryId), albumId: albumId && currentId(albumId) })
}

async function isThere(id: string): Promise<boolean> {
  try {
    return !(await getFile(id, 'id,trashed')).trashed
  } catch (e) {
    if (e instanceof DriveError && e.status === 404) return false
    throw e
  }
}

async function flush(): Promise<void> {
  for (;;) {
    const [f] = await localFolders()
    const rootId = app().rootId
    if (!f || !rootId) return
    // What it was in was deleted meanwhile: into MyMedia itself.
    // (asked to Drive: this device's own list may be empty, being read again.)
    const parent = f.parentId === rootId || (await isThere(f.parentId)) ? f.parentId : rootId
    // One of the same name made meanwhile (another device): that one.
    const made = await folderNamed(f.name, parent)
    await replace(f, { id: made.id, name: made.name, parentId: parent })
  }
}

let running: Promise<void> | null = null
let retry: ReturnType<typeof setTimeout> | null = null

/** Makes the waiting albums in Drive; resolves when none is left. */
export function flushFolders(): Promise<void> {
  running ??= flush().finally(() => {
    running = null
  })
  return running
}

/** The same in the background; tried again later on failure. */
export function kickFolders(): void {
  if (retry) clearTimeout(retry)
  retry = null
  if (!hasDb() || !navigator.onLine || app().readOnly || !app().rootId) return
  flushFolders().catch((e) => {
    console.warn('[MyMedia] albums not made in Drive yet', e)
    retry = setTimeout(kickFolders, RETRY_MS)
  })
}

/** The folder's id in Drive; an album made without a network is made there first. */
export async function driveFolder(id: string): Promise<string> {
  if (isLocalFolder(currentId(id))) await flushFolders()
  return currentId(id)
}
