// Upload of photos and videos from the device (or a USB stick / SD card) to
// Drive, keeping their real date: EXIF for photos, recording date for
// videos, else the date in the file name, else the file's own date.
// Files are compressed before upload, and duplicates (same content as a file
// already in Drive) are detected by MD5.

import { inTrash } from '../lib/diskClean'
import { albumPath } from '../lib/cameraFolders'
import SparkMD5 from 'spark-md5'
import { VideoCrashError } from '../compress/isolatedVideo'
import { canCompressVideo, compressPhoto, compressVideo, localVideoDuration } from '../compress/media'
import { db, type MediaRecord } from '../db/db'
import { createMediaFile, deleteFilePermanently, DriveError, ensureFolderPath } from '../drive/api'
import { FILMED_KEY, isJpegMime, planCompression } from '../lib/compressPlan'
import { exifDateTime, heicExif, jpegDimensions, jpegExif } from '../lib/jpeg'
import { AUDIO_EXT_MIME, dateFromFileName, detectOrigin, DOC_EXT_MIME, localIso, mediaTypeOf, type MediaType } from '../lib/media'
import { localHeaderFix, mp4CreationTime } from '../lib/mp4'
import { driveFolder } from '../sync/localFolders'
import { app } from '../store'
import type { FacebookPost } from './facebook'
import { replaceContent } from './replace'
import { holdAutoSync, syncNow, toRecord } from '../sync/engine'
import { startIndexer, whileImporting } from '../ml/indexer'
import { markMetaDirty } from '../sync/metaStore'

export type DateSource = 'exif' | 'video' | 'name' | 'file' | 'facebook'

export interface ImportItem {
  key: string
  file: File
  /** Sub-folders of the chosen folder, e.g. ["Trip", "Day 1"]. */
  relDir: string[]
  type: MediaType
  mimeType: string
  /** Local date-time "YYYY-MM-DDTHH:mm:ss". */
  takenAt: string
  dateSource: DateSource
  md5: string
  duplicate: boolean
  /** Estimated size after compression, or null if it will be uploaded as is. */
  estimate: number | null
  /** Text, group and species from a Facebook post. */
  extra?: { description?: string; group?: string; species?: string }
  /** A reduced version of this photo already in Drive, replaced by this file. */
  replaces?: import('./replace').Replacement
  /** Duplicate found by look (same photo already in Drive, not clearly smaller). */
  sameLook?: boolean
  /** Which choice of the import window brought it. */
  pick?: number
  /** Where it was on the computer (else the import's own `from` and `path`). */
  source?: { from: string; path?: string }
}

export type ImportOutcome =
  | { status: 'waiting' }
  | { status: 'compressing'; progress: number }
  | { status: 'uploading'; progress: number }
  | { status: 'done'; size: number }
  /** Why, as Drive or the browser said it. */
  | { status: 'error'; message: string }

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  mp4: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', '3gp': 'video/3gpp', '3g2': 'video/3gpp2',
  ...DOC_EXT_MIME,
  ...AUDIO_EXT_MIME,
}

function mimeOf(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return file.type || MIME_BY_EXT[ext] || 'application/octet-stream'
}

export async function md5Of(file: Blob): Promise<string> {
  const spark = new SparkMD5.ArrayBuffer()
  const CHUNK = 8 * 1024 * 1024
  for (let pos = 0; pos < file.size; pos += CHUNK) spark.append(await file.slice(pos, pos + CHUNK).arrayBuffer())
  return spark.end()
}

/** Files read at the same time when the list is made (each MD5 in its own worker). */
const PARALLEL_READS = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? 2 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))

interface Md5Worker {
  worker: Worker
  busy: number
}
let md5Workers: Md5Worker[] | null = null
/** The workers could not run (old browser, blocked script): MD5 on the main thread. */
let md5Broken = false
let md5Next = 0
const md5Waiting = new Map<number, { resolve: (md5: string) => void; reject: (e: Error) => void }>()

/** MD5 in a worker (the main thread stays free); on the main thread if workers cannot start. */
function md5InWorker(file: Blob): Promise<string> {
  if (md5Broken) return md5Of(file)
  try {
    md5Workers ??= Array.from({ length: PARALLEL_READS }, () => {
      const w: Md5Worker = { worker: new Worker(new URL('./md5.worker.ts', import.meta.url), { type: 'module' }), busy: 0 }
      w.worker.onmessage = (e: MessageEvent<{ id: number; md5?: string; error?: string }>) => {
        w.busy--
        const wait = md5Waiting.get(e.data.id)
        md5Waiting.delete(e.data.id)
        if (e.data.md5) wait?.resolve(e.data.md5)
        else wait?.reject(new Error(e.data.error ?? 'md5 failed'))
      }
      // The worker cannot start: every file waiting for it is read on the main thread.
      w.worker.onerror = () => {
        md5Broken = true
        for (const wait of md5Waiting.values()) wait.reject(new Error('md5 worker failed'))
        md5Waiting.clear()
      }
      return w
    })
  } catch {
    md5Broken = true
    return md5Of(file)
  }
  const w = md5Workers.reduce((a, b) => (b.busy < a.busy ? b : a))
  const id = md5Next++
  w.busy++
  return new Promise<string>((resolve, reject) => {
    md5Waiting.set(id, { resolve, reject })
    w.worker.postMessage({ id, file })
  }).catch(() => md5Of(file))
}

/** Media files among the chosen files (others are ignored). */
export function mediaFiles(files: File[]): File[] {
  // The photos put aside by "Clean the disk" are not imported.
  return files.filter((f) => mediaTypeOf(mimeOf(f), f.name) !== null && !inTrash((f as File & { webkitRelativePath?: string }).webkitRelativePath ?? ''))
}

/**
 * What tells a file is in MyMedia already: its MD5, or for a compressed file
 * (whose MD5 changed) the MD5 of the original it was made from. Files
 * compressed before that was kept are known by original size + date.
 */
export function knownFiles(records: Pick<MediaRecord, 'md5' | 'appProperties'>[]): { md5: Set<string>; sizeDate: Set<string> } {
  const md5 = new Set<string>()
  const sizeDate = new Set<string>()
  for (const r of records) {
    const p = r.appProperties
    if (r.md5) md5.add(r.md5)
    if (p?.mymedia_source_md5) md5.add(p.mymedia_source_md5)
    if (p?.mymedia_original_size && p.mymedia_taken) sizeDate.add(`${p.mymedia_original_size}|${p.mymedia_taken}`)
  }
  return { md5, sizeDate }
}

/** Reads date, MD5 and estimated compression of each file. */
/**
 * The date a photo or video of the computer was taken, as the import gives it: EXIF of a photo, header of a
 * video, else its name ("IMG_20150612_…"), else the file's modification date ('file': often the day it was
 * copied, not taken). `head`: the first bytes of a photo, read for it.
 */
export async function fileDate(file: File, type: MediaType, mimeType = mimeOf(file)): Promise<{ takenAt: string; source: DateSource; head?: Uint8Array }> {
  let head: Uint8Array | undefined
  if (type === 'photo') {
    head = new Uint8Array(await file.slice(0, Math.min(file.size, 4 * 1024 * 1024)).arrayBuffer())
    const tiff = isJpegMime(mimeType, file.name) ? jpegExif(head) : /hei[cf]/i.test(mimeType + file.name) ? heicExif(head) : null
    const taken = tiff ? exifDateTime(tiff) : null
    if (taken) return { takenAt: taken, source: 'exif', head }
  } else if (type === 'video') {
    const created = await mp4CreationTime(async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()), file.size).catch(() => null)
    if (created) return { takenAt: localIso(localHeaderFix(created, file.lastModified)), source: 'video' }
  }
  const named = dateFromFileName(file.name)
  if (named) return { takenAt: named, source: 'name', head }
  return { takenAt: localIso(new Date(file.lastModified || Date.now())), source: 'file', head }
}

export async function analyze(files: File[], onProgress: (done: number) => void): Promise<ImportItem[]> {
  const known = knownFiles(await db().media.toArray())
  const seen = new Set<string>()
  const s = app().settings.compress
  const videoOk = await canCompressVideo()
  type Read = Omit<ImportItem, 'duplicate'> & { size: number }
  const read = async (file: File, i: number): Promise<Read> => {
    const mimeType = mimeOf(file)
    const type = mediaTypeOf(mimeType, file.name)!
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? ''
    // Camera folders (DCIM, 873NIKON, 876___10…) are left out: their photos go into the album above.
    const relDir = path ? albumPath(path.split('/').slice(0, -1)) : []
    const [{ takenAt: taken, source: dateSource, head }, md5] = await Promise.all([fileDate(file, type, mimeType), md5InWorker(file)])
    let width: number | undefined
    let height: number | undefined
    let durationMs: number | undefined
    if (head) {
      const dims = jpegDimensions(head)
      width = dims?.width
      height = dims?.height
    } else if (type === 'video' && videoOk) durationMs = await localVideoDuration(file)

    const plan = planCompression(
      { name: file.name, type, mimeType, size: file.size, width, height, durationMs, createdTime: '', origin: 'import' },
      s,
      { mode: 'manual', videoSupported: videoOk },
    )
    const estimate = plan.ok ? plan.estimate : null
    return { key: `${path || file.name}:${i}`, file, relDir, type, mimeType, takenAt: taken, dateSource, md5, estimate, size: file.size }
  }
  // Several files at a time (reading a file and its MD5 overlap); the list keeps the order chosen.
  const done: Read[] = new Array(files.length)
  let next = 0
  let count = 0
  const worker = async () => {
    while (next < files.length) {
      const i = next++
      done[i] = await read(files[i], i)
      onProgress(++count)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL_READS, files.length) }, worker))
  // Duplicates in the order of the files: the first of two same files is the one kept.
  const items: ImportItem[] = []
  for (const { size, ...r } of done) {
    const duplicate = known.md5.has(r.md5) || known.sizeDate.has(`${size}|${r.takenAt}`) || seen.has(r.md5)
    seen.add(r.md5)
    items.push({ ...r, duplicate })
  }
  return items
}

/** The folder picked (« esty »), when every file is inside it. */
export function pickedFolder(items: ImportItem[]): string | null {
  const top = items[0]?.relDir[0]
  return top !== undefined && items.every((i) => i.relDir[0] === top) ? top : null
}

/**
 * Another folder chosen after the first ones: its files are added, those
 * already in the list are marked as duplicates (keys stay unique).
 */
export function addPicked(prev: ImportItem[], more: ImportItem[]): ImportItem[] {
  const md5 = new Set(prev.map((i) => i.md5))
  const keys = new Set(prev.map((i) => i.key))
  const batch = new Set(prev.map((i) => i.key.split('|')[0])).size
  return [
    ...prev,
    ...more.map((i) => ({
      ...i,
      key: keys.has(i.key) ? `${batch}|${i.key}` : i.key,
      duplicate: i.duplicate || md5.has(i.md5),
    })),
  ]
}

/**
 * The picked folder not created in the destination: its photos go straight
 * into it, its sub-folders become albums there.
 */
export function insideDestination(items: ImportItem[], createFolder: boolean): ImportItem[] {
  if (createFolder || pickedFolder(items) === null) return items
  return items.map((i) => ({ ...i, relDir: i.relDir.slice(1) }))
}

/**
 * Facebook export: the date, text and group of each post. Files already in
 * Drive under the same name (an earlier import of the same export) are
 * marked as duplicates, so only new posts are proposed.
 */
export async function withFacebookPosts(items: ImportItem[], posts: Map<string, FacebookPost>): Promise<ImportItem[]> {
  const names = new Set((await db().media.toArray()).map((m) => m.name))
  return items.map((i) => {
    const post = posts.get(i.file.name)
    if (!post) return i
    const own = i.dateSource === 'exif' || i.dateSource === 'video'
    return {
      ...i,
      relDir: [],
      takenAt: !own && post.date ? post.date : i.takenAt,
      dateSource: !own && post.date ? 'facebook' : i.dateSource,
      duplicate: i.duplicate || names.has(i.file.name),
      extra: { description: post.description ?? undefined, group: post.group ?? undefined },
    }
  })
}

let abort: AbortController | null = null

export function cancelImport() {
  abort?.abort()
}

/** Files sent at the same time (more would only make Google slow MyMedia down). */
const PARALLEL_UPLOADS = 3

const COMPRESSING_KEY = 'mymedia.compressing'
const CRASHED_KEY = 'mymedia.compressCrashed'

type Compressing = { md5: string; name: string }

/** The files being compressed now (several photos at once on a computer). */
function readCompressing(): Compressing[] {
  const v = JSON.parse(localStorage.getItem(COMPRESSING_KEY) ?? '[]') as Compressing[] | Compressing
  return Array.isArray(v) ? v : [v]
}

function noteCompressing(f: Compressing, on: boolean) {
  try {
    const list = readCompressing().filter((x) => x.md5 !== f.md5)
    if (on) list.push(f)
    if (list.length) localStorage.setItem(COMPRESSING_KEY, JSON.stringify(list))
    else localStorage.removeItem(COMPRESSING_KEY)
  } catch {
    // Storage unavailable: no protection, the import goes on.
  }
}

/**
 * Files whose compression made the page crash (the browser's decoder can kill the tab on some
 * videos or huge images, with no error to catch): they are sent as they are from then on.
 */
function crashedFiles(): Set<string> {
  try {
    const list = JSON.parse(localStorage.getItem(CRASHED_KEY) ?? '[]') as { md5: string; name: string }[]
    // Left from a page that crashed: those files (one video, or up to a few photos) are sent as they are.
    const left = readCompressing()
    if (left.length) {
      localStorage.removeItem(COMPRESSING_KEY)
      for (const f of left) if (!list.some((x) => x.md5 === f.md5)) list.push(f)
      localStorage.setItem(CRASHED_KEY, JSON.stringify(list.slice(-100)))
      const names = left.map((f) => f.name).join(', ')
      console.warn('[MyMedia] the page crashed while compressing these files: they are sent as they are', names)
      app().set({ toast: { key: 'import.crashSkipped', detail: names } })
    }
    return new Set(list.map((x) => x.md5))
  } catch {
    return new Set()
  }
}

/** A video whose compression frame was killed by the browser: sent as it is now, and in later imports. */
function noteFrameCrash(f: Compressing) {
  try {
    const list = JSON.parse(localStorage.getItem(CRASHED_KEY) ?? '[]') as Compressing[]
    if (!list.some((x) => x.md5 === f.md5)) list.push(f)
    localStorage.setItem(CRASHED_KEY, JSON.stringify(list.slice(-100)))
  } catch {
    // Storage unavailable: only this import knows it.
  }
  console.warn('[MyMedia] the browser closed the compression of this video: it is sent as it is', f.name)
  app().set({ toast: { key: 'import.frameCrashed', detail: f.name } })
}

let videoChain: Promise<unknown> = Promise.resolve()
function oneVideoAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = videoChain.then(task, task)
  videoChain = run.catch(() => undefined)
  return run
}

/** Photos compressed at the same time: a photo opened takes about 50 MB, too much for a phone. */
const PHOTO_COMPRESSIONS = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? 1 : 3
let photosCompressing = 0
let videoCompressing = false
let videosWaiting = 0
let wake: (() => void)[] = []

/**
 * A few photos are compressed at the same time on a computer; a video is compressed alone (no photo
 * beside it): videos made the page crash. A video waiting goes before new photos.
 */
async function compressionTurn<T>(kind: 'photo' | 'video', task: () => Promise<T>): Promise<T> {
  const free = () =>
    kind === 'video' ? !videoCompressing && photosCompressing === 0 : !videoCompressing && videosWaiting === 0 && photosCompressing < PHOTO_COMPRESSIONS
  if (kind === 'video') videosWaiting++
  while (!free()) await new Promise<void>((r) => wake.push(r))
  if (kind === 'video') {
    videosWaiting--
    videoCompressing = true
  } else photosCompressing++
  try {
    return await task()
  } finally {
    if (kind === 'video') videoCompressing = false
    else photosCompressing--
    const waiting = wake
    wake = []
    for (const w of waiting) w()
  }
}

/** Compresses (if chosen) and uploads each file into destId, with its real date. */
function errorText(e: unknown): string {
  if (e instanceof DriveError) return `Google Drive ${e.status}${e.reason ? ` (${e.reason})` : ''}: ${e.message}`
  return e instanceof Error ? e.message || e.name : String(e)
}

type ImportOptions = { compress: boolean; keepFolders: boolean; from: string; path?: string; via?: 'camera'; signal?: AbortSignal }

export async function runImport(
  items: ImportItem[],
  destId: string,
  opts: ImportOptions,
  onItem: (key: string, o: ImportOutcome) => void,
): Promise<{ count: number; before: number; after: number }> {
  // Into an album made without a network: made in Drive first.
  destId = await driveFolder(destId)
  // A few photos (the camera's): the analysis goes on.
  if (items.length <= FEW_FILES) return sendAll(items, destId, opts, onItem)
  // Many: the analysis and the automatic loads wait (memory), then start again with the new photos.
  try {
    return await holdAutoSync(() => whileImporting(() => sendAll(items, destId, opts, onItem)))
  } finally {
    void startIndexer()
  }
}

const FEW_FILES = 5

async function sendAll(
  items: ImportItem[],
  destId: string,
  opts: ImportOptions,
  onItem: (key: string, o: ImportOutcome) => void,
): Promise<{ count: number; before: number; after: number }> {
  // With its own signal (the camera's waiting photos), it is not stopped by the import window's Cancel.
  const own = opts.signal ? null : new AbortController()
  if (own) abort = own
  const signal = opts.signal ?? own!.signal
  const s = app().settings.compress
  const d = db()
  const crashed = crashedFiles()
  const on = localIso(new Date()).slice(0, 10)
  const importedOf = (item: ImportItem) => {
    const { from, path } = item.source ?? opts
    return { from, on, ...(path ? { path } : {}), ...(opts.via ? { via: opts.via } : {}) }
  }
  let count = 0
  let before = 0
  let after = 0
  // Album folders: each made once, even when several files of it are sent at the same time.
  const folderCache = new Map<string, Promise<string>>()
  const folderOf = (dirs: string[]): Promise<string> => {
    const k = dirs.join('/')
    let made = folderCache.get(k)
    if (!made) {
      const parentOf = dirs.length > 1 ? folderOf(dirs.slice(0, -1)) : Promise.resolve(destId)
      made = parentOf.then((parentId) => ensureFolderPath(parentId, [dirs[dirs.length - 1]]))
      folderCache.set(k, made)
      made.catch(() => folderCache.delete(k))
    }
    return made
  }
  const sendOne = async (item: ImportItem) => {
    try {
      if (item.replaces) {
        onItem(item.key, { status: 'uploading', progress: 0 })
        const size = await replaceContent(item, importedOf(item), (p) => onItem(item.key, { status: 'uploading', progress: p }), signal)
        count++
        before += item.replaces.size
        after += size
        onItem(item.key, { status: 'done', size })
        return
      }
      const parent = opts.keepFolders && item.relDir.length ? await folderOf(item.relDir) : destId

      let blob: Blob = item.file
      let name = item.file.name
      let mimeType = item.mimeType
      let compressed = false
      if (opts.compress && item.estimate !== null && !crashed.has(item.md5)) {
        onItem(item.key, { status: 'compressing', progress: 0 })
        // A file the browser cannot compress (unknown format, damaged…) is sent as it is.
        const noted = { md5: item.md5, name: item.file.name }
        const out = await compressionTurn(item.type === 'video' ? 'video' : 'photo', async () => {
          // Noted while it is compressed: if the page crashes on it, the next import sends it as it is.
          noteCompressing(noted, true)
          try {
            return await (item.type === 'photo'
              ? compressPhoto({ name, mimeType }, item.file, s)
              : compressVideo(item.file, s, (p) => onItem(item.key, { status: 'compressing', progress: p }), signal))
          } finally {
            noteCompressing(noted, false)
          }
        }).catch((e) => {
          if (signal.aborted) throw e
          if (e instanceof VideoCrashError) {
            noteFrameCrash(noted)
            return null
          }
          console.warn('[MyMedia] not compressed, sent as it is', item.file.name, e)
          return null
        })
        if (out && out.size <= item.file.size * (1 - s.minGain)) {
          blob = out
          compressed = true
          if (item.type === 'photo' && !isJpegMime(mimeType, name)) name = name.replace(/\.[^.]+$/, '') + '.jpg'
          if (item.type === 'video') name = name.replace(/\.mov$/i, '.mp4')
          mimeType = item.type === 'photo' ? 'image/jpeg' : 'video/mp4'
        }
      }

      onItem(item.key, { status: 'uploading', progress: 0 })
      const date = new Date(item.takenAt).toISOString()
      const file = await createMediaFile(
        blob,
        {
          name,
          parents: [parent],
          mimeType,
          createdTime: date,
          modifiedTime: date,
          appProperties: {
            mymedia_taken: item.takenAt,
            // The original's, to know it again once compressed (its MD5 is then another).
            mymedia_source_md5: item.md5,
            // On the file itself: a computer knows it at once, before the photos' infos are merged.
            ...(opts.via === 'camera' && item.type === 'video' ? { [FILMED_KEY]: '1' } : {}),
            ...(compressed
              ? { mymedia_compressed: '1', mymedia_quality: String(Math.round(s.quality * 100)), mymedia_original_size: String(item.file.size) }
              : {}),
          },
        },
        (p) => onItem(item.key, { status: 'uploading', progress: p }),
        signal,
      )

      // Checked: what Google Drive received is exactly what was sent (its fingerprint), else removed and told.
      const sentMd5 = compressed ? await md5Of(blob) : item.md5
      if (file.md5Checksum && file.md5Checksum !== sentMd5) {
        await deleteFilePermanently(file.id).catch(() => undefined)
        throw new Error('fingerprint mismatch: Google Drive did not receive the file whole')
      }

      const rec = toRecord(file)
      if (rec) {
        rec.takenAt = item.takenAt
        await d.media.put(rec)
        const detected = detectOrigin({ name: item.file.name, type: item.type, folderPath: item.relDir.join('/') })
        await d.meta.put({
          id: rec.id,
          name,
          type: item.type,
          takenAt: item.takenAt,
          origin: detected === 'unknown' ? 'import' : detected,
          source: item.extra?.species ? 'manual' : 'folder',
          description: item.extra?.description,
          group: item.extra?.group,
          imported: importedOf(item),
          species: item.extra?.species ? { he: item.extra.species } : undefined,
          compression: compressed
            ? { status: 'compressed', sizeBefore: item.file.size, sizeAfter: blob.size, date: new Date().toISOString() }
            : undefined,
          updatedAt: Date.now(),
        })
      }
      count++
      before += item.file.size
      after += blob.size
      onItem(item.key, { status: 'done', size: blob.size })
    } catch (e) {
      if (signal.aborted) return
      console.error('[MyMedia] import failed', item.file.name, e)
      onItem(item.key, { status: 'error', message: errorText(e) })
    }
  }
  try {
    // A few files at a time: one is compressed while others go to Drive (each file waits less for the other).
    const queue = [...items]
    const worker = async () => {
      for (let item = queue.shift(); item && !signal.aborted; item = queue.shift())
        // A video, compressed then sent, is handled alone: its compressed copy stays in memory until Drive has it.
        await (item.type === 'video' ? oneVideoAtATime(() => sendOne(item!)) : sendOne(item))
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_UPLOADS, items.length) }, worker))
  } finally {
    if (own && abort === own) abort = null
    if (count) {
      await markMetaDirty()
      void syncNow() // brings in the new folders; then learning and classification
    }
  }
  return { count, before, after }
}
