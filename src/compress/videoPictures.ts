// Pictures from a video (thumbnail, key frames), decoded with mediabunny (WebCodecs). Kept apart from the
// Drive code: also used by the isolated video frame (video-worker.html), which must load nothing else.

import type { VideoSource } from './videoEncode'

/** Which pictures: the thumbnail (one, just after the start) or start, middle and end (to recognise it). */
export type PictureKind = 'thumb' | 'keys'

/** Seconds into the video for its thumbnail: just after the start, to avoid a black fade-in frame. */
const THUMB_AT = 1

function timesFor(kind: PictureKind, first: number, duration: number): number[] {
  const len = Math.max(0, duration - first)
  if (kind === 'thumb') return [first + Math.min(THUMB_AT, len / 2)]
  return [first + Math.min(THUMB_AT, len * 0.1), first + len * 0.5, first + len * 0.9]
}

/** H.264 on a computer is read by the browser's software (the graphics card's made Chrome crash). */
export function softwareDecoding(codec: string | null): boolean {
  return codec === 'avc' && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

/**
 * The pictures as JPEG blobs, in this page. `undecodable` is true when the file has a video track that
 * this browser cannot decode (old camera formats: ffmpeg.wasm is then used by the caller).
 */
export async function videoPicturesHere(source: VideoSource, kind: PictureKind, size: number): Promise<{ blobs: Blob[]; undecodable: boolean }> {
  const { ALL_FORMATS, BlobSource, CanvasSink, CustomSource, Input } = await import('mediabunny')
  const input = new Input({
    formats: ALL_FORMATS,
    source:
      source instanceof Blob
        ? new BlobSource(source)
        : new CustomSource({ getSize: () => source.size, read: source.read, prefetchProfile: 'network' }),
  })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) return { blobs: [], undecodable: false }
    if (!(await track.canDecode())) return { blobs: [], undecodable: true }
    const first = await track.getFirstTimestamp()
    const duration = await track.computeDuration()
    const landscape = track.displayWidth >= track.displayHeight
    // HEVC keeps the default: Chrome on Linux cannot read it by software.
    const sink = new CanvasSink(track, {
      ...(landscape ? { width: size } : { height: size }),
      ...(softwareDecoding(track.codec) ? { decoderOptions: { hardwareAcceleration: 'prefer-software' as const } } : {}),
    })
    const blobs: Blob[] = []
    for (const t of timesFor(kind, first, duration)) {
      const frame = await sink.getCanvas(t)
      if (!frame) continue
      const canvas = frame.canvas
      const blob =
        canvas instanceof OffscreenCanvas
          ? await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
          : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      if (blob) blobs.push(blob)
    }
    return { blobs, undecodable: false }
  } finally {
    input.dispose()
  }
}
