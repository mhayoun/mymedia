// Photos and videos taken with MyMedia's camera button. Each one is first kept on the
// device (IndexedDB), then sent to Google Drive in the background; it is
// removed from the device only once Drive has it whole (runImport checks its
// fingerprint). Offline, with an expired Google session or with the app closed
// during the upload, the photo waits and is sent again later: nothing is lost.
// Videos are sent as they are (a phone does not compress them; a computer proposes
// it later, see compress/engine.ts), beside the photos, which never wait for them.
// On a slow connection they wait, unless the user asks to send them now.
// Files added without a network (import window) wait here too.

import { db, hasDb, type PendingUpload } from '../db/db'
import { lowData, watchLowData } from '../lib/lowData'
import { app } from '../store'
import { currentId, driveFolder, kickFolders } from '../sync/localFolders'
import { analyze, runImport, type ImportOutcome } from './importer'

/** Waits before trying again after the 1st, 2nd… failure (ms). */
const RETRY = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000]

export function retryDelay(attempts: number): number {
  return RETRY[Math.min(attempts, RETRY.length) - 1] ?? RETRY[0]
}

export type CaptureKind = 'photo' | 'video'
export const kindOf = (p: Pick<PendingUpload, 'mimeType'>): CaptureKind => (p.mimeType.startsWith('video/') ? 'video' : 'photo')

/** A video waiting for a better connection. */
export function heldBack(p: PendingUpload): boolean {
  return kindOf(p) === 'video' && !p.sendNow && lowData()
}

/** Keeps the photo or video on the device (before anything else), then starts sending. */
export async function enqueuePhoto(file: File, destId: string, kind: CaptureKind = 'photo'): Promise<void> {
  const now = Date.now()
  await db().pendingUploads.put({
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    name: file.name || (kind === 'video' ? `VID_${now}.mp4` : `IMG_${now}.jpg`),
    mimeType: file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
    lastModified: file.lastModified || now,
    destId: currentId(destId),
    createdAt: now,
    attempts: 0,
    nextTry: 0,
  })
  void drainCameraQueue()
}

export interface FileForLater {
  file: File
  mimeType: string
  relDir: string[]
  source?: { from: string; path?: string }
  /** Ticked although MyMedia has the same one. */
  again: boolean
}

/** Not enough room on the device for the files to keep. */
export class NoRoomError extends Error {}

/** Files chosen without a network: copied on the device (all or none), sent when it is back. */
export async function keepForLater(files: FileForLater[], destId: string, compress: boolean): Promise<void> {
  const room = await navigator.storage?.estimate?.().catch(() => null)
  const bytes = files.reduce((n, f) => n + f.file.size, 0)
  if (room?.quota && bytes > (room.quota - (room.usage ?? 0)) * 0.9) throw new NoRoomError()
  const now = Date.now()
  try {
    await db().pendingUploads.bulkAdd(
      files.map(({ file, mimeType, relDir, source, again }, i) => ({
        id: `${now}-${i}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        name: file.name,
        mimeType,
        lastModified: file.lastModified || now,
        destId: currentId(destId),
        // The order chosen.
        createdAt: now + i,
        attempts: 0,
        nextTry: 0,
        added: { compress, relDir, source, again: again || undefined },
      })),
    )
  } catch (e) {
    if (/quota/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`)) throw new NoRoomError()
    throw e
  }
  void drainCameraQueue()
}

/** Being sent now. */
const sending = new Set<string>()

/** Removes a file that waits (Drive never had it). False when it is being sent. */
export async function removeWaiting(id: string): Promise<boolean> {
  if (sending.has(id)) return false
  await db().pendingUploads.delete(id)
  return true
}

/** Sends now the ones that failed or wait for a better connection (the user asked). */
export async function retryNow(): Promise<void> {
  if (!hasDb()) return
  await db().pendingUploads.toCollection().modify({ nextTry: 0, sendNow: true })
  void drainCameraQueue()
}

const running: Record<CaptureKind, Promise<void> | null> = { photo: null, video: null }
let timer: ReturnType<typeof setTimeout> | null = null

/** Sends what waits and whose time has come: photos one by one and, beside them, videos one by one. */
export async function drainCameraQueue(): Promise<void> {
  await Promise.all([drain('photo'), drain('video')])
}

function drain(kind: CaptureKind): Promise<void> {
  const busy = running[kind]
  if (busy) return busy
  const run = async () => {
    while (hasDb() && navigator.onLine && !app().readOnly && app().rootId) {
      const now = Date.now()
      const next = (await db().pendingUploads.orderBy('createdAt').toArray()).find((p) => kindOf(p) === kind && p.nextTry <= now && !heldBack(p))
      if (!next) break
      // Whatever fails (Drive, a photo the browser cannot read…), the photo stays and waits its turn.
      sending.add(next.id)
      await sendOne(next)
        .catch((e) => failed(next, e instanceof Error ? e.message || e.name : String(e)))
        .finally(() => sending.delete(next.id))
    }
  }
  // Freed in .finally (always later): an async function with nothing to do would end before `running` is set.
  const started = run()
    .catch((e) => console.error('[MyMedia] camera queue', e))
    .finally(() => {
      running[kind] = null
      void scheduleNext()
    })
  running[kind] = started
  return started
}

/** Wakes up for the next waiting photo whose time comes later. */
async function scheduleNext(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  // Offline: the 'online' event wakes it up.
  if (!hasDb() || !navigator.onLine || app().readOnly || !app().rootId) return
  // A better connection wakes up the videos held back.
  const waiting = (await db().pendingUploads.toArray()).filter((p) => !heldBack(p))
  if (!waiting.length) return
  const at = Math.min(...waiting.map((p) => p.nextTry))
  timer = setTimeout(() => void drainCameraQueue(), Math.max(1000, at - Date.now()))
}

async function sendOne(p: PendingUpload): Promise<void> {
  const file = new File([p.file], p.name, { type: p.mimeType, lastModified: p.lastModified })
  const error = await deliver(file, p.destId, p.added)
  if (error === null) await db().pendingUploads.delete(p.id)
  else await failed(p, error)
}

/**
 * Sends one file to Drive: null once Drive has it whole, else why not. Also used directly for a
 * video that the device has no room to keep.
 */
export async function deliver(file: File, wantedId: string, added?: PendingUpload['added']): Promise<string | null> {
  const d = db()
  const [read] = await analyze([file], () => {})
  const item = added ? { ...read, relDir: added.relDir, source: added.source } : read
  // Already in Drive (the app was closed after the upload, before this line was removed): not sent twice.
  if (item.duplicate && !added?.again) return null
  wantedId = await driveFolder(wantedId)
  const rootId = app().rootId!
  // The album was removed meanwhile: into MyMedia itself, and told.
  const destId = wantedId === rootId || (await d.folders.get(wantedId)) ? wantedId : rootId
  let outcome: ImportOutcome = { status: 'waiting' }
  const how = added ? { compress: added.compress, keepFolders: true } : { compress: !file.type.startsWith('video/'), keepFolders: false, via: 'camera' as const }
  await runImport([item], destId, { ...how, from: '', signal: new AbortController().signal }, (_, o) => {
    outcome = o
  })
  const done = outcome as ImportOutcome
  if (done.status === 'done') {
    if (destId !== wantedId) app().set({ toast: { key: 'camera.albumGone' } })
    return null
  }
  return done.status === 'error' ? done.message : 'not sent'
}

async function failed(p: PendingUpload, why: string): Promise<void> {
  const attempts = p.attempts + 1
  await db().pendingUploads.update(p.id, { attempts, nextTry: Date.now() + retryDelay(attempts), lastError: why })
}

/** Starts the waiting photos when the app opens, comes back online or is shown again. */
export function watchCameraQueue(): () => void {
  const go = () => {
    kickFolders()
    void drainCameraQueue()
  }
  const visible = () => document.visibilityState === 'visible' && go()
  window.addEventListener('online', go)
  document.addEventListener('visibilitychange', visible)
  const unwatch = watchLowData(go)
  go()
  return () => {
    unwatch()
    window.removeEventListener('online', go)
    document.removeEventListener('visibilitychange', visible)
  }
}
