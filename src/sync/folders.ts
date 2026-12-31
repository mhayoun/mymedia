// Category / album management (categories = folders in the root, albums = sub-folders).

import { createNewFolder, DriveError, FolderExistsError, findFolderNamed, getFile, moveInto, NetworkError, renameFile, sameFolderName, setAppProperties, trashFile } from '../drive/api'
import { db } from '../db/db'
import { folderChain, NO_AUTO_KEY } from '../lib/tree'
import { app } from '../store'
import { forgetFolder, isSyncing, syncNow } from './engine'
import { addLocalFolder, currentId, driveFolder, dropLocalFolder, isLocalFolder, kickFolders, madeFolder, renameLocalFolder } from './localFolders'

function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

/**
 * Creates a folder and puts it in the menu at once (a load from Drive running
 * meanwhile may not report it yet). Without a network it is made on this
 * device, and in Drive later (see localFolders).
 */
export async function newFolder(name: string, parentId: string): Promise<{ id: string; name: string }> {
  if (!navigator.onLine) return folderForLater(cleanName(name), parentId)
  let f: { id: string; name: string }
  try {
    parentId = await driveFolder(parentId)
    f = await createNewFolder(cleanName(name), parentId)
  } catch (e) {
    // Connected, but Drive cannot be reached.
    if (e instanceof NetworkError) return folderForLater(cleanName(name), parentId)
    throw e
  }
  const rec = { id: f.id, name: f.name, parentId }
  madeFolder(rec)
  await db().folders.put(rec)
  return f
}

async function folderForLater(name: string, parentId: string): Promise<{ id: string; name: string }> {
  if (app().readOnly) throw new DriveError(403, 'Read-only library', 'readOnly')
  const same = await db().folders.where('parentId').equals(currentId(parentId)).filter((f) => sameFolderName(f.name, name)).first()
  if (same) throw new FolderExistsError({ id: same.id, name: same.name } as FolderExistsError['folder'])
  const f = await addLocalFolder(name, parentId)
  // Connected all the same: tried again by itself.
  kickFolders()
  return f
}

/** Shows a category or album (and what it is in). */
export async function showFolder(id: string): Promise<void> {
  const rootId = app().rootId!
  const folders = new Map((await db().folders.toArray()).map((x) => [x.id, x]))
  const chain = folderChain(id, folders, rootId)
  const categoryId = chain?.[0]?.id ?? id
  app().setFilters({ categoryId, albumId: categoryId === id ? null : id, personId: null, provenance: null })
}

/** Creates the category and shows it. */
export async function createCategory(name: string): Promise<void> {
  const rootId = app().rootId
  if (!rootId) return
  const f = await newFolder(name, rootId)
  await showFolder(f.id)
  void syncNow()
}

/** Creates the album and shows it. */
export async function createAlbum(name: string, parentId: string): Promise<void> {
  const f = await newFolder(name, parentId)
  await showFolder(f.id)
  void syncNow()
}

export async function renameFolder(id: string, name: string): Promise<void> {
  if (!navigator.onLine && isLocalFolder(currentId(id))) return renameLocalFolder(id, cleanName(name))
  id = await driveFolder(id)
  const parent = (await getFile(id, 'id,parents')).parents?.[0]
  const same = parent ? await findFolderNamed(parent, cleanName(name), id) : null
  if (same) throw new FolderExistsError(same)
  const renamed = await renameFile(id, cleanName(name))
  // The new name in the menu at once; a load already running may have read the old one.
  const named = () => db().folders.update(id, { name: renamed.name })
  await named()
  if (isSyncing()) {
    await syncNow()
    await named()
  }
  await syncNow()
}

/** Whether MyMedia may put photos into this folder (and its albums) by itself. Kept on the Drive folder: every device follows it. */
export async function setNoAuto(id: string, noAuto: boolean): Promise<void> {
  id = await driveFolder(id)
  await setAppProperties(id, { [NO_AUTO_KEY]: noAuto ? '1' : null })
  const marked = () => db().folders.update(id, { noAuto: noAuto || undefined })
  await marked()
  // A load already running may have read the old choice.
  if (isSyncing()) {
    await syncNow()
    await marked()
  }
}

/**
 * Puts a category or album, with all it holds, into another folder: into the
 * root it becomes a category, into a folder it becomes an album of it. The
 * files stay the same in Drive (dates, names, people kept).
 */
export async function moveFolder(id: string, toId: string): Promise<void> {
  id = await driveFolder(id)
  toId = await driveFolder(toId)
  const f = await getFile(id, 'id,name')
  const same = await findFolderNamed(toId, cleanName(f.name), id)
  if (same) throw new FolderExistsError(same)
  await moveInto(id, toId)
  // The new place in the menu at once; a load already running may have read the old one.
  const placed = () => db().folders.update(id, { parentId: toId })
  await placed()
  if (isSyncing()) {
    await syncNow()
    await placed()
  }
  await syncNow()
}

/** Moves the folder and its content to Drive's trash (recoverable for 30 days). */
export async function deleteFolder(id: string): Promise<void> {
  const leave = () => {
    const f = app().filters
    if (f.categoryId === id || f.albumId === id) app().setFilters({ categoryId: null, albumId: null })
  }
  if (isLocalFolder(currentId(id)) && (await dropLocalFolder(id))) return leave()
  id = await driveFolder(id)
  await trashFile(id)
  leave()
  await forgetFolder(id)
  // A load already running may have read Drive before the deletion: let it end, then load again.
  if (isSyncing()) await syncNow()
  await forgetFolder(id)
  await syncNow()
}

/**
 * Moves several albums (with all they hold) into one folder, then loads once. An album whose name is
 * already taken there stays where it is: its name is in `taken`; another failure in `failed`.
 */
export async function moveFolders(
  ids: string[],
  toId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ moved: number; taken: string[]; failed: string[] }> {
  const taken: string[] = []
  const failed: string[] = []
  const moved: string[] = []
  onProgress?.(0, ids.length)
  for (const [i, id] of ids.entries()) {
    let name = id
    try {
      const f = await getFile(id, 'id,name')
      name = f.name
      if (await findFolderNamed(toId, cleanName(f.name), id)) taken.push(f.name)
      else {
        await moveInto(id, toId)
        await db().folders.update(id, { parentId: toId })
        moved.push(id)
      }
    } catch {
      failed.push(name)
    }
    onProgress?.(i + 1, ids.length)
  }
  // A load already running may have read the old places.
  const placed = () => Promise.all(moved.map((id) => db().folders.update(id, { parentId: toId })))
  if (isSyncing()) {
    await syncNow()
    await placed()
  }
  await syncNow()
  return { moved: moved.length, taken, failed }
}

/** Moves several folders and their content to Drive's trash (recoverable for 30 days), then loads once. */
export async function deleteFolders(ids: string[], onProgress?: (done: number, total: number) => void): Promise<{ deleted: number; failed: string[] }> {
  const failed: string[] = []
  const gone: string[] = []
  onProgress?.(0, ids.length)
  for (const [i, id] of ids.entries()) {
    try {
      await trashFile(id)
      gone.push(id)
    } catch {
      failed.push((await db().folders.get(id))?.name ?? id)
    }
    onProgress?.(i + 1, ids.length)
  }
  const f = app().filters
  if (gone.includes(f.categoryId ?? '') || gone.includes(f.albumId ?? '')) app().setFilters({ categoryId: null, albumId: null })
  const forget = () => Promise.all(gone.map((id) => forgetFolder(id)))
  await forget()
  if (isSyncing()) await syncNow()
  await forget()
  await syncNow()
  return { deleted: gone.length, failed }
}

/**
 * Puts albums of the root into categories (by name, created when missing), then loads once.
 * An album whose name is already taken in its category is left where it is (counted as failed).
 */
export async function putIntoCategories(
  moves: { id: string; category: string }[],
  onProgress: (done: number, failed: number) => void,
): Promise<{ moved: number; failed: number }> {
  const rootId = app().rootId
  if (!rootId) return { moved: 0, failed: moves.length }
  const categories = new Map<string, string>()
  const categoryId = async (name: string) => {
    const key = cleanName(name).toLocaleLowerCase()
    if (!categories.has(key)) categories.set(key, (await findFolderNamed(rootId, cleanName(name)))?.id ?? (await newFolder(name, rootId)).id)
    return categories.get(key)!
  }
  let moved = 0
  let failed = 0
  for (const m of moves) {
    try {
      const to = await categoryId(m.category)
      const f = await getFile(m.id, 'id,name')
      if (to === m.id || (await findFolderNamed(to, cleanName(f.name), m.id))) throw new FolderExistsError(f)
      await moveInto(m.id, to)
      await db().folders.update(m.id, { parentId: to })
      moved++
    } catch (e) {
      console.warn('[MyMedia] album not put into its category', m, e)
      failed++
    }
    onProgress(moved, failed)
  }
  await syncNow()
  // A load already running may have read the old places.
  for (const m of moves) {
    const to = categories.get(cleanName(m.category).toLocaleLowerCase())
    if (to && to !== m.id) await db().folders.update(m.id, { parentId: to })
  }
  return { moved, failed }
}

/** Categories created in the root (empty), those already there kept; one load at the end. */
export async function createCategories(names: string[]): Promise<{ count: number; existing: number }> {
  const rootId = app().rootId
  if (!rootId) return { count: 0, existing: 0 }
  let count = 0
  let existing = 0
  for (const name of names) {
    if (await findFolderNamed(rootId, cleanName(name))) existing++
    else {
      await newFolder(name, rootId)
      count++
    }
  }
  await syncNow()
  return { count, existing }
}
