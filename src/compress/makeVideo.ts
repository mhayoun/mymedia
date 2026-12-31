// "Join" and "Convert to MP4": a new MP4 made on this computer with ffmpeg.wasm from videos of the library
// (AVI and 3GP too, which no browser reads), then sent to the album of the first one. The videos it comes
// from are never changed.

import { db, type MediaRecord } from '../db/db'
import { createMediaFile, deleteFilePermanently, downloadBlob } from '../drive/api'
import { hasName } from '../lib/byHand'
import { baseName, extension } from '../lib/media'
import { canJoinAsIs, copyArgs, encodeArgs, parseProbe, PROBE_ARGS, type VideoInfo } from '../lib/videoJoin'
import { md5Of } from '../import/importer'
import { updatePeople } from '../faces/engine'
import { isPhone } from '../lib/phone'
import { syncNow, toRecord } from '../sync/engine'
import { newFfmpeg } from '../sync/ffmpeg'
import { markMetaDirty } from '../sync/metaStore'

/** All the videos of one result together: beyond, the browser's memory may not be enough. */
export const MAX_MAKE_BYTES = 1024 ** 3

export const canMakeVideo = (): boolean => !isPhone() && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'

/** ffmpeg could not read this video (unknown format, damaged file…). */
export class UnreadableVideoError extends Error {
  readonly file: string
  constructor(file: string) {
    super(`unreadable video: ${file}`)
    this.file = file
  }
}

export type MakeStep = 'download' | 'make' | 'send'

export interface MadeVideo {
  blob: Blob
  /** Seconds, read in the new file itself. */
  duration: number
}

/** One MP4 from the files, in this order. `onProgress`: 0 to 1. */
export async function makeMp4(files: { name: string; blob: Blob }[], onProgress: (p: number) => void, signal: AbortSignal): Promise<MadeVideo> {
  signal.throwIfAborted()
  const ffmpeg = await newFfmpeg()
  const stop = () => ffmpeg.terminate()
  signal.addEventListener('abort', stop)
  try {
    signal.throwIfAborted()
    // Read from the browser's files piece by piece: not copied into ffmpeg's memory.
    const named = files.map((f, i) => new File([f.blob], `${i}.${extension(f.name) || 'bin'}`))
    const inputs = named.map((f) => `/in/${f.name}`)
    await ffmpeg.createDir('/in')
    await ffmpeg.mount('WORKERFS' as never, { files: named }, '/in')
    const read = async (path: string): Promise<VideoInfo | null> => {
      await ffmpeg.ffprobe([...PROBE_ARGS, path, '-o', '/probe.json'])
      const text = await ffmpeg.readFile('/probe.json', 'utf8').catch(() => '')
      if (!text) return null
      await ffmpeg.deleteFile('/probe.json')
      return parseProbe(text as string)
    }
    const videos: VideoInfo[] = []
    for (const [i, input] of inputs.entries()) {
      const info = await read(input)
      if (!info) throw new UnreadableVideoError(files[i].name)
      videos.push(info)
    }
    const total = videos.reduce((n, v) => n + v.duration, 0)
    ffmpeg.on('progress', ({ time }) => {
      if (total > 0 && time > 0) onProgress(Math.min(0.99, time / 1e6 / total))
    })
    let last = ''
    ffmpeg.on('log', ({ message }) => {
      if (/error|invalid|failed/i.test(message)) last = message
    })
    const out = '/out.mp4'
    let code = 1
    if (canJoinAsIs(videos)) {
      await ffmpeg.writeFile('/list.txt', inputs.map((i) => `file '${i}'`).join('\n'))
      code = await ffmpeg.exec(copyArgs('/list.txt', videos, out))
    }
    if (code !== 0) code = await ffmpeg.exec(encodeArgs(inputs, videos, out))
    if (code !== 0) throw new Error(last || `ffmpeg ${code}`)
    const duration = (await read(out))?.duration || total
    const data = await ffmpeg.readFile(out)
    if (!(data instanceof Uint8Array) || !data.length) throw new Error('empty video')
    onProgress(1)
    return { blob: new Blob([data as BlobPart], { type: 'video/mp4' }), duration }
  } catch (e) {
    signal.throwIfAborted()
    throw e
  } finally {
    signal.removeEventListener('abort', stop)
    ffmpeg.terminate()
  }
}

/**
 * Makes one MP4 from these videos of the library, in this order, and puts it in the album of the first one,
 * with its date, text and origin, and the people named by hand on any of them. Returns its size and its length in seconds.
 */
export async function makeVideo(recs: MediaRecord[], name: string, onStep: (step: MakeStep, p: number) => void, signal: AbortSignal): Promise<{ size: number; duration: number }> {
  const [first] = recs
  const size = recs.reduce((n, r) => n + r.size, 0) || 1
  const files: { name: string; blob: Blob }[] = []
  let got = 0
  for (const rec of recs) {
    files.push({ name: rec.name, blob: await downloadBlob(rec.id, (p) => onStep('download', (got + p * rec.size) / size), signal) })
    got += rec.size
  }
  onStep('make', 0)
  const { blob, duration } = await makeMp4(files, (p) => onStep('make', p), signal)
  onStep('send', 0)
  const date = new Date(first.takenAt).toISOString()
  const file = await createMediaFile(
    blob,
    { name, parents: [first.folderId], mimeType: 'video/mp4', createdTime: date, modifiedTime: date, appProperties: { mymedia_taken: first.takenAt } },
    (p) => onStep('send', p),
    signal,
  )
  if (file.md5Checksum && file.md5Checksum !== (await md5Of(blob))) {
    await deleteFilePermanently(file.id).catch(() => undefined)
    throw new Error('fingerprint mismatch: Google Drive did not receive the file whole')
  }
  const rec = toRecord(file)
  if (rec) {
    const d = db()
    const metas = (await d.meta.bulkGet(recs.map((r) => r.id))).filter((m) => !!m)
    const from = metas.find((m) => m.id === first.id)
    const people: string[] = []
    for (const n of metas.flatMap((m) => m.peopleManual ?? [])) if (!hasName(people, n)) people.push(n)
    await d.media.put(rec)
    await d.meta.put({
      id: rec.id,
      name,
      type: 'video',
      takenAt: rec.takenAt,
      origin: from?.origin ?? 'unknown',
      ...(from?.originManual ? { originManual: true } : {}),
      source: 'folder',
      description: from?.description,
      group: from?.group,
      species: from?.species,
      ...(people.length ? { peopleManual: people } : {}),
      updatedAt: Date.now(),
    })
    if (people.length) await updatePeople([rec.id])
    await markMetaDirty()
    void syncNow()
  }
  return { size: blob.size, duration }
}

export const mp4Name = (rec: Pick<MediaRecord, 'name'>): string => `${baseName(rec.name)}.mp4`
