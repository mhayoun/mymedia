// Minimal Google Drive v3 REST client used by the app.

import { auth } from '../auth/google'
import { nameKey } from '../lib/filename'
import { FOLDER_MIME } from '../lib/media'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'

export const FILE_FIELDS =
  'id,name,mimeType,parents,size,md5Checksum,createdTime,modifiedTime,thumbnailLink,trashed,webViewLink,' +
  'imageMediaMetadata(width,height,time,cameraMake,cameraModel,rotation),videoMediaMetadata(width,height,durationMillis),appProperties,properties'

export interface DriveFile {
  id: string
  name: string
  mimeType: string
  parents?: string[]
  size?: string
  md5Checksum?: string
  createdTime?: string
  modifiedTime?: string
  thumbnailLink?: string
  trashed?: boolean
  webViewLink?: string
  imageMediaMetadata?: {
    width?: number
    height?: number
    time?: string
    cameraMake?: string
    cameraModel?: string
    rotation?: number
  }
  videoMediaMetadata?: { width?: number; height?: number; durationMillis?: string }
  /** MyMedia's notes on the file: the private ones and the public copies merged (see `withPublicProps`). */
  appProperties?: Record<string, string>
  /** The public copies, as Drive sent them. */
  properties?: Record<string, string>
  /** Private notes without their public copy yet (written by an older version of the app). */
  privateOnly?: boolean
  ownedByMe?: boolean
  owners?: { emailAddress?: string; displayName?: string }[]
  permissions?: { id: string; pendingOwner?: boolean }[]
  capabilities?: { canEdit?: boolean }
}

export interface DriveChangeRaw {
  fileId: string
  removed?: boolean
  file?: DriveFile
}

export class DriveError extends Error {
  status: number
  reason?: string
  constructor(status: number, message: string, reason?: string) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

/** Google Drive could not be reached (tried several times). */
export class NetworkError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function waitOnline(): Promise<void> {
  if (navigator.onLine) return Promise.resolve()
  return new Promise((resolve) => window.addEventListener('online', () => resolve(), { once: true }))
}

/** Requests to Drive and how many Drive asked to slow down (diagnosis in the settings). */
export const driveStats = { requests: 0, limited: 0, failed: 0, last: '' }

let readOnly = false
/** A library shared for viewing only: nothing is ever sent that would change Drive. */
export function setDriveReadOnly(on: boolean): void {
  readOnly = on
}

async function request(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
  if (readOnly && init.method && init.method !== 'GET') throw new DriveError(403, 'Read-only library', 'readOnly')
  let delay = 1000
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    await waitOnline()
    const token = await auth.getToken()
    signal?.throwIfAborted()
    let res: Response
    driveStats.requests++
    try {
      res = await fetch(url, {
        ...init,
        signal,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
      })
    } catch (e) {
      if (signal?.aborted) throw e
      driveStats.failed++
      driveStats.last = 'network'
      if (attempt >= 5) throw new NetworkError(e instanceof Error ? e.message : String(e))
      await sleep(delay)
      delay *= 2
      continue
    }
    if (res.ok) return res
    if (res.status === 401) {
      // Token rejected: the next getToken() waits for a renewal.
      auth.invalidate()
      continue
    }
    let reason: string | undefined
    let message = `Drive error ${res.status}`
    try {
      const body = await res.json()
      reason = body?.error?.errors?.[0]?.reason
      message = body?.error?.message ?? message
    } catch {
      // body was not JSON
    }
    const retryable =
      res.status === 429 || res.status >= 500 || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded'
    if (retryable) {
      driveStats.limited++
      driveStats.last = `${res.status} ${reason ?? ''}`.trim()
    }
    if (retryable && attempt < 6) {
      await sleep(delay + Math.random() * 500)
      delay *= 2
      continue
    }
    throw new DriveError(res.status, message, reason)
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return (await request(url, {}, signal)).json() as Promise<T>
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

// MyMedia's notes on a file (real date, compression, copy of…) are written twice: as private
// properties (appProperties), which only the Google Cloud project that wrote them can read,
// and as public ones (properties), which any project of MyMedia reads. So a library keeps
// them when the app signs in through another project (free and Pro use two projects).

/** The metadata to send: its private properties also as public ones (null removes both). */
export function withPublicProps<T extends { appProperties?: Record<string, string | null> }>(m: T): T & { properties?: Record<string, string | null> } {
  return m.appProperties ? { ...m, properties: m.appProperties } : m
}

/** Fields asked to Drive: the public copies with the private properties. */
export function withPublicFields(fields: string): string {
  return /(^|[^A-Za-z])appProperties/.test(fields) && !/(^|[^A-Za-z])properties/.test(fields)
    ? fields.replace(/(^|[^A-Za-z])appProperties/, '$1appProperties,properties')
    : fields
}

/** Merges the public copies into appProperties; the private value wins (every version of the app writes it). */
export function mergeProps<T extends DriveFile>(f: T): T {
  const priv = f.appProperties
  const pub = f.properties
  if (priv) f.privateOnly = Object.entries(priv).some(([k, v]) => pub?.[k] !== v) || undefined
  if (pub) f.appProperties = { ...pub, ...priv }
  return f
}

export async function about(): Promise<{ email: string; name: string; photo?: string }> {
  const r = await getJson<{ user: { emailAddress: string; displayName: string; photoLink?: string } }>(
    `${API}/about?fields=user(emailAddress,displayName,photoLink)`,
  )
  return { email: r.user.emailAddress, name: r.user.displayName, photo: r.user.photoLink }
}

export interface DriveQuota {
  /** Bytes used by the whole account (Drive + Gmail + Photos). */
  usage: number
  /** Total space; undefined for unlimited accounts. */
  limit?: number
}

export async function storageQuota(): Promise<DriveQuota> {
  const r = await getJson<{ storageQuota: { usage: string; limit?: string } }>(`${API}/about?fields=storageQuota(usage,limit)`)
  const q = r.storageQuota
  return { usage: Number(q.usage), limit: q.limit ? Number(q.limit) : undefined }
}

/** Lists all files matching a query, page by page. */
export async function listFiles(
  query: string,
  onPage: (files: DriveFile[]) => void | Promise<void>,
  signal?: AbortSignal,
  fields = FILE_FIELDS,
): Promise<void> {
  let pageToken: string | undefined
  do {
    const params = new URLSearchParams({
      q: query,
      fields: `nextPageToken,files(${withPublicFields(fields)})`,
      pageSize: '1000',
      spaces: 'drive',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    })
    if (pageToken) params.set('pageToken', pageToken)
    const r = await getJson<{ files: DriveFile[]; nextPageToken?: string }>(`${API}/files?${params}`, signal)
    await onPage((r.files ?? []).map(mergeProps))
    pageToken = r.nextPageToken
  } while (pageToken)
}

export function childrenQuery(parentIds: string[]): string {
  return `(${parentIds.map((id) => `'${q(id)}' in parents`).join(' or ')}) and trashed = false`
}

export async function getFile(id: string, fields = FILE_FIELDS): Promise<DriveFile> {
  return mergeProps(await getJson<DriveFile>(`${API}/files/${id}?fields=${encodeURIComponent(withPublicFields(fields))}&supportsAllDrives=true`))
}

export async function findFolderInMyDrive(name: string): Promise<DriveFile | null> {
  let found: DriveFile | null = null
  await listFiles(
    `name = '${q(name)}' and mimeType = '${FOLDER_MIME}' and 'root' in parents and trashed = false`,
    (files) => {
      found ??= files[0] ?? null
    },
    undefined,
    'id,name,mimeType,parents,createdTime',
  )
  return found
}

/** Files with this exact name anywhere in My Drive (not trashed). */
export async function findFilesByName(name: string): Promise<DriveFile[]> {
  const out: DriveFile[] = []
  await listFiles(`name = '${q(name)}' and trashed = false`, (files) => void out.push(...files), undefined, 'id,name,parents,modifiedTime')
  return out
}

/** True when the folder holds nothing (trashed files aside). */
export async function isFolderEmpty(id: string): Promise<boolean> {
  let empty = true
  await listFiles(childrenQuery([id]), (files) => void (empty &&= files.length === 0), undefined, 'id')
  return empty
}

export async function findChildByName(parentId: string, name: string): Promise<DriveFile | null> {
  let found: DriveFile | null = null
  await listFiles(
    `name = '${q(name)}' and '${q(parentId)}' in parents and trashed = false`,
    (files) => {
      found ??= files[0] ?? null
    },
    undefined,
    'id,name,mimeType,parents,modifiedTime,version',
  )
  return found
}

export async function createFolder(name: string, parentId: string): Promise<DriveFile> {
  const res = await request(`${API}/files?fields=id,name,mimeType,parents&supportsAllDrives=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  })
  return res.json()
}

/** A folder of that name is already there (see `sameFolderName`). */
export class FolderExistsError extends Error {
  readonly folder: DriveFile
  constructor(folder: DriveFile) {
    super(`folder exists: ${folder.name}`)
    this.folder = folder
  }
}

/** Folder names that are the same for the user: case, spaces, dashes, punctuation and Hebrew points ignored. */
export function sameFolderName(a: string, b: string): boolean {
  const ka = nameKey(a)
  return ka ? ka === nameKey(b) : a.trim() === b.trim()
}

/** The sub-folder of `parentId` with the same name (see `sameFolderName`), asked to Drive itself. */
export async function findFolderNamed(parentId: string, name: string, exceptId?: string): Promise<DriveFile | null> {
  let found: DriveFile | null = null
  await listFiles(
    `'${q(parentId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`,
    (files) => {
      found ??= files.find((f) => f.id !== exceptId && sameFolderName(f.name, name)) ?? null
    },
    undefined,
    'id,name,mimeType,parents',
  )
  return found
}

/** Creates a folder the user named; refuses (FolderExistsError) when one of the same name is already there. */
export async function createNewFolder(name: string, parentId: string): Promise<DriveFile> {
  const same = await findFolderNamed(parentId, name)
  if (same) throw new FolderExistsError(same)
  return createFolder(name, parentId)
}

/** The folder of that name in `parentId`, created if there is none (never a second one). */
export async function folderNamed(name: string, parentId: string): Promise<DriveFile> {
  return (await findFolderNamed(parentId, name)) ?? createFolder(name, parentId)
}

export async function renameFile(id: string, name: string): Promise<DriveFile> {
  const res = await request(`${API}/files/${id}?fields=id,name,mimeType,parents&supportsAllDrives=true`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  return res.json()
}

/** Moves to Drive's trash (recoverable for 30 days), never a permanent delete. */
export async function trashFile(id: string): Promise<void> {
  await request(`${API}/files/${id}?supportsAllDrives=true`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  })
}

export async function getStartPageToken(): Promise<string> {
  const r = await getJson<{ startPageToken: string }>(`${API}/changes/startPageToken?supportsAllDrives=true`)
  return r.startPageToken
}

/** Reads all changes since pageToken; returns them with the token to use next time. */
export async function listChanges(
  pageToken: string,
  signal?: AbortSignal,
  onPage?: (pages: number, changes: number) => void,
): Promise<{ changes: DriveChangeRaw[]; newStartPageToken: string; pages: number }> {
  const changes: DriveChangeRaw[] = []
  let token = pageToken
  // Drive goes through every change of the whole Drive (other apps too) and shows only those
  // MyMedia can see: a busy Drive gives many nearly empty pages.
  for (let pages = 1; ; pages++) {
    const params = new URLSearchParams({
      pageToken: token,
      fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FILE_FIELDS}))`,
      pageSize: '1000',
      includeRemoved: 'true',
      // The library is always in a My Drive: shared drives' changes would only be read for nothing.
      spaces: 'drive',
    })
    const r = await getJson<{ changes: DriveChangeRaw[]; nextPageToken?: string; newStartPageToken?: string }>(
      `${API}/changes?${params}`,
      signal,
    )
    for (const c of r.changes ?? []) changes.push(c.file ? { ...c, file: mergeProps(c.file) } : c)
    onPage?.(pages, changes.length)
    if (r.newStartPageToken) return { changes, newStartPageToken: r.newStartPageToken, pages }
    if (!r.nextPageToken) throw new Error('Drive changes: missing page token')
    token = r.nextPageToken
  }
}

export interface Revision {
  id: string
  modifiedTime: string
  size?: string
}

/** The versions Drive keeps of a file (oldest first). */
export async function listRevisions(id: string): Promise<Revision[]> {
  const out: Revision[] = []
  let token: string | undefined
  do {
    const params = new URLSearchParams({ pageSize: '200', fields: 'nextPageToken,revisions(id,modifiedTime,size)' })
    if (token) params.set('pageToken', token)
    const r = await getJson<{ revisions?: Revision[]; nextPageToken?: string }>(`${API}/files/${id}/revisions?${params}`)
    out.push(...(r.revisions ?? []))
    token = r.nextPageToken
  } while (token)
  return out
}

export async function downloadRevisionText(id: string, revisionId: string): Promise<string> {
  return (await request(`${API}/files/${id}/revisions/${revisionId}?alt=media`)).text()
}

/** Downloads an older version of a file (the original of a compressed one, while Drive keeps it). */
export async function downloadRevisionBlob(id: string, revisionId: string, signal?: AbortSignal): Promise<Blob> {
  return (await request(`${API}/files/${id}/revisions/${revisionId}?alt=media`, {}, signal)).blob()
}

export async function downloadText(id: string): Promise<string> {
  return (await request(`${API}/files/${id}?alt=media&supportsAllDrives=true`)).text()
}

/** Downloads a file's content, reporting progress (0..1) when the size is known. */
export async function downloadBlob(id: string, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<Blob> {
  const res = await request(`${API}/files/${id}?alt=media&supportsAllDrives=true`, {}, signal)
  const total = Number(res.headers.get('Content-Length')) || 0
  if (!res.body || !onProgress || !total) return res.blob()
  const reader = res.body.getReader()
  const chunks: BlobPart[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    onProgress(received / total)
  }
  return new Blob(chunks, { type: res.headers.get('Content-Type') ?? undefined })
}

/** Reads bytes [start, end) of a file (HTTP Range request). */
export async function downloadRange(id: string, start: number, end: number): Promise<Uint8Array> {
  const res = await request(`${API}/files/${id}?alt=media&supportsAllDrives=true`, {
    headers: { Range: `bytes=${start}-${end - 1}` },
  })
  return new Uint8Array(await res.arrayBuffer())
}

function multipartBody(metadata: object, content: Blob | string, contentType: string): { body: Blob; boundary: string } {
  const boundary = `mymedia-${Math.random().toString(36).slice(2)}`
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ])
  return { body, boundary }
}

const UPLOAD_FIELDS = 'id,name,modifiedTime,version'

async function upload(method: 'POST' | 'PATCH', path: string, metadata: object, content: Blob | string, contentType: string) {
  const { body, boundary } = multipartBody(metadata, content, contentType)
  const res = await request(`${UPLOAD}/files${path}?uploadType=multipart&fields=${UPLOAD_FIELDS}&supportsAllDrives=true`, {
    method,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  return res.json() as Promise<DriveFile>
}

export function createTextFile(name: string, parentId: string, content: string, mime = 'application/json'): Promise<DriveFile> {
  return upload('POST', '', { name, parents: [parentId], mimeType: mime }, content, `${mime}; charset=UTF-8`)
}

export function updateTextFile(id: string, content: string, mime = 'application/json'): Promise<DriveFile> {
  return upload('PATCH', `/${id}`, {}, content, `${mime}; charset=UTF-8`)
}

export function createBinaryFile(name: string, parentId: string, content: Blob, mime = 'application/octet-stream'): Promise<DriveFile> {
  return upload('POST', '', { name, parents: [parentId], mimeType: mime }, content, mime)
}

/** Creates (no id) or replaces a binary data file of MyMedia, with its hidden properties. */
export function writeDataFile(id: string | null, name: string, parentId: string, content: Blob, appProperties: Record<string, string>): Promise<DriveFile> {
  const mime = 'application/octet-stream'
  return id
    ? upload('PATCH', `/${id}`, withPublicProps({ appProperties }), content, mime)
    : upload('POST', '', withPublicProps({ name, parents: [parentId], mimeType: mime, appProperties }), content, mime)
}

export function updateBinaryFile(id: string, content: Blob, mime = 'application/octet-stream'): Promise<DriveFile> {
  return upload('PATCH', `/${id}`, {}, content, mime)
}

/** Moves a file to another folder (same file, only its location changes). */
export async function moveFile(id: string, toFolderId: string, fromFolderId: string): Promise<void> {
  const params = new URLSearchParams({ addParents: toFolderId, removeParents: fromFolderId, supportsAllDrives: 'true', fields: 'id,parents' })
  await request(`${API}/files/${id}?${params}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
}

const MULTIPART_MAX = 5 * 1024 * 1024

/** PUT with upload progress (fetch cannot report upload progress). */
function putWithProgress(url: string, blob: Blob, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.responseText) : reject(new DriveError(xhr.status, `upload failed ${xhr.status}`)))
    xhr.onerror = () => reject(new Error('upload failed (network)'))
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(blob)
  })
}

/**
 * Replaces the content of an existing file (same id: classification, album,
 * description stay attached to it). Drive keeps the previous content as an
 * older version of the file. An app property set to null is removed.
 */
export async function uploadNewContent(
  id: string,
  blob: Blob,
  metadata: { name?: string; mimeType?: string; appProperties?: Record<string, string | null> },
  onProgress?: (p: number) => void,
  signal?: AbortSignal,
): Promise<DriveFile> {
  metadata = withPublicProps(metadata)
  const query = `supportsAllDrives=true&fields=${encodeURIComponent(FILE_FIELDS)}`
  if (blob.size <= MULTIPART_MAX) {
    const { body, boundary } = multipartBody(metadata, blob, metadata.mimeType ?? blob.type)
    const res = await request(`${UPLOAD}/files/${id}?uploadType=multipart&${query}`, {
      method: 'PATCH',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }, signal)
    onProgress?.(1)
    return mergeProps(await res.json())
  }
  const init = await request(`${UPLOAD}/files/${id}?uploadType=resumable&${query}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': metadata.mimeType ?? blob.type,
      'X-Upload-Content-Length': String(blob.size),
    },
    body: JSON.stringify(metadata),
  }, signal)
  const location = init.headers.get('Location')
  if (!location) throw new Error('Drive did not return an upload address')
  return mergeProps(JSON.parse(await putWithProgress(location, blob, onProgress, signal)) as DriveFile)
}

/** Server-side copy of a file into another folder. */
export async function copyFile(id: string, name: string, parentId: string, extra?: Partial<DriveFile>, fields = 'id,name,parents'): Promise<DriveFile> {
  const res = await request(`${API}/files/${id}/copy?supportsAllDrives=true&fields=${encodeURIComponent(fields)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withPublicProps({ ...extra, name, parents: [parentId] })),
  })
  return mergeProps(await res.json())
}

/** Marks the version before the current one "keep forever" (no automatic deletion after 30 days). */
export async function keepPreviousVersion(id: string): Promise<void> {
  const r = await getJson<{ revisions: { id: string; modifiedTime: string }[] }>(
    `${API}/files/${id}/revisions?fields=revisions(id,modifiedTime)&pageSize=1000`,
  )
  const list = (r.revisions ?? []).sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime))
  const previous = list[list.length - 2]
  if (!previous) return
  await request(`${API}/files/${id}/revisions/${previous.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keepForever: true }),
  })
}

/**
 * Deletes the versions Drive keeps before the current content (the original of a compressed file, once it is
 * saved elsewhere): its place is freed at once instead of after about 30 days. Returns how many were deleted.
 */
export async function deleteOlderVersions(id: string): Promise<number> {
  const list = (await listRevisions(id)).sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime))
  let n = 0
  for (const r of list.slice(0, -1)) {
    await request(`${API}/files/${id}/revisions/${r.id}`, { method: 'DELETE' })
    n++
  }
  return n
}

/**
 * Moves a file of the user's own Drive into a folder of MyMedia (same file, no copy, no place used), with the
 * app properties MyMedia keeps (its date…). `fromFolderIds` are the folders it leaves.
 */
export async function adoptFile(id: string, toFolderId: string, fromFolderIds: string[], appProperties: Record<string, string>): Promise<DriveFile> {
  const params = new URLSearchParams({ addParents: toFolderId, supportsAllDrives: 'true', fields: FILE_FIELDS })
  const from = fromFolderIds.filter((f) => f !== toFolderId)
  if (from.length) params.set('removeParents', from.join(','))
  const res = await request(`${API}/files/${id}?${params}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withPublicProps({ appProperties })),
  })
  return mergeProps(await res.json())
}

/** Finds (or creates) a chain of folders below parentId, e.g. ["_Originals", "Birds", "דוכיפת"]. */
export async function ensureFolderPath(parentId: string, names: string[]): Promise<string> {
  let current = parentId
  for (const name of names) current = (await folderNamed(name, current)).id
  return current
}

/** Creates a media file in a folder, with its real dates (resumable upload above 5 MB). */
export async function createMediaFile(
  blob: Blob,
  metadata: {
    name: string
    parents: string[]
    mimeType: string
    createdTime?: string
    modifiedTime?: string
    appProperties?: Record<string, string>
  },
  onProgress?: (p: number) => void,
  signal?: AbortSignal,
): Promise<DriveFile> {
  metadata = withPublicProps(metadata)
  const query = `supportsAllDrives=true&fields=${encodeURIComponent(FILE_FIELDS)}`
  if (blob.size <= MULTIPART_MAX) {
    const { body, boundary } = multipartBody(metadata, blob, metadata.mimeType)
    const res = await request(`${UPLOAD}/files?uploadType=multipart&${query}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }, signal)
    onProgress?.(1)
    return mergeProps(await res.json())
  }
  const init = await request(`${UPLOAD}/files?uploadType=resumable&${query}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': metadata.mimeType,
      'X-Upload-Content-Length': String(blob.size),
    },
    body: JSON.stringify(metadata),
  }, signal)
  const location = init.headers.get('Location')
  if (!location) throw new Error('Drive did not return an upload address')
  return mergeProps(JSON.parse(await putWithProgress(location, blob, onProgress, signal)) as DriveFile)
}

/** Sets the file's notes, private and public (null removes one); its content is not touched. */
export async function setAppProperties(id: string, appProperties: Record<string, string | null>): Promise<void> {
  await request(`${API}/files/${id}?supportsAllDrives=true&fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withPublicProps({ appProperties })),
  })
}

/** Writes only the public copies of the file's notes (the private ones are already there). */
export async function setPublicProperties(id: string, properties: Record<string, string>): Promise<void> {
  await request(`${API}/files/${id}?supportsAllDrives=true&fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ properties }),
  })
}

/** Permanent deletion, only for MyMedia's own data files and after the user confirmed. */
export async function deleteFilePermanently(id: string): Promise<void> {
  await request(`${API}/files/${id}?supportsAllDrives=true`, { method: 'DELETE' })
}

// ---- Read-only sharing of the library ----------------------------------------

export interface Permission {
  id: string
  type: string
  role: string
  emailAddress?: string
  displayName?: string
  /** Offered the ownership, not accepted yet. */
  pendingOwner?: boolean
}

/** Who has access to a file or folder (set on it, not inherited). */
export async function listPermissions(id: string): Promise<Permission[]> {
  const params = new URLSearchParams({ supportsAllDrives: 'true', pageSize: '100', fields: 'permissions(id,type,role,emailAddress,displayName,pendingOwner)' })
  return (await getJson<{ permissions?: Permission[] }>(`${API}/files/${id}/permissions?${params}`)).permissions ?? []
}

/** Lets `email` see a folder and everything in it, without changing anything (Google e-mails them when `notify`). */
export async function shareAsReader(id: string, email: string, notify: boolean, message?: string): Promise<void> {
  const params = new URLSearchParams({ sendNotificationEmail: String(notify), supportsAllDrives: 'true', fields: 'id' })
  if (notify && message) params.set('emailMessage', message)
  await request(`${API}/files/${id}/permissions?${params}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'user', emailAddress: email }),
  })
}

/**
 * The "anyone with the link" permission of a folder: set on it, or only inherited from a folder above
 * (e.g. the whole library shared by a link): an inherited one can only be removed from where it was set.
 */
export async function linkPermission(id: string): Promise<{ id: string; inherited: boolean } | null> {
  const params = new URLSearchParams({ supportsAllDrives: 'true', pageSize: '100', fields: 'permissions(id,type,permissionDetails(inherited))' })
  const r = await getJson<{ permissions?: (Permission & { permissionDetails?: { inherited?: boolean }[] })[] }>(`${API}/files/${id}/permissions?${params}`)
  const p = r.permissions?.find((x) => x.type === 'anyone')
  if (!p) return null
  const details = p.permissionDetails ?? []
  return { id: p.id, inherited: details.length > 0 && details.every((d) => d.inherited) }
}

/** Anyone with the link sees the folder and everything in it, without signing in (not found by Google's search). */
export async function shareWithLink(id: string): Promise<void> {
  await request(`${API}/files/${id}/permissions?supportsAllDrives=true&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'anyone', allowFileDiscovery: false }),
  })
}

/**
 * Google refuses to take a permission off a folder holding files this app did not create (MyMedia Free sees
 * only its own files): it would come off them too. Only Google Drive itself can do it.
 */
export class NotAllChildrenError extends Error {
  readonly fileId: string
  constructor(fileId: string, message: string) {
    super(message)
    this.fileId = fileId
  }
}

export async function removePermission(id: string, permissionId: string): Promise<void> {
  try {
    await request(`${API}/files/${id}/permissions/${permissionId}?supportsAllDrives=true`, { method: 'DELETE' })
  } catch (e) {
    if (/write access to all of the children/i.test((e as Error).message)) throw new NotAllChildrenError(id, (e as Error).message)
    throw e
  }
}

// ---- Ownership transfer between two personal accounts ------------------------
// The owner offers the file (writer + pendingOwner); the new owner accepts by
// making their own permission "owner". Drive keeps the same file id.

/** Id of the signed-in user in permissions (the same on every file). */
export async function myPermissionId(): Promise<string> {
  const r = await getJson<{ user: { permissionId: string } }>(`${API}/about?fields=user(permissionId)`)
  return r.user.permissionId
}

/**
 * Offers the ownership of a file or folder to `email` (they must accept).
 * When they already have access (e.g. shared by hand), creating the permission
 * again does not make it an offer: the permission is then updated as well.
 */
export async function offerOwnership(id: string, email: string, notify: boolean, message?: string): Promise<void> {
  const create = async (withEmail: boolean) => {
    const params = new URLSearchParams({ sendNotificationEmail: String(withEmail), supportsAllDrives: 'true', fields: 'id,pendingOwner' })
    if (withEmail && message) params.set('emailMessage', message)
    const res = await request(`${API}/files/${id}/permissions?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'writer', type: 'user', emailAddress: email, pendingOwner: true }),
    })
    return (await res.json()) as { id: string; pendingOwner?: boolean }
  }
  let perm: { id: string; pendingOwner?: boolean }
  try {
    perm = await create(notify)
  } catch (e) {
    // Drive may insist on the e-mail for an ownership offer.
    if (!notify && e instanceof DriveError && e.status === 400) perm = await create(true)
    else throw e
  }
  if (perm.pendingOwner) return
  const params = new URLSearchParams({ supportsAllDrives: 'true', fields: 'id,pendingOwner' })
  const res = await request(`${API}/files/${id}/permissions/${perm.id}?${params}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'writer', pendingOwner: true }),
  })
  const updated = (await res.json()) as { pendingOwner?: boolean }
  if (!updated.pendingOwner) throw new Error('Google did not record the ownership offer (pending owner)')
}

/** Accepts the ownership offered on a file (the signed-in user becomes owner). */
export async function acceptOwnership(id: string, permissionId: string): Promise<void> {
  const params = new URLSearchParams({ transferOwnership: 'true', supportsAllDrives: 'true', fields: 'id' })
  await request(`${API}/files/${id}/permissions/${permissionId}?${params}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'owner' }),
  })
}

/** Puts a file in a folder, leaving the parents it had (seen or not). */
export async function moveInto(id: string, toFolderId: string): Promise<void> {
  const cur = await getFile(id, 'id,parents')
  const params = new URLSearchParams({ addParents: toFolderId, supportsAllDrives: 'true', fields: 'id,parents' })
  const old = (cur.parents ?? []).filter((p) => p !== toFolderId)
  const patch = (p: URLSearchParams) =>
    request(`${API}/files/${id}?${p}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  if (!old.length) return void (await patch(params))
  try {
    await patch(new URLSearchParams({ ...Object.fromEntries(params), removeParents: old.join(',') }))
  } catch (e) {
    // The old parent belongs to the other account: only add the new one.
    if (e instanceof DriveError && e.status === 403) await patch(params)
    else throw e
  }
}
