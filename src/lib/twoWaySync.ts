// "Sync": what is only on the disk, only in MyMedia, or was erased on one of the two sides since. What is new is
// copied without a question; what was erased on one side is only listed, for the user to say (ui/SyncDialog).
// Pure, tested.

import { isAlbumOf, keysOf as allKeys, type SyncMedia } from './diskSync'
import { albumOf, type WalkedFile } from './importPlan'
import { folderChain, subtreeIds, type FolderNode } from './tree'

export type TwoWayMedia = SyncMedia & { type: WalkedFile['type'] }

/** A file removed from MyMedia (its infos stay 90 days). */
export interface RemovedMedia {
  name: string
  importedPath?: string
  /** Its size on the disk, when it had been compressed. */
  originalSize?: number
}

export interface TwoWayInput {
  disk: WalkedFile[]
  media: TwoWayMedia[]
  removed: RemovedMedia[]
  /** Files that were on both sides at the last sync of this folder (their syncKey). */
  seen: ReadonlySet<string>
  diskName: string
  diskPath: string
}

export interface TwoWayPlan {
  /** Only on the disk, never seen in MyMedia. */
  newOnDisk: WalkedFile[]
  /** Only in MyMedia, never seen on this disk. */
  newInMedia: TwoWayMedia[]
  /** On the disk, erased in MyMedia. */
  erasedInMedia: WalkedFile[]
  /** In MyMedia, erased on the disk. */
  erasedOnDisk: TwoWayMedia[]
  /** Files of the disk that are in MyMedia. */
  both: number
  /** The same file changed on one side (turned, edited): left as it is on both. */
  changed: number
  /** Those of MyMedia among them. */
  changedIds: string[]
  /** Files of the disk that could not be read. */
  unreadable: number
  /** What to remember as being on both sides. */
  seen: string[]
}

/** A name as the disk may have written it: refused characters replaced, " (2)" added beside another file. */
const base = (name: string) =>
  name
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/( \(\d+\))+$/, '')
    .trim()
    .toLocaleLowerCase()

/** What tells a file is the same on both sides: its name (without extension, nor the number of a copy) and size. */
export const syncKey = (name: string, size: number) => `${base(name)}|${size}`

const parts = (p: string) => p.toLocaleLowerCase().split(/[\\/]+/).filter(Boolean)
/** The keys a media may have on the disk. */
export const syncKeysOf = (m: Pick<SyncMedia, 'name' | 'originalName' | 'size' | 'originalSize'>) => allKeys(m, syncKey)

/** Where an imported file's folder was inside the folder read ("tyoul/a"), or null: not from it. */
function placeIn(importedPath: string | undefined, diskName: string, diskPath: string): string | null {
  if (!importedPath) return null
  const path = parts(importedPath)
  const root = parts(diskPath)
  if (root.length && root.every((d, i) => path[i] === d)) return path.slice(root.length).join('/')
  const k = path.indexOf(diskName.toLocaleLowerCase())
  return k < 0 ? null : path.slice(k + 1).join('/')
}

export function planTwoWay({ disk, media, removed, seen, diskName, diskPath }: TwoWayInput): TwoWayPlan {
  // A file whose size could not be read: nothing is said about it, on either side.
  const readable = disk.filter((f) => f.size > 0)
  const unread = new Set(disk.filter((f) => f.size <= 0).map((f) => base(f.name)))
  const onDisk = new Set(readable.map((f) => syncKey(f.name, f.size)))
  const inMedia = new Set(media.flatMap(syncKeysOf))

  let diskOnly = readable.filter((f) => !inMedia.has(syncKey(f.name, f.size)))
  let mediaOnly = media.filter((m) => !syncKeysOf(m).some((k) => onDisk.has(k)) && !unread.has(base(m.originalName ?? m.name)))
  const both = readable.length - diskOnly.length

  // Left on each side with the same name and the same folder of origin: one file, changed since.
  const places = new Map<string, TwoWayMedia[]>()
  const key = (place: string, name: string) => `${place}|${base(name)}`
  for (const m of mediaOnly) {
    const place = placeIn(m.importedPath, diskName, diskPath)
    if (place === null) continue
    const k = `${m.type}|${key(place, m.originalName ?? m.name)}`
    ;(places.get(k) ?? places.set(k, []).get(k)!).push(m)
  }
  /** The file's folder and those above it (an import keeps the album's folder, not the ones below). */
  const above = (f: WalkedFile) => {
    const dirs = f.dirs.map((d) => d.toLocaleLowerCase())
    return Array.from({ length: dirs.length + 1 }, (_, i) => key(dirs.slice(0, dirs.length - i).join('/'), f.name))
  }
  const paired = new Set<string>()
  const changedFiles = new Set<WalkedFile>()
  for (const f of diskOnly)
    for (const k of above(f)) {
      const m = places.get(`${f.type}|${k}`)?.shift()
      if (!m) continue
      paired.add(m.id)
      changedFiles.add(f)
      break
    }
  diskOnly = diskOnly.filter((f) => !changedFiles.has(f))
  mediaOnly = mediaOnly.filter((m) => !paired.has(m.id))

  const gone = new Map<string, RemovedMedia[]>()
  for (const r of removed) {
    const place = placeIn(r.importedPath, diskName, diskPath)
    if (place === null) continue
    const k = key(place, r.name)
    ;(gone.get(k) ?? gone.set(k, []).get(k)!).push(r)
  }
  const wasErased = (f: WalkedFile) =>
    seen.has(syncKey(f.name, f.size)) || above(f).some((k) => gone.get(k)?.some((r) => !r.originalSize || r.originalSize === f.size))

  const erasedInMedia: WalkedFile[] = []
  const newOnDisk: WalkedFile[] = []
  for (const f of diskOnly) (wasErased(f) ? erasedInMedia : newOnDisk).push(f)
  const erasedOnDisk: TwoWayMedia[] = []
  const newInMedia: TwoWayMedia[] = []
  for (const m of mediaOnly) {
    const was = syncKeysOf(m).some((k) => seen.has(k)) || placeIn(m.importedPath, diskName, diskPath) !== null
    ;(was ? erasedOnDisk : newInMedia).push(m)
  }
  // Those erased on one side only are still remembered: asked again next time, never taken for new.
  const still = [...seen].filter((k) => onDisk.has(k) || inMedia.has(k))
  return {
    newOnDisk,
    newInMedia,
    erasedInMedia,
    erasedOnDisk,
    both,
    changed: changedFiles.size,
    changedIds: [...paired],
    unreadable: disk.length - readable.length,
    seen: [...new Set([...still, ...[...onDisk].filter((k) => inMedia.has(k)), ...erasedInMedia.map((f) => syncKey(f.name, f.size))])],
  }
}

/** An album's folder on the disk that has this name, else null. */
function diskFolderOf(album: string, category: string | null, albums: DiskAlbum[]): string[] | null {
  const found = albums.filter((a) => isAlbumOf(album, a.name))
  const own = found.find((a) => a.category && a.category === category)
  return (own ?? found.find((a) => !a.category))?.dir ?? null
}

export interface DiskAlbum {
  name: string
  dir: string[]
  /** Its category, when its folder is in the category's one on the disk ("Voyages/Paris"). */
  category?: string
  /** Its folder in MyMedia, when already known. */
  folderId?: string
}

/** The folder chosen on the disk is itself an album of MyMedia, or a category (its albums are in it). */
export type WholeFolder = { album: DiskAlbum } | { category: string; folderId: string }

/**
 * The album of a file of the disk (the rules of the import), and, when the disk is laid out like MyMedia
 * ("Voyages/Paris", as a sync to the disk writes it), without taking the category for the album.
 */
export function diskAlbums(
  disk: Pick<WalkedFile, 'dirs'>[],
  folders: ReadonlyMap<string, FolderNode>,
  rootId: string,
  /** The folder chosen is itself this album's. */
  whole?: WholeFolder | null,
): (dirs: string[]) => DiskAlbum | null {
  if (whole && 'album' in whole) return () => whole.album
  if (whole)
    return (dirs) => {
      const a = albumOf(dirs)
      return a ? { ...a, category: whole.category } : { name: whole.category, dir: [], folderId: whole.folderId }
    }
  const lower = (s: string) => s.trim().toLocaleLowerCase()
  const byName = new Map([...folders.values()].filter((f) => f.parentId === rootId).map((f) => [lower(f.name), f]))
  const children = new Map<string, string[]>()
  for (const f of folders.values()) (children.get(f.parentId) ?? children.set(f.parentId, []).get(f.parentId)!).push(f.name)
  const categories = new Map<string, string>()
  const checked = new Set<string>()
  for (const { dirs } of disk) {
    if (dirs.length < 2) continue
    const k = `${dirs[0]}/${dirs[1]}`
    if (checked.has(k)) continue
    checked.add(k)
    const c = byName.get(lower(dirs[0]))
    if (c && children.get(c.id)?.some((n) => isAlbumOf(n, dirs[1]))) categories.set(dirs[0], c.name)
  }
  return (dirs) => {
    const category = dirs.length > 1 ? categories.get(dirs[0]) : undefined
    if (!category) return albumOf(dirs)
    const a = albumOf(dirs.slice(1))
    return a ? { name: a.name, dir: [dirs[0], ...a.dir], category } : albumOf(dirs)
  }
}

/** Where each media goes on the disk: its album's folder when the disk has it, else "category/album". */
export function diskPlaces(
  media: Pick<TwoWayMedia, 'id' | 'folderId'>[],
  disk: Pick<WalkedFile, 'dirs'>[],
  folders: ReadonlyMap<string, FolderNode>,
  rootId: string,
  whole?: WholeFolder | null,
): Map<string, string[]> {
  const at = diskAlbums(disk, folders, rootId, whole)
  const known = new Map<string, DiskAlbum>(whole && 'album' in whole ? [['', whole.album]] : [])
  for (const { dirs } of disk) {
    const a = at(dirs)
    if (a) known.set(a.dir.join('/'), a)
  }
  const albums = [...known.values()]
  const cache = new Map<string, string[]>()
  const out = new Map<string, string[]>()
  for (const m of media) {
    let dir = cache.get(m.folderId)
    if (!dir) {
      const names = (folderChain(m.folderId, folders, rootId) ?? []).map((f) => f.name)
      const k = names.length > 1 ? 1 : 0
      const there = names.length ? diskFolderOf(names[k], k ? names[0] : null, albums) : null
      // In the category's own folder, its name is not repeated.
      const own = whole && 'category' in whole && names[0] === whole.category
      dir = own && !k ? [] : there ? [...there, ...names.slice(k + 1)] : own ? names.slice(1) : names
      cache.set(m.folderId, dir)
    }
    out.set(m.id, dir)
  }
  return out
}

/** The album of MyMedia a folder of the disk goes to, in the category the disk gives when it gives one. */
export function findAlbum(a: DiskAlbum | Pick<DiskAlbum, 'name' | 'category' | 'folderId'>, folders: ReadonlyMap<string, FolderNode>, rootId: string): FolderNode | null {
  if (a.folderId) return folders.get(a.folderId) ?? null
  let top: FolderNode | null = null
  for (const f of folders.values()) {
    if (!isAlbumOf(f.name, a.name)) continue
    const chain = folderChain(f.id, folders, rootId)
    if (chain?.length === 2 && (!a.category || chain[0].name === a.category)) return f
    // A folder of the disk named like a category: its photos go into it, its folders become its albums.
    if (chain?.length === 1 && !a.category) top = f
  }
  return top
}

/** One file that is on one side only. */
export type DiffItem = { key: string; name: string; size: number; erased: boolean } & ({ side: 'disk'; file: WalkedFile } | { side: 'media'; media: TwoWayMedia })

/** A folder of the disk and its album, face to face, with what differs. */
export interface DiffGroup {
  key: string
  dir: string[]
  /** The folder is on the disk already. */
  onDisk: boolean
  /** Its album (null: a file of the disk outside any album folder, or an album to make: `album`). */
  folderId: string | null
  album: DiskAlbum | null
  /** Folders below the album. */
  sub: string[]
  items: DiffItem[]
}

/** The differences, folder by folder: each folder of the disk beside its album. */
export function diffGroups(plan: TwoWayPlan, disk: WalkedFile[], folders: ReadonlyMap<string, FolderNode>, rootId: string, whole?: WholeFolder | null): DiffGroup[] {
  const keyOf = (dir: string[]) => dir.join('/').toLocaleLowerCase()
  const there = new Set(disk.flatMap((f) => f.dirs.map((_, i) => keyOf(f.dirs.slice(0, i + 1)))))
  const groups = new Map<string, DiffGroup>()
  const albumAt = diskAlbums(disk, folders, rootId, whole)
  const addDisk = (file: WalkedFile, erased: boolean) => {
    const key = keyOf(file.dirs)
    let g = groups.get(key)
    if (!g) {
      const album = albumAt(file.dirs)
      g = { key, dir: file.dirs, onDisk: true, album, folderId: album && (findAlbum(album, folders, rootId)?.id ?? null), sub: album ? file.dirs.slice(album.dir.length) : [], items: [] }
      groups.set(key, g)
    }
    g.items.push({ key: `d:${[...file.dirs, file.name].join('/')}`, side: 'disk', name: file.name, size: file.size, erased, file })
  }
  for (const f of plan.newOnDisk) addDisk(f, false)
  for (const f of plan.erasedInMedia) addDisk(f, true)
  const media = [...plan.newInMedia.map((m) => ({ m, erased: false })), ...plan.erasedOnDisk.map((m) => ({ m, erased: true }))]
  const places = diskPlaces(media.map((x) => x.m), disk, folders, rootId, whole)
  for (const { m, erased } of media) {
    const dir = places.get(m.id)!
    const key = keyOf(dir)
    let g = groups.get(key)
    if (!g) {
      g = { key, dir, onDisk: !dir.length || there.has(key), album: null, folderId: m.folderId, sub: [], items: [] }
      groups.set(key, g)
    }
    g.items.push({ key: `m:${m.id}`, side: 'media', name: m.name, size: m.size, erased, media: m })
  }
  const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  for (const g of groups.values()) g.items.sort((a, b) => order.compare(a.name, b.name))
  return [...groups.values()].sort((a, b) => order.compare(a.dir.join('/'), b.dir.join('/')))
}

/** The folder chosen on the disk is itself the album shown in MyMedia ("Paris" chosen, in "Voyages / Paris"), or its category; else null. */
export function wholeFolder(scopeId: string | null, diskName: string, folders: ReadonlyMap<string, FolderNode>, rootId: string): WholeFolder | null {
  const chain = scopeId ? folderChain(scopeId, folders, rootId) : null
  if (!chain?.length) return null
  if (chain.length > 1 && isAlbumOf(chain[1].name, diskName)) return { album: { name: chain[1].name, dir: [], category: chain[0].name, folderId: chain[1].id } }
  if (!isAlbumOf(chain[0].name, diskName)) return null
  const holdsAlbums = [...folders.values()].some((f) => f.parentId === chain[0].id)
  return holdsAlbums ? { category: chain[0].name, folderId: chain[0].id } : { album: { name: chain[0].name, dir: [], folderId: chain[0].id } }
}

/** Whether a folder of the disk is the category or album shown (or in it). */
function inScope(scopeId: string, folders: ReadonlyMap<string, FolderNode>, rootId: string) {
  const inside = subtreeIds(scopeId, folders.values())
  const chain = folderChain(scopeId, folders, rootId) ?? []
  const below = chain.slice(2).map((f) => f.name.toLocaleLowerCase())
  return (folderId: string | null, sub: string[]) =>
    !!folderId && (inside.has(folderId) || (below.length > 0 && folderId === chain[1].id && below.every((n, i) => sub[i]?.toLocaleLowerCase() === n)))
}

/**
 * Where the category or album shown is in the folder chosen (its folders, [] when it is the folder itself or when
 * a category's albums are here and there in it), or null: nowhere.
 */
export function equivalentDir(scopeId: string, dirs: string[][], folders: ReadonlyMap<string, FolderNode>, rootId: string, whole: WholeFolder | null): string[] | null {
  const chain = folderChain(scopeId, folders, rootId) ?? []
  if (whole && (chain.length === 1 || 'album' in whole) && chain.length <= 2) return []
  const at = diskAlbums(dirs.map((d) => ({ dirs: d })), folders, rootId, whole)
  const within = inScope(scopeId, folders, rootId)
  let found = false
  for (const d of dirs) {
    const a = at(d)
    if (!a || !within(findAlbum(a, folders, rootId)?.id ?? null, d.slice(a.dir.length))) continue
    found = true
    if (chain.length > 1) return d.slice(0, a.dir.length + chain.length - 2)
    if (a.category && !whole) return a.dir.slice(0, 1)
    if (isAlbumOf(chain[0].name, a.name)) return a.dir
  }
  return found ? [] : null
}

/** Only the differences of one category or album of MyMedia (and what is below it), and of its folders of the disk. */
export function scopedGroups(
  groups: DiffGroup[],
  scopeId: string,
  folders: ReadonlyMap<string, FolderNode>,
  rootId: string,
  /** The category a new album of the disk would go to. */
  categoryOf: (a: DiskAlbum) => string | null,
): DiffGroup[] {
  const inside = subtreeIds(scopeId, folders.values())
  const chain = folderChain(scopeId, folders, rootId) ?? []
  const within = inScope(scopeId, folders, rootId)
  const diskSide = (g: DiffGroup) => {
    if (!g.album) return false
    if (g.folderId) return within(g.folderId, g.sub)
    return chain.length === 1 && categoryOf(g.album)?.toLocaleLowerCase() === chain[0].name.toLocaleLowerCase()
  }
  return groups
    .map((g) => {
      const disk = diskSide(g)
      return { ...g, items: g.items.filter((i) => (i.side === 'media' ? inside.has(i.media.folderId) : disk)) }
    })
    .filter((g) => g.items.length)
}
