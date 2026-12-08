// Photos taken with MyMedia's camera button. Each one is first kept on the
// device (IndexedDB), then sent to Google Drive in the background; it is
// removed from the device only once Drive has it whole (runImport checks its
// fingerprint). Offline, with an expired Google session or with the app closed
// during the upload, the photo waits and is sent again later: nothing is lost.

import { db, hasDb, type PendingUpload } from '../db/db'
import { app } from '../store'
import { analyze, runImport, type ImportOutcome } from './importer'

/** Waits before trying again after the 1st, 2nd… failure (ms). */
const RETRY = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000]

export function retryDelay(attempts: number): number {
  return RETRY[Math.min(attempts, RETRY.length) - 1] ?? RETRY[0]
}

/** Keeps the photo on the device (before anything else), then starts sending. */
export async function enqueuePhoto(file: File, destId: string): Promise<void> {
  const now = Date.now()
  await db().pendingUploads.put({
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    name: file.name || `IMG_${now}.jpg`,
    mimeType: file.type || 'image/jpeg',
    lastModified: file.lastModified || now,
    destId,
    createdAt: now,
    attempts: 0,
    nextTry: 0,
  })
  void drainCameraQueue()
}

/** Tries again now the ones that failed (the user asked). */
export async function retryNow(): Promise<void> {
  if (!hasDb()) return
  await db().pendingUploads.toCollection().modify({ nextTry: 0 })
  void drainCameraQueue()
}

let running: Promise<void> | null = null
let timer: ReturnType<typeof setTimeout> | null = null

/** Sends the waiting photos whose time has come, one by one. */
export function drainCameraQueue(): Promise<void> {
  if (running) return running
  const run = async () => {
    while (hasDb() && navigator.onLine && !app().readOnly && app().rootId) {
      const now = Date.now()
      const next = (await db().pendingUploads.orderBy('createdAt').toArray()).find((p) => p.nextTry <= now)
      if (!next) break
      // Whatever fails (Drive, a photo the browser cannot read…), the photo stays and waits its turn.
      await sendOne(next).catch((e) => failed(next, e instanceof Error ? e.message || e.name : String(e)))
    }
  }
  // Freed in .finally (always later): an async function with nothing to do would end before `running` is set.
  running = run()
    .catch((e) => console.error('[MyMedia] camera queue', e))
    .finally(() => {
      running = null
      void scheduleNext()
    })
  return running
}

/** Wakes up for the next waiting photo whose time comes later. */
async function scheduleNext(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  // Offline: the 'online' event wakes it up.
  if (!hasDb() || !navigator.onLine || app().readOnly || !app().rootId) return
  const waiting = await db().pendingUploads.toArray()
  if (!waiting.length) return
  const at = Math.min(...waiting.map((p) => p.nextTry))
  timer = setTimeout(() => void drainCameraQueue(), Math.max(1000, at - Date.now()))
}

async function sendOne(p: PendingUpload): Promise<void> {
  const d = db()
  const file = new File([p.file], p.name, { type: p.mimeType, lastModified: p.lastModified })
  const [item] = await analyze([file], () => {})
  // Already in Drive (the app was closed after the upload, before this line was removed): not sent twice.
  if (item.duplicate) {
    await d.pendingUploads.delete(p.id)
    return
  }
  const rootId = app().rootId!
  // The album was removed meanwhile: into MyMedia itself, and told.
  const destId = p.destId === rootId || (await d.folders.get(p.destId)) ? p.destId : rootId
  let outcome: ImportOutcome = { status: 'waiting' }
  await runImport([item], destId, { compress: true, keepFolders: false, from: '', via: 'camera', signal: new AbortController().signal }, (_, o) => {
    outcome = o
  })
  const done = outcome as ImportOutcome
  if (done.status === 'done') {
    await d.pendingUploads.delete(p.id)
    if (destId !== p.destId) app().set({ toast: { key: 'camera.albumGone' } })
    return
  }
  await failed(p, done.status === 'error' ? done.message : 'not sent')
}

async function failed(p: PendingUpload, why: string): Promise<void> {
  const attempts = p.attempts + 1
  await db().pendingUploads.update(p.id, { attempts, nextTry: Date.now() + retryDelay(attempts), lastError: why })
}

/** Starts the waiting photos when the app opens, comes back online or is shown again. */
export function watchCameraQueue(): () => void {
  const go = () => void drainCameraQueue()
  const visible = () => document.visibilityState === 'visible' && go()
  window.addEventListener('online', go)
  document.addEventListener('visibilitychange', visible)
  go()
  return () => {
    window.removeEventListener('online', go)
    document.removeEventListener('visibilitychange', visible)
  }
}
