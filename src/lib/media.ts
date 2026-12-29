// Pure helpers about media files: type detection, dates, origin.

export type MediaType = 'photo' | 'video' | 'document' | 'audio'
export type Origin = 'web' | 'whatsapp' | 'camera' | 'import' | 'unknown'

export const ORIGINS: Origin[] = ['camera', 'whatsapp', 'web', 'import', 'unknown']

/**
 * AVI, and 3GP / 3G2 (the videos of phones before 2011: H.263 or MPEG-4 Part 2 with AMR sound): shown and
 * filed like any video, but no browser plays them (Google Drive does).
 */
const AVI_MIME = ['video/x-msvideo', 'video/avi', 'video/msvideo']
const PHONE_MIME = ['video/3gpp', 'video/3gpp2']
const UNPLAYABLE_EXT = new Set(['avi', '3gp', '3g2'])

const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp'])
const VIDEO_MIME = new Set(['video/mp4', 'video/quicktime', ...AVI_MIME, ...PHONE_MIME])
const PHOTO_EXT = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp'])
const VIDEO_EXT = new Set(['mp4', 'mov', 'avi', '3gp', '3g2'])
/** Documents (scanned papers, letters, invoices): kept and shown, never analysed, compressed or turned. */
export const DOC_EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
}
const DOC_MIME = new Set(Object.values(DOC_EXT_MIME))
/** Sounds (a voice, a speech, WhatsApp's voice messages): kept and played, never analysed or compressed. */
export const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  // WhatsApp's voice messages: Opus sound in an Ogg file.
  opus: 'audio/ogg',
  flac: 'audio/flac',
}
const AUDIO_MIME = new Set([...Object.values(AUDIO_EXT_MIME), 'audio/mp3', 'audio/x-m4a', 'audio/m4a', 'audio/x-wav', 'audio/vnd.wave', 'audio/opus', 'audio/x-flac'])

/** A photo or a video: what has a picture to analyse, compress, turn or sort (not a document or a sound). */
export const isPicture = (type: MediaType): boolean => type === 'photo' || type === 'video'

export const FOLDER_MIME = 'application/vnd.google-apps.folder'

export function extension(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i + 1).toLowerCase()
}

export function baseName(name: string): string {
  const i = name.lastIndexOf('.')
  return i <= 0 ? name : name.slice(0, i)
}

/** False for the videos browsers cannot read (AVI, 3GP): not played, compressed or analysed here. */
export function canPlayVideo(mimeType: string, name: string): boolean {
  return !AVI_MIME.includes(mimeType) && !PHONE_MIME.includes(mimeType) && !UNPLAYABLE_EXT.has(extension(name))
}

/** Returns the media type of a supported file, or null for anything else. */
export function mediaTypeOf(mimeType: string, name: string): MediaType | null {
  if (PHOTO_MIME.has(mimeType)) return 'photo'
  // Drive sometimes reports HEIC/MOV as application/octet-stream, and an M4A may come as video/mp4.
  const ext = extension(name)
  if (ext in AUDIO_EXT_MIME) return 'audio'
  if (VIDEO_MIME.has(mimeType)) return 'video'
  if (PHOTO_EXT.has(ext)) return 'photo'
  if (VIDEO_EXT.has(ext)) return 'video'
  if (DOC_MIME.has(mimeType) || ext in DOC_EXT_MIME) return 'document'
  if (AUDIO_MIME.has(mimeType)) return 'audio'
  return null
}

/** Drive's imageMediaMetadata.time uses EXIF format "YYYY:MM:DD HH:MM:SS". */
export function parseExifDate(value: string | undefined): string | undefined {
  if (!value) return undefined
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim())
  if (!m) return undefined
  const [, y, mo, d, h, mi, s] = m
  if (y === '0000') return undefined
  return validIso(`${y}-${mo}-${d}T${h}:${mi}:${s}`)
}

/** The type a sound is played as: by its name first (Drive's may be unknown to the browser). */
export const audioMime = (mimeType: string, name: string): string => AUDIO_EXT_MIME[extension(name)] ?? mimeType

/** Date embedded in automatic file names (WhatsApp, Pixel, Samsung, Android). */
export function dateFromFileName(name: string): string | undefined {
  // IMG-20260105-WA0001, VID-20260105-WA0001
  let m = /(?:^|[^\d])(20\d{2}|19\d{2})(\d{2})(\d{2})-WA\d+/i.exec(name)
  if (m) return validIso(`${m[1]}-${m[2]}-${m[3]}T12:00:00`)
  // 20260105_143022, IMG_20260105_143022, PXL_20260105_143022123, Screenshot_20260105-143022
  m = /(?:^|[^\d])(20\d{2}|19\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/.exec(name)
  if (m) return validIso(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`)
  return undefined
}

function validIso(local: string): string | undefined {
  const d = new Date(local)
  if (Number.isNaN(d.getTime())) return undefined
  const [datePart] = local.split('T')
  const [y, mo, day] = datePart.split('-').map(Number)
  if (mo < 1 || mo > 12 || day < 1 || day > 31 || y < 1900) return undefined
  return local
}

export const WHATSAPP_NAME = /^(IMG|VID|AUD|PTT|STK)-\d{8}-WA\d+/i
const SCREENSHOT_NAME = /screenshot|screen[ _-]?shot|צילום[ _-]?מסך|capture[ _-]d.?[ée]cran/i
const CAMERA_NAMES = [
  /^(IMG|VID)_\d{8}_\d{6}/i, // Android
  /^PXL_\d{8}_\d+/i, // Pixel
  /^\d{8}_\d{6}/, // Samsung
  /^IMG_\d{4}\b/i, // iPhone / Canon
  /^(IMG|MVI|MOV)_\d{3,}/i,
  /^DSC[_F]?\d{3,}/i, // Sony / Nikon
  /^DJI_\d+/i,
  /^GOPR?\d+/i,
  /^P\d{7}/, // Panasonic / Olympus
]

export interface OriginInput {
  name: string
  type: MediaType
  cameraMake?: string
  cameraModel?: string
  /** Folder path inside or outside the root, e.g. "WhatsApp Images". */
  folderPath?: string
}

/**
 * Best-effort origin detection. It is a heuristic: the user can always
 * correct it, and a manual value is never overwritten.
 */
export function detectOrigin(input: OriginInput): Origin {
  const { name, type, cameraMake, cameraModel, folderPath } = input
  if (WHATSAPP_NAME.test(name) || /whatsapp/i.test(folderPath ?? '')) return 'whatsapp'
  if (cameraMake || cameraModel) return 'camera'
  if (SCREENSHOT_NAME.test(name)) return 'unknown'
  if (CAMERA_NAMES.some((re) => re.test(name))) return 'camera'
  // A photo without any camera data and without a camera-like name was
  // most likely saved from a website or a browser.
  if (type === 'photo') return 'web'
  return 'unknown'
}

/** Bigger Drive thumbnail: Drive links end with "=s220"; ask for another size. */
export function sizedThumbnailLink(link: string, size: number): string {
  if (/=s\d+(-[a-z]+)?$/i.test(link)) return link.replace(/=s\d+(-[a-z]+)?$/i, `=s${size}`)
  return `${link}=s${size}`
}

/** A Date as local "YYYY-MM-DDTHH:mm:ss" (the format used for dates taken). */
/** On a Drive file: the date the user gave it in MyMedia, before any other (local "YYYY-MM-DDTHH:mm:ss"). */
export const DATE_SET_KEY = 'mymedia_date_set'

export function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
