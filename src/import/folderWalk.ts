// "Tree suggestion": the folder chosen is walked by MyMedia itself (Chrome / Edge on a computer): the names of
// its folders and sub-folders, and the names and sizes of the photos and videos in them, nothing opened. The
// files are only read if the user then imports them. The folder's access can be kept on this device, so an
// import followed album by album goes on another day.
import { mediaTypeOf } from '../lib/media'
import type { WalkedFile } from '../lib/importPlan'
import { TRASH_DIR } from '../lib/diskClean'

interface FsHandle {
  kind: 'file' | 'directory'
  name: string
}
interface FsFile extends FsHandle {
  kind: 'file'
  getFile(): Promise<File>
  createWritable?(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>
  /** Moved into another folder (the file keeps its date): recent Chrome / Edge. */
  move?(dir: FsDir, name?: string): Promise<void>
}
export interface FsDir extends FsHandle {
  kind: 'directory'
  values(): AsyncIterable<FsFile | FsDir>
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<FsDir>
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FsFile>
  removeEntry(name: string, o?: { recursive?: boolean }): Promise<void>
  queryPermission?(o: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(o: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  isSameEntry?(other: FsDir): Promise<boolean>
}

export interface WalkedFolder {
  name: string
  /** The folder itself, to read its files at import (and keep for later). */
  handle: FsDir
  /** Every folder below it, as paths ("anniv papa", "EinGuedi2015/873NIKON"). */
  dirs: string[][]
  /** Its photos and videos: folders, name, size, type. */
  files: WalkedFile[]
}

/** Folders a disk or a system puts everywhere, not photos. */
const SKIPPED = /^(\.|\$RECYCLE\.BIN$|System Volume Information$|@eaDir$|__MACOSX$|MyMedia - à effacer$)/i

export function canWalkFolders(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window && !/Android|iPhone|iPad/i.test(navigator.userAgent)
}

/** The window to choose a folder, then its whole tree read (names and sizes only); null when the window is closed. */
export async function pickAndWalk(onCount: (dirs: number, files: number) => void): Promise<WalkedFolder | null> {
  let root: FsDir
  try {
    root = await (window as unknown as { showDirectoryPicker(o?: { mode?: 'read'; id?: string }): Promise<FsDir> }).showDirectoryPicker({ mode: 'read', id: 'mymedia-tree' })
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null
    throw e
  }
  return walkFolder(root, onCount)
}

/** A folder's whole tree read (names and sizes only): a folder just chosen, or the one kept from another day. */
export async function walkFolder(root: FsDir, onCount: (dirs: number, files: number) => void): Promise<WalkedFolder> {
  const out: WalkedFolder = { name: root.name, handle: root, dirs: [], files: [] }
  let last = 0
  const walk = async (dir: FsDir, path: string[]) => {
    for await (const h of dir.values()) {
      if (SKIPPED.test(h.name)) continue
      if (h.kind === 'directory') {
        out.dirs.push([...path, h.name])
        await walk(h, [...path, h.name])
      } else {
        const type = mediaTypeOf('', h.name)
        // The size only: the file is not read.
        if (type) {
          const file = await h.getFile().catch(() => null)
          out.files.push({ dirs: path, name: h.name, size: file?.size ?? 0, modified: file?.lastModified, type })
        }
      }
      if (Date.now() - last > 150) {
        last = Date.now()
        onCount(out.dirs.length, out.files.length)
      }
    }
  }
  await walk(root, [])
  onCount(out.dirs.length, out.files.length)
  return out
}

/** The access to a folder kept from another day: asked again (Chrome shows "Allow?") if needed. */
export async function canRead(root: FsDir): Promise<boolean> {
  if ((await root.queryPermission?.({ mode: 'read' })) === 'granted') return true
  return (await root.requestPermission?.({ mode: 'read' })) === 'granted'
}

/**
 * The right to change the folder (Chrome asks "Allow editing?"), for "Disk duplicates": asked from a click,
 * before anything else is awaited (Chrome refuses the question otherwise).
 */
export function canWrite(root: FsDir): Promise<boolean> {
  return (root.requestPermission?.({ mode: 'readwrite' }) ?? Promise.resolve('denied' as PermissionState)).then((p) => p === 'granted')
}

async function dirAt(root: FsDir, dirs: string[]): Promise<FsDir> {
  let dir = root
  for (const name of dirs) dir = await dir.getDirectoryHandle(name)
  return dir
}

/** A file of the folder read, by its place in it (to compare its content). */
export async function fileAt(root: FsDir, dirs: string[], name: string): Promise<File> {
  return (await (await dirAt(root, dirs)).getFileHandle(name)).getFile()
}

/** A file of the folder read deleted from the disk, for good (a web page cannot put it in the Recycle Bin). */
export async function removeAt(root: FsDir, dirs: string[], name: string): Promise<void> {
  await (await dirAt(root, dirs)).removeEntry(name)
}

/**
 * A file of the folder read put aside in its trash folder (same sub-folders): moved there when the browser can
 * (instant, the file keeps its date), else copied there (dated today) and removed from its place. Another file
 * of the same name already there is kept: this one gets a number.
 */
export async function putAside(root: FsDir, f: Pick<WalkedFile, 'dirs' | 'name'>): Promise<void> {
  let dir = await root.getDirectoryHandle(TRASH_DIR, { create: true })
  for (const d of f.dirs) dir = await dir.getDirectoryHandle(d, { create: true })
  const handle = await (await dirAt(root, f.dirs)).getFileHandle(f.name)
  let name = f.name
  for (let n = 2; await holds(dir, name); n++) name = f.name.replace(/(\.[^.]*)?$/, (ext) => ` (${n})${ext}`)
  if (handle.move) {
    try {
      await handle.move(dir, name)
      return
    } catch (e) {
      console.warn('[MyMedia] file not moved, copied instead', f.name, e)
    }
  }
  const source = await handle.getFile()
  const target = await dir.getFileHandle(name, { create: true })
  if (!target.createWritable) throw new Error('no write')
  const out = await target.createWritable()
  await out.write(source)
  await out.close()
  if ((await target.getFile()).size !== source.size) throw new Error('copy incomplete')
  await removeAt(root, f.dirs, f.name)
}

const holds = (dir: FsDir, name: string) =>
  dir.getFileHandle(name).then(
    () => true,
    (e: Error) => {
      if (e.name === 'NotFoundError') return false
      throw e
    },
  )

/**
 * The photos and videos below some folders of `root`, as files to import, each knowing its folder from
 * `top` down ("anniv papa/sub/a.jpg"), like a folder chosen for an import.
 */
const DISK_DIR = 'mymediaDiskDir'
/** The folder of the disk (from the folder read) a file of `filesBelow` comes from: its album's folder there. */
export function diskDirOf(file: File): string[] | undefined {
  return (file as File & { [DISK_DIR]?: string[] })[DISK_DIR]
}

export async function filesBelow(root: FsDir, dirs: string[][], top: string, onCount: (n: number) => void): Promise<File[]> {
  const files: File[] = []
  let from: string[] = []
  const walk = async (dir: FsDir, rel: string[]) => {
    for await (const h of dir.values()) {
      if (SKIPPED.test(h.name)) continue
      if (h.kind === 'directory') await walk(h, [...rel, h.name])
      else if (mediaTypeOf('', h.name)) {
        const file = await h.getFile()
        Object.defineProperty(file, 'webkitRelativePath', { value: [top, ...rel, h.name].join('/') })
        Object.defineProperty(file, DISK_DIR, { value: from })
        files.push(file)
        if (files.length % 100 === 0) onCount(files.length)
      }
    }
  }
  for (const path of dirs) {
    let dir = root
    for (const name of path) dir = await dir.getDirectoryHandle(name)
    from = path
    await walk(dir, [])
  }
  onCount(files.length)
  return files
}
