// Video re-encoding with mediabunny (WebCodecs). Kept apart from the Drive code: also used by the
// isolated video frame (video-worker.html), which must load nothing else.

import { BlobParts } from '../lib/blobParts'
import { isPhone } from '../lib/phone'
import { VIDEO_BITRATES, type CompressSettings } from '../lib/compressPlan'

let aacReady: Promise<void> | null = null

/**
 * Browsers that cannot make AAC sound themselves (Chrome on Linux, Firefox…)
 * get an encoder in WebAssembly: camera videos with uncompressed sound
 * (e.g. Canon MVI_….MOV) can then be compressed too.
 */
function aacEncoder(canEncodeAudio: (codec: 'aac') => Promise<boolean>): Promise<void> {
  aacReady ??= (async () => {
    if (await canEncodeAudio('aac')) return
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
    registerAacEncoder()
  })()
  return aacReady
}

/** A video to compress: a local file, or a Drive file read by pieces. */
export type VideoSource = Blob | { size: number; read: (start: number, end: number) => Promise<Uint8Array> }

/**
 * Re-encodes a video in this page. Called in the isolated frame (see isolatedVideo.ts), or here when
 * that frame cannot be used.
 */
export async function compressVideoHere(
  from: VideoSource,
  s: CompressSettings,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const { ALL_FORMATS, BlobSource, BufferTarget, canEncodeAudio, Conversion, CustomSource, Input, Mp4OutputFormat, Output, StreamTarget } = await import('mediabunny')
  await aacEncoder(canEncodeAudio)
  const input = new Input({
    formats: ALL_FORMATS,
    source:
      from instanceof Blob
        ? new BlobSource(from)
        : new CustomSource({ getSize: () => from.size, read: from.read, prefetchProfile: 'network' }),
  })
  const phone = isPhone()
  const bitrate = VIDEO_BITRATES[s.videoHeight][s.videoQuality]
  try {
    // A big result (a long camera video) is written by pieces kept as Blobs, which the browser can keep on
    // disk: made whole in memory, it made the page crash. Its index then goes at the end of the file.
    const seconds = await input.computeDuration().catch(() => 0)
    const big = !seconds || ((bitrate + 128_000) / 8) * seconds > (phone ? videoLimits.bigBytesOnPhone : videoLimits.bigBytes)
    const parts = big ? new BlobParts() : null
    const buffer = big ? null : new BufferTarget()
    const target = parts
      ? new StreamTarget(new WritableStream({ write: (c) => parts.write(c.position, c.data) }), { chunked: true, chunkSize: 8 * 1024 * 1024 })
      : buffer!
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: big ? false : 'in-memory' }), target })
    const conversion = await Conversion.init({
      input,
      output,
      video: (track) => {
        const landscape = track.displayWidth >= track.displayHeight
        const short = Math.min(track.displayWidth, track.displayHeight)
        const resize = short > s.videoHeight ? (landscape ? { height: s.videoHeight } : { width: s.videoHeight }) : {}
        // Decoded and encoded by the browser's software: the graphics card's (Intel, VA-API) made Chrome crash
        // on Nikon videos (1080p 60 fps, 53 Mbit/s, full-range colours); the software path was checked on them.
        // A phone uses its own video chip: far quicker, and it spares the battery.
        return { codec: 'avc', bitrate, forceTranscode: true, hardwareAcceleration: phone ? 'no-preference' : 'prefer-software', ...resize }
      },
      // AAC sound is copied as is (most phone videos); other formats are converted to AAC.
      audio: (track) => (track.codec === 'aac' ? {} : { codec: 'aac', bitrate: 128_000 }),
      tags: (tags) => tags, // keep creation date, location…
    })
    if (!conversion.isValid) throw new Error(conversion.discardedTracks.map((d) => `${d.track.type} ${d.track.codec ?? '?'}: ${d.reason}`).join(', ') || 'video format not supported')
    // Never produce a silent video: if the sound cannot be kept, leave the file alone.
    if (conversion.discardedTracks.some((d) => d.track.type === 'audio')) throw new Error('the sound of this video cannot be kept')
    conversion.onProgress = onProgress
    const stop = () => void conversion.cancel()
    signal.addEventListener('abort', stop, { once: true })
    try {
      await conversion.execute()
    } finally {
      signal.removeEventListener('abort', stop)
    }
    if (signal.aborted) throw new DOMException('aborted', 'AbortError')
    return parts ? parts.toBlob('video/mp4') : new Blob([buffer!.buffer!], { type: 'video/mp4' })
  } finally {
    input.dispose()
  }
}

/** Above this expected size, a compressed video is not made in memory (changeable for the tests). */
export const videoLimits = { bigBytes: 150 * 1024 * 1024, bigBytesOnPhone: 30 * 1024 * 1024 }
