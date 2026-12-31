// Drive ⇄ local cache synchronisation.
// First run: one full scan of the root tree. Afterwards: Drive Changes API only.

import { pullFaces } from '../faces/store'
import { rememberAccount } from '../auth/accounts'
import { db, openDb, type MediaRecord } from '../db/db'
import {
  about,
  childrenQuery,
  createFolder,
  DriveError,
  driveStats,
  findFilesByName,
  findFolderInMyDrive,
  getFile,
  getStartPageToken,
  listChanges,
  listFiles,
  setAppProperties,
  setDriveReadOnly,
  type DriveFile,
} from '../drive/api'
import { chosenLibrary, libraryLost } from './library'
import { auth } from '../auth/google'
import { planChanges } from '../lib/changes'
import { forgetLocalFolders, localFolders, madeHere } from './localFolders'
import { keepPendingPlaces } from './moveQueue'
import { markLinksFresh } from './thumbs'
import { DATE_SET_KEY, dateFromFileName, detectOrigin, FOLDER_MIME, mediaTypeOf, parseExifDate } from '../lib/media'
import { isMassRemoval, META_FILE_NAME, type MediaMeta } from '../lib/metadata'
import { NO_AUTO_KEY, placementOf, subtreeIds, type FolderNode } from '../lib/tree'
import { app } from '../store'
import { note } from '../activity'
import { markMetaDirty, pullMeta, saveMeta } from './metaStore'

const PARENTS_PER_QUERY = 25

export class SyncCancelled extends Error {}

let running: Promise<void> | null = null
let abort: AbortController | null = null

/**
 * Takes a folder trashed on this device, its albums and their files out of the
 * menu at once (Drive may report the change only on a later load).
 */
export async function forgetFolder(id: string): Promise<void> {
  const d = db()
  await d.transaction('rw', [d.media, d.folders, d.kv], async () => {
    const ids = [...subtreeIds(id, await d.folders.toArray())]
    await forgetLocalFolders(ids)
    for (const sub of ids) madeHere.delete(sub)
    await d.folders.bulkDelete(ids)
    await d.media.where('folderId').anyOf(ids).delete()
  })
}

export function toRecord(f: DriveFile): MediaRecord | null {
  const type = mediaTypeOf(f.mimeType, f.name)
  const folderId = f.parents?.[0]
  if (!type || !folderId) return null
  const img = f.imageMediaMetadata
  const vid = f.videoMediaMetadata
  const created = f.createdTime ?? new Date().toISOString()
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    type,
    folderId,
    size: Number(f.size ?? 0),
    md5: f.md5Checksum,
    createdTime: created,
    modifiedTime: f.modifiedTime ?? created,
    // The date given in MyMedia, else EXIF, else the date MyMedia found when it uploaded the file, else the file name, else Drive's date.
    takenAt: f.appProperties?.[DATE_SET_KEY] ?? parseExifDate(img?.time) ?? f.appProperties?.mymedia_taken ?? dateFromFileName(f.name) ?? created,
    width: img?.width ?? vid?.width,
    height: img?.height ?? vid?.height,
    durationMs: vid?.durationMillis ? Number(vid.durationMillis) : undefined,
    cameraMake: img?.cameraMake,
    cameraModel: img?.cameraModel,
    thumbnailLink: f.thumbnailLink,
    webViewLink: f.webViewLink,
    appProperties: f.appProperties,
    ...(f.privateOnly ? { privateOnly: true } : {}),
  }
}

function toFolder(f: DriveFile): FolderNode {
  return { id: f.id, name: f.name, parentId: f.parents?.[0] ?? '', ...(f.appProperties?.[NO_AUTO_KEY] === '1' ? { noAuto: true } : {}) }
}

/** Signs in the Drive user, opens their local database. */
export async function loadUser(): Promise<void> {
  const user = await about()
  auth.loginHint = user.email
  const d = openDb(user.email, chosenLibrary(user.email))
  await d.setKv('user', user)
  rememberAccount(user)
  app().set({ user })
}

/** Opens the cached database of the last account, for offline / instant start. */
export async function openCachedUser(email: string): Promise<boolean> {
  const shared = chosenLibrary(email)
  const d = openDb(email, shared)
  const user = await d.getKv<{ email: string; name: string; photo?: string }>('user')
  const rootId = await d.getKv<string>('rootId')
  if (!user || !rootId) return false
  if (shared) {
    const info = await d.getKv<SharedInfo>('shared')
    applyShared(info ?? { readOnly: true })
  }
  app().set({ user, rootId })
  return true
}

interface SharedInfo {
  ownerName?: string
  ownerEmail?: string
  readOnly: boolean
}

function applyShared({ readOnly, ...owner }: SharedInfo) {
  setDriveReadOnly(readOnly)
  app().set({ shared: owner, readOnly })
}

/** A MyMedia shared with this account: still shared? Read-only unless shared for editing. */
async function locateShared(id: string): Promise<'found' | 'removed'> {
  let f: DriveFile | null = null
  try {
    f = await getFile(id, 'id,name,trashed,owners(displayName,emailAddress),capabilities(canEdit)')
  } catch (e) {
    if (!(e instanceof DriveError && (e.status === 404 || e.status === 403))) throw e
  }
  if (!f || f.trashed) {
    // No longer shared: the app opens the user's own library again.
    libraryLost(app().user!.email)
    return 'removed'
  }
  const info: SharedInfo = { ownerName: f.owners?.[0]?.displayName, ownerEmail: f.owners?.[0]?.emailAddress, readOnly: !f.capabilities?.canEdit }
  await db().setKv('shared', info)
  applyShared(info)
  await setRoot(id)
  return 'found'
}

/** Finds the root folder. Returns false when it does not exist yet. */
export async function locateRoot(): Promise<'found' | 'missing' | 'removed'> {
  const shared = chosenLibrary(app().user!.email)
  if (shared) return locateShared(shared)
  const d = db()
  const known = await d.getKv<string>('rootId')
  if (known) {
    try {
      const f = await getFile(known, 'id,name,trashed')
      if (!f.trashed) {
        app().set({ rootId: known })
        if (f.name !== app().settings.rootName) app().updateSettings({ rootName: f.name })
        return 'found'
      }
    } catch (e) {
      if (!(e instanceof DriveError && e.status === 404)) throw e
    }
    await resetIndex()
    const again = await findFolderInMyDrive(app().settings.rootName)
    if (!again) return 'removed'
    await setRoot(again.id)
    return 'found'
  }
  const found = (await findFolderInMyDrive(app().settings.rootName)) ?? (await findRenamedRoot())
  if (!found) return 'missing'
  await setRoot(found.id)
  if (found.name !== app().settings.rootName) app().updateSettings({ rootName: found.name })
  return 'found'
}

/** The user's MyMedia under another name (renamed from another device): the folder that holds mymedia.json. */
async function findRenamedRoot(): Promise<DriveFile | null> {
  const files = await findFilesByName(META_FILE_NAME)
  files.sort((a, b) => (b.modifiedTime ?? '').localeCompare(a.modifiedTime ?? ''))
  for (const id of new Set(files.flatMap((f) => f.parents ?? []))) {
    try {
      const f = await getFile(id, 'id,name,mimeType,trashed,ownedByMe')
      if (f.ownedByMe && !f.trashed && f.mimeType === FOLDER_MIME) return f
    } catch (e) {
      if (!(e instanceof DriveError && (e.status === 404 || e.status === 403))) throw e
    }
  }
  return null
}

async function setRoot(id: string) {
  await db().setKv('rootId', id)
  app().set({ rootId: id })
}

async function resetIndex() {
  const d = db()
  await d.transaction('rw', [d.media, d.folders, d.kv], async () => {
    await d.media.clear()
    await d.folders.clear()
    await d.kv.bulkDelete(['rootId', 'pageToken', 'metaFileId'])
  })
}

/** Creates the root folder, empty: the user adds categories and albums as needed. */
export async function createRoot(name: string): Promise<void> {
  const root = await createFolder(name, 'root')
  await resetIndex()
  await setRoot(root.id)
  app().updateSettings({ rootName: name })
}

/** Scans folderIds and everything below them. */
async function scanTrees(
  folderIds: string[],
  signal: AbortSignal,
  onCount: (folders: number, files: number) => void,
  onPage?: (folders: FolderNode[], media: MediaRecord[]) => Promise<void>,
): Promise<{ folders: FolderNode[]; media: MediaRecord[] }> {
  const folders: FolderNode[] = []
  const media: MediaRecord[] = []
  let queue = [...folderIds]
  while (queue.length) {
    const batch = queue.slice(0, PARENTS_PER_QUERY)
    queue = queue.slice(PARENTS_PER_QUERY)
    await listFiles(
      childrenQuery(batch),
      async (files) => {
        const pageFolders: FolderNode[] = []
        const pageMedia: MediaRecord[] = []
        for (const f of files) {
          if (f.mimeType === FOLDER_MIME) {
            const node = toFolder(f)
            folders.push(node)
            pageFolders.push(node)
            queue.push(f.id)
          } else {
            const r = toRecord(f)
            if (r) {
              media.push(r)
              pageMedia.push(r)
            }
          }
        }
        onCount(folders.length, media.length)
        if (onPage && (pageFolders.length || pageMedia.length)) await onPage(pageFolders, pageMedia)
      },
      signal,
    )
  }
  return { folders, media }
}

/** On the root folder: how many media the library had at its last check (Drive cannot count a folder tree). */
const COUNT_KEY = 'mymedia_count'

/** The number of media written on the root folder by the last check, from any device (0: unknown). */
async function knownCount(rootId: string): Promise<number> {
  const f = await getFile(rootId, 'appProperties').catch(() => null)
  return Number(f?.appProperties?.[COUNT_KEY]) || 0
}

/** Writes the library's number of media on the root folder when it changed: a first load elsewhere shows how far it is. */
async function saveCount(rootId: string) {
  const d = db()
  const n = await d.media.count()
  if (n === (await d.getKv<number>('rootCount'))) return
  await setAppProperties(rootId, { [COUNT_KEY]: String(n) })
  await d.setKv('rootCount', n)
}

async function fullScan(rootId: string, signal: AbortSignal) {
  // Token first: changes made during the scan are picked up next time.
  const [pageToken, total] = await Promise.all([getStartPageToken(), knownCount(rootId)])
  const d = db()
  await d.setKv('rootCount', total)
  // Nothing on this device yet (first load, or the browser cleared its data): each page read is
  // written at once, so the photos appear, and can be searched, opened and added to, while the
  // rest is still read (on a slow phone connection the whole library took minutes before any).
  const progressive = (await d.media.count()) === 0
  app().set({ sync: { step: 'sync.scanning', done: 0, total } })
  const { folders, media } = await scanTrees(
    [rootId],
    signal,
    (_f, files) => app().set({ sync: { step: 'sync.scanning', done: files, total: Math.max(total, files) } }),
    progressive
      ? async (pageFolders, pageMedia) => {
          signal.throwIfAborted()
          await keepPendingPlaces(pageMedia)
          await d.transaction('rw', [d.media, d.folders], async () => {
            await d.folders.bulkPut(pageFolders)
            await d.media.bulkPut(pageMedia)
          })
        }
      : undefined,
  )
  signal.throwIfAborted()
  await keepPendingPlaces(media)
  // A folder made while the scan ran is not in it yet.
  const listed = new Set(folders.map((f) => f.id))
  for (const [id, f] of madeHere) {
    if (listed.has(id)) madeHere.delete(id)
    else folders.push(f)
  }
  // Nor is one made without a network, that Drive does not have yet.
  folders.push(...(await localFolders()))
  await d.transaction('rw', [d.media, d.folders, d.kv], async () => {
    // Progressive: the device had nothing before, so nothing is to be removed; what was added here
    // during the scan (a photo sent meanwhile) stays.
    if (!progressive) {
      await d.media.clear()
      await d.folders.clear()
    }
    await d.folders.bulkPut(folders)
    await d.media.bulkPut(media)
    await d.setKv('pageToken', pageToken)
  })
  markLinksFresh([rootId, ...listed])
}

async function applyChanges(rootId: string, signal: AbortSignal) {
  const d = db()
  const pageToken = await d.getKv<string>('pageToken')
  if (!pageToken) return fullScan(rootId, signal)
  app().set({ sync: { step: 'sync.checking', done: 0, total: 0 } })
  const started = Date.now()
  // One page is the usual case; from the second one the count is shown, a long wait then says why.
  const { changes, newStartPageToken, pages } = await listChanges(pageToken, signal, (pages, found) => {
    // The page count means nothing to the user: it stays in the Activity summary (activity.changesRead).
    if (pages > 1) app().set({ sync: { step: 'sync.checkingPages', done: pages, total: found } })
  })
  const seconds = Math.round((Date.now() - started) / 1000)
  if (pages > 1 || seconds >= 10) note('activity.changesRead', { pages, count: changes.length, seconds })
  if (changes.length === 0) {
    await d.setKv('pageToken', newStartPageToken)
    return
  }
  const allFolders = await d.folders.toArray()
  const knownFolders = new Set([rootId, ...allFolders.map((f) => f.id)])
  const knownMedia = new Set(await d.media.toCollection().primaryKeys())
  const plan = planChanges(
    changes.map((c) => ({ fileId: c.fileId, removed: c.removed, file: c.file })),
    rootId,
    knownFolders,
    knownMedia,
  )
  if (plan.rootRemoved) {
    app().set({ phase: 'rootMissing' })
    return
  }
  const total = changes.length
  app().set({ sync: { step: 'sync.applying', done: 0, total } })

  // Folders that entered the tree may already contain files.
  const scanned = plan.scanFolders.length
    ? await scanTrees(plan.scanFolders, signal, (_f, files) =>
        app().set({ sync: { step: 'sync.applying', done: Math.min(files, total), total } }),
      )
    : { folders: [], media: [] }
  if (plan.scanFolders.length) markLinksFresh([...plan.scanFolders, ...scanned.folders.map((f) => f.id)])
  signal.throwIfAborted()

  const folderMap = new Map(allFolders.map((f) => [f.id, f]))
  const removedFolderIds = new Set<string>()
  for (const id of plan.removeFolders) for (const sub of subtreeIds(id, folderMap.values())) removedFolderIds.add(sub)

  const upsertMedia = [...scanned.media, ...plan.upsertMedia.map((f) => toRecord(f as DriveFile))].filter(
    (r): r is MediaRecord => r !== null,
  )
  await keepPendingPlaces(upsertMedia)
  await d.transaction('rw', [d.media, d.folders, d.kv], async () => {
    if (removedFolderIds.size) {
      await d.folders.bulkDelete([...removedFolderIds])
      await d.media.where('folderId').anyOf([...removedFolderIds]).delete()
    }
    await d.folders.bulkPut([...plan.upsertFolders.map((f) => toFolder(f as DriveFile)), ...scanned.folders])
    await d.media.bulkDelete(plan.removeMedia)
    await d.media.bulkPut(upsertMedia)
    await d.setKv('pageToken', newStartPageToken)
  })
  app().set({ sync: { step: 'sync.applying', done: total, total } })
}

/**
 * Keeps mymedia.json in line with Drive: every media has an entry, category
 * and album always follow the folder (the main classification rule), and
 * removed media become tombstones.
 */
async function reconcileMeta(rootId: string) {
  const d = db()
  const [media, folders, metas] = await Promise.all([d.media.toArray(), d.folders.toArray(), d.meta.toArray()])
  const folderMap = new Map(folders.map((f) => [f.id, f]))
  const metaMap = new Map(metas.map((m) => [m.id, m]))
  const now = Date.now()
  const changed: MediaMeta[] = []

  for (const r of media) {
    const p = placementOf(r.folderId, folderMap, rootId)
    const cur = metaMap.get(r.id)
    metaMap.delete(r.id)
    // Seen again after being taken for removed (back from the trash, or a device that did not
    // know it yet): it keeps what was known about it (import, species, text, people…).
    if (cur?.deleted) {
      changed.push({ ...cur, deleted: undefined, name: r.name, category: p.category, album: p.album, updatedAt: now })
      continue
    }
    if (!cur) {
      const folderPath = [p.category, p.album].filter(Boolean).join('/')
      changed.push({
        id: r.id,
        name: r.name,
        type: r.type,
        takenAt: r.takenAt,
        origin: detectOrigin({ name: r.name, type: r.type, cameraMake: r.cameraMake, cameraModel: r.cameraModel, folderPath }),
        category: p.category,
        album: p.album,
        source: 'folder',
        updatedAt: now,
      })
      continue
    }
    if (cur.name !== r.name || cur.category !== p.category || cur.album !== p.album) {
      changed.push({ ...cur, name: r.name, category: p.category, album: p.album, updatedAt: now })
    }
  }
  // Whatever is left is no longer in Drive.
  let gone = [...metaMap.values()].filter((m) => !m.deleted)
  if (isMassRemoval(gone.length, metas.filter((m) => !m.deleted).length)) {
    console.warn('[MyMedia] many media missing at once, checked in Drive first', gone.length)
    gone = await reallyRemoved(gone)
  }
  for (const m of gone) changed.push({ ...m, deleted: true, updatedAt: now })
  if (changed.length) {
    await d.meta.bulkPut(changed)
    await markMetaDirty()
  }
}

/** Those Drive says are deleted or in the trash; any doubt (no answer) keeps the media. */
async function reallyRemoved(metas: MediaMeta[]): Promise<MediaMeta[]> {
  const out: MediaMeta[] = []
  let next = 0
  const worker = async () => {
    while (next < metas.length) {
      const m = metas[next++]
      try {
        if ((await getFile(m.id, 'id,trashed')).trashed) out.push(m)
      } catch (e) {
        if (e instanceof DriveError && e.status === 404) out.push(m)
        else console.warn('[MyMedia] could not check', m.id, e)
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  return out
}

/** Loads new and modified files. Safe to call often: concurrent calls share one run. */
export function syncNow(options: { full?: boolean } = {}): Promise<void> {
  if (running) return running
  const rootId = app().rootId
  if (!rootId) return Promise.resolve()
  abort = new AbortController()
  const signal = abort.signal
  const stats = { ...driveStats }
  running = (async () => {
    try {
      app().set({ error: null })
      // Someone else's MyMedia: Drive's changes miss files its owner adds (seen: 1000 photos imported
      // from the phone never came), so it is read again in full (a few requests).
      // Nothing on this device yet: the photos' infos (one file) come before the long read of the
      // library, so the search finds the photos (species, people, notes) as soon as they appear.
      let metaFirst = !(await db().getKv<string>('pageToken')) && (await db().media.count()) === 0
      if (metaFirst) {
        app().set({ sync: { step: 'sync.metadata', done: 0, total: 0 } })
        // Not read: the library is read all the same, the infos are tried again after it.
        await pullMeta(rootId).catch((e) => {
          console.warn('[MyMedia] infos first failed', e)
          app().set({ error: null })
          metaFirst = false
        })
        if (metaFirst && app().settings.facesEnabled) void pullFaces().catch((e) => console.warn('[MyMedia] faces download failed', e))
      }
      if (options.full || app().shared) await fullScan(rootId, signal)
      else await applyChanges(rootId, signal)
      if (app().phase === 'rootMissing') return
      if (!metaFirst) {
        // The people first (for searching by person), beside the photos' infos, before the background work.
        if (app().settings.facesEnabled) void pullFaces().catch((e) => console.warn('[MyMedia] faces download failed', e))
        app().set({ sync: { step: 'sync.metadata', done: 0, total: 0 } })
        await pullMeta(rootId)
      }
      // Read-only: what the owner's devices wrote is shown as it is.
      if (!app().readOnly) {
        await reconcileMeta(rootId)
        await saveMeta()
        await saveCount(rootId).catch((e) => console.warn('[MyMedia] count not saved', e))
      }
      app().set({ lastSyncAt: Date.now() })
      // In the background: compress new big files, then learn and classify.
      void import('../background').then((m) => m.afterSync())
    } catch (e) {
      if (signal.aborted) return
      console.error('[MyMedia] sync failed', e)
      if (!app().error) app().set({ error: 'errors.syncFailed' })
    } finally {
      // Drive's slow-downs and network failures during this load, for the Activity window.
      const limited = driveStats.limited - stats.limited
      const failed = driveStats.failed - stats.failed
      if (limited || failed)
        note('activity.driveTrouble', { requests: driveStats.requests - stats.requests, limited, failed, detail: driveStats.last }, 'warn')
      app().set({ sync: null })
      running = null
      abort = null
    }
  })()
  return running
}

export function cancelSync() {
  abort?.abort(new SyncCancelled())
}

let held = 0
/** While a long operation runs (taking photos back), automatic loads wait. */
export async function holdAutoSync<T>(fn: () => Promise<T>): Promise<T> {
  held++
  try {
    return await fn()
  } finally {
    held--
  }
}
export function isAutoSyncHeld(): boolean {
  return held > 0
}

export function isSyncing(): boolean {
  return running !== null
}
