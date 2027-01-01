// Photo and video re-encoding (used by the compression engine).

import { isPhone } from '../lib/phone'
import { compressVideoIsolated } from './isolatedVideo'
import { compressVideoHere, type VideoSource } from './videoEncode'
import type { MediaRecord } from '../db/db'
import { downloadRange } from '../drive/api'
import type { CompressSettings } from '../lib/compressPlan'
import { heicExif, jpegExif } from '../lib/jpeg'
import type { PhotoJob, PhotoResult } from './photo.worker'

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (r: PhotoResult) => void; reject: (e: Error) => void }>()

function photoWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; result?: PhotoResult; error?: string }>) => {
      const p = pending.get(e.data.id)
      pending.delete(e.data.id)
      if (e.data.error) p?.reject(new Error(e.data.error))
      else p?.resolve(e.data.result!)
    }
  }
  return worker
}

type Named = Pick<MediaRecord, 'name' | 'mimeType'>

function isHeic(rec: Named): boolean {
  return /hei[cf]/i.test(rec.mimeType) || /\.hei[cf]$/i.test(rec.name)
}

export async function compressPhoto(rec: Named, original: Blob, s: Pick<CompressSettings, 'quality' | 'maxDimension'>): Promise<Blob> {
  const bytes = new Uint8Array(await original.arrayBuffer())
  let source: Blob | ImageBitmap = original
  let exif: Uint8Array | null
  if (isHeic(rec)) {
    exif = heicExif(bytes)
    try {
      source = await createImageBitmap(original) // Safari reads HEIC natively
    } catch {
      const { heicTo } = await import('heic-to') // elsewhere: libheif (WebAssembly)
      source = await heicTo({ blob: original, type: 'bitmap' })
    }
  } else exif = jpegExif(bytes)
  const job: PhotoJob = { source, exif, quality: s.quality, maxDimension: s.maxDimension }
  const id = nextId++
  const result = await new Promise<PhotoResult>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    photoWorker().postMessage({ id, job }, source instanceof ImageBitmap ? [source] : [])
  })
  return result.blob
}

let videoCheck: Promise<boolean> | null = null

/** True where the browser can encode H.264 video. On a phone, only when the user asks for it (`asked`): long, and it uses the battery. */
export async function canCompressVideo(asked = false): Promise<boolean> {
  if (isPhone() && !asked) return false
  videoCheck ??= (async () => {
    if (typeof VideoEncoder === 'undefined') return false
    try {
      const r = await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1920, height: 1080, bitrate: 5_000_000 })
      return !!r.supported
    } catch {
      return false
    }
  })()
  return videoCheck
}

/**
 * Re-encodes a video to H.264/AAC MP4. The original is either a Drive file (read piece by piece) or a local
 * file being imported. Done in a frame of its own process when possible: Chrome's H.264 encoder sometimes
 * damages its memory and Chrome then kills the page (SIGILL); there it kills only the frame.
 */
export function compressVideo(from: MediaRecord | Blob, s: CompressSettings, onProgress: (p: number) => void, signal: AbortSignal): Promise<Blob> {
  const source: VideoSource = from instanceof Blob ? from : { size: from.size, read: (start, end) => downloadRange(from.id, start, end) }
  return compressVideoIsolated(source, s, onProgress, signal, compressVideoHere)
}

/** Duration of a local video file in milliseconds, or undefined. */
export async function localVideoDuration(file: Blob): Promise<number | undefined> {
  try {
    const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny')
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
    try {
      return Math.round((await input.computeDuration()) * 1000)
    } finally {
      input.dispose()
    }
  } catch {
    return undefined
  }
}
