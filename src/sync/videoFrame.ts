// Pictures from a video, decoded directly from Drive: only the bytes needed
// (file index + a few images) are read, never the whole video.

import type { MediaRecord } from '../db/db'
import { downloadRange } from '../drive/api'
import { videoPicturesIsolated } from '../compress/isolatedVideo'
import { type PictureKind, videoPicturesHere } from '../compress/videoPictures'
import { canPlayVideo } from '../lib/media'
import { legacyVideoThumbnail } from './legacyVideoFrame'

/** Pictures of the video as JPEG blobs, decoded in the isolated video frame when possible. */
async function videoPictures(rec: MediaRecord, kind: PictureKind, size: number): Promise<{ blobs: Blob[]; undecodable: boolean }> {
  if (typeof VideoDecoder === 'undefined' || rec.size <= 0 || !canPlayVideo(rec.mimeType, rec.name)) return { blobs: [], undecodable: false }
  const source = { size: rec.size, read: (start: number, end: number) => downloadRange(rec.id, start, end) }
  try {
    return await videoPicturesIsolated(source, kind, size, videoPicturesHere)
  } catch (e) {
    // VideoCrashError: Chrome closed the frame while decoding this video; the page itself goes on.
    console.warn('[MyMedia] video frames failed', rec.name, e)
    return { blobs: [], undecodable: false }
  }
}

export async function videoFrameThumbnail(rec: MediaRecord, size: number): Promise<Blob | null> {
  // A video no browser decodes (3GP, AVI): made with ffmpeg.wasm, on a computer.
  if (!canPlayVideo(rec.mimeType, rec.name)) return legacyVideoThumbnail(rec, size)
  const { blobs, undecodable } = await videoPictures(rec, 'thumb', size)
  if (blobs[0]) return blobs[0]
  // An MP4 / MOV whose picture the browser cannot decode (MPEG-4 Part 2 of old cameras): ffmpeg.wasm too.
  return undecodable ? legacyVideoThumbnail(rec, size) : null
}

/** Start, middle and end frames, used to recognise what a video shows. */
export async function videoKeyFrames(rec: MediaRecord, size: number): Promise<Blob[]> {
  return (await videoPictures(rec, 'keys', size)).blobs
}
