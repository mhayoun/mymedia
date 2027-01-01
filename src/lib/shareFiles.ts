// Which files the browser's Share menu can send to another app (WhatsApp, mail…), and how many at a time.

import type { MediaRecord } from '../db/db'
import { extension } from './media'

/** A file as it is given to the Share menu: its name, its type, and whether it is first made into a JPEG. */
export interface Sendable {
  rec: MediaRecord
  name: string
  type: string
  toJpeg: boolean
}

export interface ShareLimits {
  /** Chrome, Edge, Samsung…: only some formats (else any). */
  knownTypesOnly: boolean
  files: number
  bytes: number
}

/** Chrome refuses more than 10 files or 50 MB at once (navigator_share.cc, ShareServiceImpl.java). */
const CHROME: ShareLimits = { knownTypesOnly: true, files: 10, bytes: 50 * 1024 * 1024 }
/** Safari tells no limit: these keep an iPhone's memory free. */
const OTHERS: ShareLimits = { knownTypesOnly: false, files: 30, bytes: 200 * 1024 * 1024 }

export const shareLimits = (userAgent: string): ShareLimits => (/\bChrom(e|ium)\//.test(userAgent) ? CHROME : OTHERS)

/** What Chrome lets through, under the very type it expects, among the formats MyMedia keeps. */
const CHROME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  mp4: 'video/mp4', pdf: 'application/pdf',
  mp3: 'audio/mpeg', m4a: 'audio/x-m4a', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
}
const EXT_OF: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'application/pdf': 'pdf' }

/** An iPhone photo converted to JPEG weighs more than its original. */
const HEIC_GROWTH = 3

const isHeic = (ext: string) => ext === 'heic' || ext === 'heif'

/** How a file is sent, or null when the Share menu refuses it (format, or too big alone). */
export function sendable(rec: MediaRecord, limits: ShareLimits): Sendable | null {
  if (rec.size > limits.bytes) return null
  // The content's type decides, not the name (a compressed HEIC may keep its first name).
  const known = EXT_OF[rec.mimeType]
  const own = extension(rec.name)
  const ext = known && !(known === 'jpg' && own === 'jpeg') ? known : own
  const base = own ? rec.name.slice(0, -own.length - 1) : rec.name
  const named = (e: string) => (e === own ? rec.name : `${base}.${e}`)
  if (!limits.knownTypesOnly) return { rec, name: named(ext), type: rec.mimeType, toJpeg: false }
  if (isHeic(ext)) return { rec, name: named('jpg'), type: 'image/jpeg', toJpeg: true }
  const type = CHROME_TYPES[ext]
  return type ? { rec, name: named(ext), type, toJpeg: false } : null
}

/** The files in the order given, in as few sendings as the limits allow; `refused`: those that cannot go this way. */
export function planShare(recs: MediaRecord[], limits: ShareLimits): { batches: Sendable[][]; refused: MediaRecord[] } {
  const batches: Sendable[][] = []
  const refused: MediaRecord[] = []
  let bytes = 0
  for (const rec of recs) {
    const s = sendable(rec, limits)
    if (!s) {
      refused.push(rec)
      continue
    }
    const weight = Math.min(limits.bytes, rec.size * (s.toJpeg ? HEIC_GROWTH : 1))
    const last = batches[batches.length - 1]
    if (last && last.length < limits.files && bytes + weight <= limits.bytes) {
      last.push(s)
      bytes += weight
    } else {
      batches.push([s])
      bytes = weight
    }
  }
  return { batches, refused }
}
