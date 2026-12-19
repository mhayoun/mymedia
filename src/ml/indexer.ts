// Background learning: computes the fingerprint of every photo and video
// (newest first), saves them to Drive regularly, then classifies.

import { classifyPending } from '../classify/engine'
import { addFaces, refreshSuggestions } from '../faces/engine'
import { pullFaces, saveFaces } from '../faces/store'
import { inReservedFolder, isCandidate, loadData } from '../classify/data'
import { db, type MediaRecord } from '../db/db'
import { app, withStep } from '../store'
import { afterScreenThumbs, driveThumbnail, isPhone, localPhotoPreview, previewsUnreadable } from '../sync/thumbs'
import { videoKeyFrames } from '../sync/videoFrame'
import { mediaVersion, pullIndex, saveIndex } from './indexStore'
import { embed, findFacesIn, releaseMlWorker } from './ml'

const IMAGE_SIZE = 512
/** Bigger pictures when looking for faces (small faces in group photos). */
const FACE_IMAGE_SIZE = 1024
const SAVE_EVERY = 200
const CLASSIFY_EVERY = 100

let running: Promise<void> | null = null
/** Asked again while running (e.g. an import ended): its list was made before, so run once more. */
let again = false
let abort: AbortController | null = null

async function imagesFor(rec: MediaRecord, size: number): Promise<Blob[]> {
  if (rec.type === 'video') {
    const frames = await videoKeyFrames(rec, size)
    if (frames.length) return frames
    const thumb = await driveThumbnail(rec, size)
    return thumb ? [thumb] : []
  }
  const img = (await driveThumbnail(rec, size)) ?? (await localPhotoPreview(rec, size))
  return img ? [img] : []
}

async function run(signal: AbortSignal) {
  const rootId = app().rootId
  if (!rootId || !navigator.onLine) return
  const d = db()
  const rebuilding = !!(await d.getKv<boolean>('rebuilding'))
  const faces = app().settings.facesEnabled
  const data = await withStep('classify.gettingAnalyses', async () => {
    if (!rebuilding) await pullIndex().catch((e) => console.warn('[MyMedia] index download failed', e))
    if (faces) {
      await pullFaces().catch((e) => console.warn('[MyMedia] faces download failed', e))
      await refreshSuggestions().catch((e) => console.warn('[MyMedia] face questions not made again', e))
    }
    return loadData(rootId)
  })
  const existing = new Map((await d.embeddings.toArray()).map((e) => [e.id, e]))
  const scanned = new Map((await d.faceScans.toArray()).map((s) => [s.id, s.version]))
  const needsVec = (m: MediaRecord) => existing.get(m.id)?.version !== mediaVersion(m)
  const needsFaces = (m: MediaRecord) => faces && scanned.get(m.id) !== mediaVersion(m)
  const todo = data.media
    .filter((m) => !inReservedFolder(m.folderId, data))
    .filter((m) => needsVec(m) || needsFaces(m))
    .sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1))
  // The photos waiting to be classified first (e.g. old photos just imported), then the rest newest first.
  const toClassify = new Set(todo.filter((m) => needsVec(m) && isCandidate(m, data)).map((m) => m.id))
  todo.sort((a, b) => Number(toClassify.has(b.id)) - Number(toClassify.has(a.id)))
  let candidatesLeft = toClassify.size
  if (!todo.length) {
    if (rebuilding) await finishRebuild()
    await classifyPending()
    return
  }
  let done = 0
  app().set({ indexing: { done, total: todo.length } })
  let stopped = false
  for (const rec of todo) {
    if (signal.aborted) break
    await afterScreenThumbs() // what the user is looking at comes first
    // Google's previews cannot be read: each original is downloaded. Not on a phone (its data
    // costs): the fingerprints and faces found by the computers are used instead.
    if (previewsUnreadable() && isPhone()) {
      console.warn('[MyMedia] analysis left to the computers: this browser cannot read the previews')
      stopped = true
      break
    }
    let vec: Int8Array | null = null
    const version = mediaVersion(rec)
    try {
      const wantFaces = needsFaces(rec)
      const images = await imagesFor(rec, wantFaces ? FACE_IMAGE_SIZE : IMAGE_SIZE)
      if (images.length && needsVec(rec)) vec = await embed(images)
      if (wantFaces && app().settings.facesEnabled) await addFaces(rec, version, images.length ? await findFacesIn(images) : [])
    } catch (e) {
      console.warn('[MyMedia] fingerprint failed', rec.name, e)
    }
    if (needsVec(rec)) {
      await d.embeddings.put({ id: rec.id, version, vec: vec ?? undefined, failed: !vec })
      if (vec) await d.setKv('indexDirty', true)
    }
    done++
    app().set({ indexing: { done, total: todo.length } })
    // Sorted as soon as the photos to classify are all analysed, not only every 100.
    if (toClassify.has(rec.id) && --candidatesLeft === 0 && done < todo.length) await classifyPending()
    else if (done % CLASSIFY_EVERY === 0) await classifyPending()
    if (done % SAVE_EVERY === 0 && !rebuilding) await saveIndex().catch((e) => console.warn('[MyMedia] index save failed', e))
  }
  if (rebuilding) {
    if (!signal.aborted && !stopped) await finishRebuild()
  } else await saveIndex().catch((e) => console.warn('[MyMedia] index save failed', e))
  if (faces) await saveFaces().catch((e) => console.warn('[MyMedia] faces save failed', e))
  await classifyPending()
}

async function finishRebuild() {
  await saveIndex(true)
  await db().setKv('rebuilding', false)
}

let importing = 0

/**
 * While an import runs, the analysis waits and its memory is given back: both at once made the page
 * crash (out of memory) after a few hundred photos. It starts again after the import's load.
 */
export async function whileImporting<T>(fn: () => Promise<T>): Promise<T> {
  importing++
  try {
    stopIndexer()
    await running?.catch(() => undefined)
    releaseMlWorker()
    return await fn()
  } finally {
    importing--
  }
}

/** Starts (or joins) the background learning. */
export function startIndexer(): Promise<void> {
  if (importing) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  abort = new AbortController()
  const signal = abort.signal
  running = (async () => {
    do {
      again = false
      await run(signal)
    } while (again && !signal.aborted)
  })()
    .catch((e) => console.error('[MyMedia] learning failed', e))
    .finally(() => {
      app().set({ indexing: null })
      running = null
      abort = null
    })
  return running
}

/** Pauses until the next sync or app start. */
export function stopIndexer() {
  abort?.abort()
}

/** Forgets all fingerprints on this device and computes them again. */
export async function rebuildIndex(): Promise<void> {
  stopIndexer()
  await running
  const d = db()
  await d.embeddings.clear()
  await d.kv.delete('tau')
  await d.setKv('indexDirty', true)
  await d.setKv('rebuilding', true)
  void startIndexer()
}
