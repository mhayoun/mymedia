// Video work in a frame of its own process: compression, and the pictures of a video (thumbnail, key frames).
//
// Chrome's video codecs (OpenH264, its software H.264 decoder, and before them the graphics card's)
// sometimes damage the memory of the page that uses them; Chrome then kills that page ("Aw, Snap",
// SIGILL), with nothing JavaScript can catch. The frame is loaded from another site (a vercel.app address
// of the same deployment): Chrome runs it in another process, so such a crash kills only the frame. Its
// silence is noticed here; the page and the import go on.

import type { CompressSettings } from '../lib/compressPlan'
import type { VideoSource } from './videoEncode'
import type { PictureKind } from './videoPictures'

/** What the frame does with the video. */
export type FrameJob = { kind: 'compress'; settings: CompressSettings } | { kind: 'pictures'; pictures: PictureKind; size: number }

/** Messages between this page and the frame (video-worker.html), over a MessageChannel. */
export type ToFrame =
  /** test 'crash': the frame then says nothing more, as after a crash (localStorage mymedia.testVideoCrash = 1). */
  | { t: 'start'; job: FrameJob; file?: Blob; size?: number; test?: 'crash' }
  | { t: 'data'; id: number; bytes: Uint8Array }
  | { t: 'readError'; id: number; message: string }
  | { t: 'cancel' }
export type FromFrame =
  | { t: 'beat' }
  | { t: 'progress'; p: number }
  | { t: 'read'; id: number; start: number; end: number }
  | { t: 'done'; blob: Blob }
  | { t: 'pictures'; blobs: Blob[]; undecodable: boolean }
  | { t: 'error'; message: string }

/** The frame said nothing for this long: it crashed (or hangs). Its beat is every second. */
export const SILENCE_MS = 20_000
/** The frame's page did not load in this time (offline, computer short of memory…): the work is not done. */
const LOAD_MS = 20_000

/** The frame stopped answering: Chrome most likely killed it. */
export class VideoCrashError extends Error {
  constructor() {
    super('the video work stopped (the browser closed it)')
    this.name = 'VideoCrashError'
  }
}

/** The frame page could not be used (not loaded in time, no other site here): nothing is wrong with the video. */
export class NoFrameError extends Error {}

/** The site the frame is loaded from, for the site this page is on: another site, so another process. */
export function frameOrigin(here: string): string | null {
  const known: Record<string, string> = {
    'https://www.media-keep.com': 'https://media-keep.vercel.app',
    'https://media-keep.com': 'https://media-keep.vercel.app',
    // Not mymedia-keep.vercel.app: it redirects to media-keep.vercel.app, so the frame never answered (2026-12-22).
    'https://media-keep.vercel.app': 'https://www.media-keep.com',
    'https://mymedia-keep.vercel.app': 'https://media-keep.vercel.app',
  }
  if (known[here]) return known[here]
  // Development: localhost and 127.0.0.1 are two sites.
  const dev = /^http:\/\/(localhost|127\.0\.0\.1):(\d+)$/.exec(here)
  if (dev) return `http://${dev[1] === 'localhost' ? '127.0.0.1' : 'localhost'}:${dev[2]}`
  return null
}

function usableFrameOrigin(): string | null {
  return typeof document === 'undefined' ? null : frameOrigin(location.origin)
}

/**
 * Compresses the video in an isolated frame; `here` compresses it in this page only where there is no
 * frame site (Android app, preview deployments). Throws VideoCrashError when the frame stops answering,
 * and an Error when it did not load: the video is then sent as it is.
 */
export async function compressVideoIsolated(
  source: VideoSource,
  settings: CompressSettings,
  onProgress: (p: number) => void,
  signal: AbortSignal,
  here: (source: VideoSource, s: CompressSettings, onProgress: (p: number) => void, signal: AbortSignal) => Promise<Blob>,
): Promise<Blob> {
  const origin = usableFrameOrigin()
  if (!origin) return here(source, settings, onProgress, signal)
  try {
    const m = await inFrame(origin, source, { kind: 'compress', settings }, onProgress, signal)
    if (m.t !== 'done') throw new Error('unexpected answer of the video frame')
    return m.blob
  } catch (e) {
    if (!(e instanceof NoFrameError)) throw e
    // Never compressed in this page instead: the decoder can kill the page (SIGILL), and a frame is
    // slow to load precisely when the computer is short of memory. The video is sent as it is.
    console.warn('[MyMedia] video frame not available, the video is not compressed', e.message)
    throw new NoFrameError(`video frame not available (${e.message})`)
  }
}

type Pictures = { blobs: Blob[]; undecodable: boolean }

/**
 * Pictures of a video, decoded in an isolated frame on a computer (where the frame is used: a phone keeps
 * its graphics card, and a frame per video would cost it too much memory); `here` decodes them in this
 * page on a phone or with no frame site. Throws VideoCrashError when the frame stops answering.
 */
export async function videoPicturesIsolated(
  source: VideoSource,
  pictures: PictureKind,
  size: number,
  here: (source: VideoSource, kind: PictureKind, size: number) => Promise<Pictures>,
): Promise<Pictures> {
  const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const origin = phone ? null : usableFrameOrigin()
  if (!origin) return here(source, pictures, size)
  try {
    const m = await pictureQueue(() => inFrame(origin, source, { kind: 'pictures', pictures, size }, () => {}, new AbortController().signal))
    if (m.t !== 'pictures') throw new Error('unexpected answer of the video frame')
    return { blobs: m.blobs, undecodable: m.undecodable }
  } catch (e) {
    if (!(e instanceof NoFrameError)) throw e
    // Not decoded in this page instead (it can kill the page): no pictures this time.
    console.warn('[MyMedia] video frame not available, no pictures of this video', e.message)
    return { blobs: [], undecodable: false }
  }
}

/** Pictures are made in two frames at most at a time: each frame is a process. */
const PICTURE_FRAMES = 2
let pictureFrames = 0
const pictureWaiting: (() => void)[] = []
async function pictureQueue<T>(task: () => Promise<T>): Promise<T> {
  if (pictureFrames >= PICTURE_FRAMES) await new Promise<void>((go) => pictureWaiting.push(go))
  pictureFrames++
  try {
    return await task()
  } finally {
    pictureFrames--
    pictureWaiting.shift()?.()
  }
}

async function inFrame(
  origin: string,
  source: VideoSource,
  job: FrameJob,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<Extract<FromFrame, { t: 'done' | 'pictures' }>> {
  signal.throwIfAborted()
  const frame = document.createElement('iframe')
  frame.src = `${origin}/video-worker.html`
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = 'position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none;inset-block-start:-10px'
  const channel = new MessageChannel()
  const port = channel.port1
  let onWindowMessage: ((e: MessageEvent) => void) | null = null
  let timer = 0
  try {
    // 1. The frame's page says it is ready (from its own site, in this frame).
    await new Promise<void>((resolve, reject) => {
      timer = window.setTimeout(() => reject(new NoFrameError('not loaded')), LOAD_MS)
      onWindowMessage = (e: MessageEvent) => {
        if (e.origin !== origin || e.source !== frame.contentWindow || (e.data as { t?: string })?.t !== 'ready') return
        resolve()
      }
      window.addEventListener('message', onWindowMessage)
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      document.body.append(frame)
    })
    window.clearTimeout(timer)
    frame.contentWindow!.postMessage({ t: 'port' }, origin, [channel.port2])

    // 2. The video is sent, then worked on there; the frame beats every second.
    return await new Promise((resolve, reject) => {
      let last = Date.now()
      timer = window.setInterval(() => {
        // Page hidden (a phone put aside): the frame is paused too, its silence is not a crash.
        if (document.hidden) last = Date.now()
        else if (Date.now() - last > SILENCE_MS) reject(new VideoCrashError())
      }, 1000)
      const send = (m: ToFrame, transfer: Transferable[] = []) => port.postMessage(m, transfer)
      signal.addEventListener(
        'abort',
        () => {
          send({ t: 'cancel' })
          reject(signal.reason)
        },
        { once: true },
      )
      port.onmessage = (e: MessageEvent<FromFrame>) => {
        const m = e.data
        last = Date.now()
        if (m.t === 'progress') onProgress(m.p)
        else if (m.t === 'done' || m.t === 'pictures') resolve(m)
        else if (m.t === 'error') reject(new Error(m.message))
        else if (m.t === 'read' && !(source instanceof Blob)) {
          source.read(m.start, m.end).then(
            (bytes) => send({ t: 'data', id: m.id, bytes }, [bytes.buffer]),
            (err: unknown) => send({ t: 'readError', id: m.id, message: (err as Error).message ?? String(err) }),
          )
        }
      }
      const test = localStorage.getItem('mymedia.testVideoCrash') === '1' ? ('crash' as const) : undefined
      send(source instanceof Blob ? { t: 'start', job, file: source, test } : { t: 'start', job, size: source.size, test })
    })
  } finally {
    window.clearTimeout(timer)
    window.clearInterval(timer)
    if (onWindowMessage) window.removeEventListener('message', onWindowMessage)
    port.close()
    // A new frame for each video: its memory is given back, and a damaged one is never used again.
    frame.remove()
  }
}
