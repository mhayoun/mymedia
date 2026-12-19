// The page of the isolated video frame (video-worker.html): compresses one video, or makes its pictures,
// for MyMedia, which loads it from another site so that it runs in a process of its own (see isolatedVideo.ts).

import { frameOrigin, type FromFrame, type ToFrame } from './isolatedVideo'
import { compressVideoHere } from './videoEncode'
import { videoPicturesHere } from './videoPictures'

/** The MyMedia sites allowed to use this frame: those for which this site is the frame's site. */
function allowedParent(origin: string): boolean {
  return frameOrigin(origin) === location.origin
}

let started = false

window.addEventListener('message', (e: MessageEvent) => {
  if (started || !allowedParent(e.origin) || e.source !== window.parent || (e.data as { t?: string })?.t !== 'port' || !e.ports[0]) return
  started = true
  run(e.ports[0])
})
window.parent.postMessage({ t: 'ready' }, '*') // nothing secret: only says the page is loaded

function run(port: MessagePort) {
  const send = (m: FromFrame) => port.postMessage(m)
  const beat = window.setInterval(() => send({ t: 'beat' }), 1000)
  const abort = new AbortController()
  const reads = new Map<number, { resolve: (b: Uint8Array) => void; reject: (e: Error) => void }>()
  let nextRead = 1

  port.onmessage = (e: MessageEvent<ToFrame>) => {
    const m = e.data
    if (m.t === 'cancel') abort.abort()
    else if (m.t === 'data') {
      reads.get(m.id)?.resolve(m.bytes)
      reads.delete(m.id)
    } else if (m.t === 'readError') {
      reads.get(m.id)?.reject(new Error(m.message))
      reads.delete(m.id)
    } else if (m.t === 'start') {
      if (m.test === 'crash') {
        // Test: silent from now on, as if Chrome had closed this frame.
        window.clearInterval(beat)
        return
      }
      const source =
        m.file ??
        {
          size: m.size ?? 0,
          // A Drive video: its pieces are read by the MyMedia page (the Google sign-in stays there).
          read: (start: number, end: number) =>
            new Promise<Uint8Array>((resolve, reject) => {
              const id = nextRead++
              reads.set(id, { resolve, reject })
              send({ t: 'read', id, start, end })
            }),
        }
      const job = m.job
      if (job.kind === 'pictures') {
        videoPicturesHere(source, job.pictures, job.size).then(
          (r) => send({ t: 'pictures', ...r }),
          (err: unknown) => send({ t: 'error', message: (err as Error)?.message ?? String(err) }),
        )
        return
      }
      let last = 0
      compressVideoHere(
        source,
        job.settings,
        (p) => {
          // At most every 1 %: the page needs no more.
          if (p - last >= 0.01 || p === 1) {
            last = p
            send({ t: 'progress', p })
          }
        },
        abort.signal,
      ).then(
        (blob) => send({ t: 'done', blob }),
        (err: unknown) => send({ t: 'error', message: (err as Error)?.message ?? String(err) }),
      )
    }
  }
}
