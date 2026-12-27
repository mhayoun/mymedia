// "Sync" (top bar, Chrome / Edge on a computer): the disk on one side, MyMedia on the other, folder beside
// album, only what differs shown. The files ticked are copied either way; those erased on one side can be
// erased on the other, after a confirmation. Nothing is deleted for good: Drive's trash, or a folder of the
// disk the user empties. What was done is then listed, file by file.

import { ArrowLeft, ArrowRight, Check, ChevronDown, FolderOpen, FolderPlus, HardDrive, Library as LibraryIcon, Loader2, RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { auth } from '../auth/google'
import { db, type MediaRecord } from '../db/db'
import { folderNamed } from '../drive/api'
import { useFormat } from '../i18n/format'
import { libraryItems, recordBackups, saveItem } from '../import/diskBackup'
import { canRead, canWrite, fileAt, putAside, walkFolder, type FsDir, type WalkedFolder } from '../import/folderWalk'
import { analyze, cancelImport, runImport } from '../import/importer'
import { recordImport, useImportTrack, type ImportTrack } from '../import/importTrack'
import { mostYear, yearFirst } from '../lib/albumYear'
import { albumPath } from '../lib/cameraFolders'
import { TRASH_DIR } from '../lib/diskClean'
import { planDiskSync } from '../lib/diskSync'
import { planAlbums, type WalkedFile } from '../lib/importPlan'
import { folderChain, subtreeIds, type FolderNode } from '../lib/tree'
import { diffGroups, diskAlbums, diskPlaces, findAlbum, planTwoWay, scopedGroups, syncKey, syncKeysOf, equivalentDir, wholeFolder, type DiffGroup, type DiffItem, type WholeFolder, type TwoWayMedia, type TwoWayPlan } from '../lib/twoWaySync'
import { useApp } from '../store'
import { holdAutoSync, syncNow } from '../sync/engine'
import { trashMedia } from '../sync/media'
import { useCategoryProposal } from './CategoryProposal'
import { Modal } from './Dialog'
import { DiskSyncDialog } from './DiskSyncDialog'
import { useLibraryContext } from './libraryContext'
import { diskRootPath } from './ImportDialog'
import { joinPath } from '../lib/importSource'
import { savedYearFirst } from './TreeSuggestDialog'

type Side = 'media' | 'disk'

interface Compared {
  walked: WalkedFolder
  plan: TwoWayPlan
  groups: DiffGroup[]
  media: TwoWayMedia[]
  /** The folder chosen is itself the album or category shown. */
  whole: WholeFolder | null
  /** Where the album or category shown is in the folder chosen (null: nowhere). */
  equivalent: string[] | null
  records: Map<string, MediaRecord>
  folders: Map<string, FolderNode>
  /** Albums renamed and photos placed otherwise on the disk. */
  tidy: number
}

/** A file, and where it was put or erased. */
interface Listed {
  name: string
  where: string
}

interface Outcome {
  copied: Listed[]
  /** Dealt with (keys of the differences): no longer shown. */
  handled: string[]
  already: number
  /** Files outside any album (at the top of the folder, or in a camera folder only). */
  loose: Listed[]
  errors: string[]
}

/** The files on both sides at the last sync, by folder of the disk. */
const SEEN_KEY = 'diskSyncSeen'
interface Seen {
  handle: FsDir
  /** The albums and categories compared with this folder ('' : everything): proposed again for them only. */
  scopes?: string[]
  /** The same, as 1.0.193 kept it. */
  albumId?: string
  keys: string[]
}
async function readSeen(root: FsDir): Promise<{ all: Seen[]; mine: Set<string>; scopes: string[] }> {
  const all = (await db().getKv<Seen[]>(SEEN_KEY)) ?? []
  for (const s of all) if (await s.handle.isSameEntry?.(root).catch(() => false)) return { all: all.filter((x) => x !== s), mine: new Set(s.keys), scopes: scopesOf(s) }
  return { all, mine: new Set(), scopes: [] }
}
const scopesOf = (s: Seen) => s.scopes ?? [s.albumId ?? '']
/** `scope`: the album or category this folder is now the one of (undefined: not said). */
async function saveSeen(root: FsDir, keys: Iterable<string>, scope?: string) {
  const { all, scopes } = await readSeen(root)
  const others = scope === undefined ? all : all.map((s) => ({ ...s, scopes: scopesOf(s).filter((x) => x !== scope) }))
  await db().setKv(SEEN_KEY, [{ handle: root, keys: [...new Set(keys)], scopes: [...new Set([...scopes, ...(scope === undefined ? [] : [scope])])] }, ...others].slice(0, 60))
}

/** The folder of the disk to begin with. `sure`: it is the one of this album; else it is only tried. */
interface First {
  dir: FsDir | null
  sure: boolean
}
async function firstFolder(scopeId: string | null, tracked: FsDir | null): Promise<First> {
  const all = (await db().getKv<Seen[]>(SEEN_KEY)) ?? []
  const of = (id: string) => all.find((s) => scopesOf(s).includes(id))?.handle
  const general = of('') ?? tracked
  if (!scopeId) return { dir: general, sure: true }
  const own = of(scopeId)
  if (own) return { dir: own, sure: true }
  // The folder of its category, else the one everything was compared with: only if the album is in it.
  const folders = new Map((await db().folders.toArray()).map((f) => [f.id, f]))
  const above = (folderChain(scopeId, folders, useApp.getState().rootId!) ?? []).slice(0, -1).reverse()
  return { dir: above.map((f) => of(f.id)).find(Boolean) ?? general, sure: false }
}

interface Note {
  text: string
  files: Listed[]
  hints: string[]
  loose: Listed[]
  errors: string[]
}

const sizeOf = (list: { size: number }[]) => list.reduce((n, f) => n + f.size, 0)
const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0

export function SyncDialog({ folderId, onClose }: { /** The category or album shown: only it is compared (null: everything). */ folderId: string | null; onClose: () => void }) {
  const track = useImportTrack()
  // The folder of the disk this album was compared with: wait for it.
  const [first, setFirst] = useState<First | null>(null)
  const tracked = track === undefined ? undefined : (track?.handle ?? null)
  useEffect(() => {
    if (tracked === undefined) return
    firstFolder(folderId, tracked).then(setFirst, () => setFirst({ dir: null, sure: false }))
  }, [folderId, tracked])
  if (track === undefined || !first) return null
  return <Sync scopeId={folderId} track={track} first={first} onClose={onClose} />
}

function Sync({ scopeId, track, first, onClose }: { scopeId: string | null; track: ImportTrack | null; first: First; onClose: () => void }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const rootId = useApp((s) => s.rootId)!
  const [root, setRoot] = useState<FsDir | null>(first.sure ? first.dir : null)
  /** The folder chosen, where the album or category shown is not. */
  const [missing, setMissing] = useState<FsDir | null>(null)
  const [step, setStep] = useState<{ label: string; done?: number; total?: number } | null>(null)
  const [data, setData] = useState<Compared | null>(null)
  /** Only the category or album shown, or everything. */
  const [scoped, setScoped] = useState(!!scopeId)
  /** The differences dealt with, those ticked, the folders opened. */
  const [handled, setHandled] = useState<Set<string>>(new Set())
  const [ticks, setTicks] = useState<Set<string>>(new Set())
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState<Side | null>(null)
  /** What was done, the last first. */
  const [notes, setNotes] = useState<Note[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tidying, setTidying] = useState(false)
  const stopped = useRef<AbortController | null>(null)
  const seen = useRef(new Set<string>())

  const albumNames = useMemo(() => (data ? planAlbums(data.walked.files).albums.map((a) => ({ name: a.name, count: a.files })) : []), [data])
  // The categories corrected by hand in "Tree suggestion", for the same folder.
  const proposal = useCategoryProposal(albumNames, track && root?.name === track.rootName ? track.choice : undefined)
  const categoryOf = useRef(proposal.categoryOf)
  categoryOf.current = proposal.categoryOf

  /** `create`: the album or category is not on the disk yet, its folder is to be made in the one chosen. */
  async function pick(create = false) {
    setError(null)
    try {
      const picked = await (window as unknown as { showDirectoryPicker(o: { mode: string; id: string }): Promise<FsDir> }).showDirectoryPicker({ mode: 'read', id: 'mymedia-tree' })
      await start(picked, { create })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(t('errors.generic', { message: (e as Error).message }))
    }
  }

  // The folder of last time is compared at once when Chrome still allows it (else its button asks).
  const auto = useRef(false)
  useEffect(() => {
    const dir = first.dir
    if (!dir || auto.current) return
    auto.current = true
    void Promise.resolve(dir.queryPermission?.({ mode: 'read' })).then((p) => {
      if (p === 'granted') void start(dir, { quiet: !first.sure })
    }, () => undefined)
  })

  /** `quiet`: a folder only tried, never named when the album is not in it. */
  async function start(dir: FsDir, { create = false, quiet = false } = {}) {
    setError(null)
    try {
      if (!(await canRead(dir))) return setError(t('sync2.noAccess', { name: dir.name }))
      setData(null)
      setMissing(null)
      setNotes([])
      setStep({ label: t('sync2.refreshing') })
      // MyMedia as Drive has it now: what another device added or erased is known.
      const before = useApp.getState().lastSyncAt
      await syncNow()
      if (useApp.getState().error || useApp.getState().lastSyncAt === before) throw new Error(t('errors.syncFailed'))
      const walked = await walkFolder(dir, (dirs, files) => setStep({ label: t('treeSuggest.reading', { dirs: fmt.number(dirs), files: fmt.number(files) }) }))
      setStep({ label: t('diskSync.comparing') })
      const c = await compare(walked)
      if (scopeId && scoped && !c.equivalent && !create) {
        setRoot(null)
        setMissing(quiet ? null : dir)
        return setStep(null)
      }
      setRoot(dir)
      await saveSeen(dir, seen.current, scoped && scopeId ? scopeId : '')
      setData(c)
      if (c.whole) setScoped(true)
      setHandled(new Set())
      // Ticked at first: what is new. What was erased on one side is for the user to say.
      setTicks(new Set(c.groups.flatMap((g) => g.items.filter((i) => !i.erased && copiable(g, i)).map((i) => i.key))))
      setOpened(new Set(scopeId || c.groups.length <= 12 ? c.groups.map((g) => g.key) : []))
    } catch (e) {
      setError((e as Error).name === 'NotFoundError' ? t('treeSuggest.notFound', { name: dir.name }) : t('errors.generic', { message: (e as Error).message }))
    }
    setStep(null)
  }

  const pathOnComputer = (name: string) => (diskRootPath(name) === name ? '' : diskRootPath(name))

  async function compare(walked: WalkedFolder): Promise<Compared> {
    const d = db()
    const [records, metas, folderList, last] = await Promise.all([d.media.toArray(), d.meta.toArray(), d.folders.toArray(), readSeen(walked.handle)])
    const meta = new Map(metas.map((m) => [m.id, m]))
    const folders = new Map(folderList.map((f) => [f.id, f]))
    const media: TwoWayMedia[] = records
      // Files without content of their own (a Google document) cannot be on a disk.
      .filter((r) => r.md5 && r.size > 0)
      .map((r) => {
        const imported = meta.get(r.id)?.imported
        const original = Number(r.appProperties?.mymedia_original_size)
        return {
          id: r.id,
          name: r.name,
          originalName: meta.get(r.id)?.originalName,
          size: r.size,
          type: r.type,
          folderId: r.folderId,
          takenAt: r.takenAt,
          imported: !!imported,
          ...(original > 0 ? { originalSize: original } : {}),
          ...(imported?.path ? { importedPath: imported.path } : {}),
        }
      })
    const removed = metas.filter((m) => m.deleted && m.imported?.path).map((m) => ({ name: m.originalName ?? m.name, importedPath: m.imported!.path, originalSize: m.compression?.sizeBefore }))
    const where = { diskName: walked.name, diskPath: pathOnComputer(walked.name) }
    const plan = planTwoWay({ disk: walked.files, media, removed, seen: last.mine, ...where })
    seen.current = new Set(plan.seen)
    const whole = wholeFolder(scopeId, walked.name, folders, rootId)
    const equivalent = scopeId ? equivalentDir(scopeId, walked.dirs, folders, rootId, whole) : null
    await saveSeen(walked.handle, seen.current)
    const order = planDiskSync({ disk: walked.files, media, folders, rootId, ...where, categoryOf: () => null, yearFirst: savedYearFirst() })
    return { walked, plan, media, whole, equivalent, groups: diffGroups(plan, walked.files, folders, rootId, whole), records: new Map(records.map((r) => [r.id, r])), folders, tidy: whole ? 0 : order.moves.length + order.albums.filter((a) => a.renamedFrom).length }
  }

  /** An album as the user knows it ("Voyages / Paris"). */
  const placeOf = (id: string, folders: ReadonlyMap<string, FolderNode>) =>
    (folderChain(id, folders, rootId) ?? []).map((f) => f.name).join(' / ') || useApp.getState().settings.rootName
  const onDisk = (c: Compared, f: WalkedFile): Listed => ({ name: f.name, where: [c.walked.name, ...f.dirs].join(' / ') })
  const inMedia = (c: Compared, m: TwoWayMedia): Listed => ({ name: m.name, where: placeOf(m.folderId, c.folders) })

  /** The files ticked of one side, copied to the other. */
  async function copy(from: Side) {
    if (!data) return
    const c = data
    const list = ticked.filter((i) => i.side === from)
    setError(null)
    auth.renewBefore(Math.max(10, list.length / 10) * 60_000)
    try {
      // Asked from the click, before any other wait (Chrome refuses the question otherwise).
      if (from === 'media' && !(await canWrite(c.walked.handle))) return setError(t('sync2.noAccess', { name: c.walked.name }))
      const r = await (from === 'disk'
        ? toMedia(c, list.flatMap((i) => (i.side === 'disk' ? [i.file] : [])))
        : toDisk(c, list.flatMap((i) => (i.side === 'media' ? [i.media] : []))))
      done(r.handled, {
        text: t(from === 'disk' ? 'sync2.copiedToMedia' : 'sync2.copiedToDisk', { count: r.copied.length }),
        files: r.copied,
        hints: r.already ? [t('sync2.already', { count: r.already })] : [],
        loose: r.loose,
        errors: r.errors,
      })
    } catch (e) {
      setStep(null)
      setError(t('errors.generic', { message: (e as Error).message }))
    }
  }

  function done(keys: string[], note: Note) {
    setHandled((h) => new Set([...h, ...keys]))
    setNotes((n) => [note, ...n])
  }

  /** Files of the disk into MyMedia, each into its album (made if needed). */
  async function toMedia(c: Compared, list: WalkedFile[]): Promise<Outcome> {
    const out: Outcome = { copied: [], handled: [], already: 0, loose: [], errors: [] }
    if (!list.length) return out
    const ctrl = (stopped.current = new AbortController())
    setStopping(false)
    const { walked, folders } = c
    const albumAt = diskAlbums(walked.files, folders, rootId, c.whole)
    const groups = new Map<string, { name: string; dir: string[]; category?: string; files: WalkedFile[] }>()
    for (const f of list) {
      const a = albumAt(f.dirs)
      if (!a) {
        out.loose.push({ name: f.name, where: [walked.name, ...f.dirs].join(' / ') })
        continue
      }
      const k = a.dir.join('/')
      ;(groups.get(k) ?? groups.set(k, { ...a, files: [] }).get(k)!).files.push(f)
    }
    const base = pathOnComputer(walked.name) || walked.name
    const total = list.length - out.loose.length
    let done = 0
    const show = () => setStep({ label: t('sync2.copyingToMedia'), done, total })
    show()
    const childNamed = (parentId: string, name: string) => [...folders.values()].find((f) => f.parentId === parentId && sameName(f.name, name))
    const folderIn = async (parentId: string, name: string) => {
      const there = childNamed(parentId, name)
      if (there) return there.id
      const made = await folderNamed(name, parentId)
      const node = { id: made.id, name: made.name, parentId }
      await db().folders.put(node)
      folders.set(node.id, node)
      return node.id
    }
    /** The album of MyMedia for a folder of the disk, in the category the disk gives when it gives one. */
    const albumFor = async (g: { name: string; category?: string }, dates: string[]) => {
      const found = findAlbum(g, folders, rootId)
      if (found) return found.id
      const category = g.category ?? categoryOf.current(g.name)
      const parent = category ? await folderIn(rootId, category) : rootId
      return folderIn(parent, savedYearFirst() && !g.category ? yearFirst(g.name, mostYear(dates)) : g.name)
    }
    try {
      await holdAutoSync(async () => {
        for (const g of groups.values()) {
          if (ctrl.signal.aborted) break
          try {
            const files: File[] = []
            const of = new Map<File, WalkedFile>()
            for (const f of g.files) {
              try {
                const file = await fileAt(walked.handle, f.dirs, f.name)
                Object.defineProperty(file, 'webkitRelativePath', { value: [...f.dirs.slice(g.dir.length), f.name].join('/') })
                files.push(file)
                of.set(file, f)
              } catch (e) {
                done++
                out.errors.push(`${[...f.dirs, f.name].join('/')}: ${(e as Error).message}`)
              }
            }
            const items = await analyze(files, () => undefined)
            if (ctrl.signal.aborted) break
            const fresh = items.filter((i) => !i.duplicate)
            for (const i of items) if (i.duplicate) out.handled.push(diskKey(of.get(i.file)!))
            // Already in MyMedia, maybe under another name: not remembered as this file (it would seem erased later).
            out.already += items.length - fresh.length
            done += items.length - fresh.length
            show()
            if (!fresh.length) continue
            const albumId = await albumFor(g, fresh.filter((i) => i.dateSource !== 'file').map((i) => i.takenAt))
            const byKey = new Map(fresh.map((i) => [i.key, i]))
            const started = performance.now()
            const r = await runImport(fresh, albumId, { compress: true, keepFolders: true, from: g.dir[g.dir.length - 1] ?? walked.name, path: joinPath(base, g.dir) }, (key, o) => {
              const item = byKey.get(key)
              if (!item || (o.status !== 'done' && o.status !== 'error')) return
              done++
              if (o.status === 'done') {
                out.copied.push({ name: item.file.name, where: [placeOf(albumId, folders), ...item.relDir].join(' / ') })
                out.handled.push(diskKey(of.get(item.file)!))
                mark(of.get(item.file)!)
              } else if (!ctrl.signal.aborted) out.errors.push(`${item.file.name}: ${o.message}`)
              show()
            })
            recordImport(r.before, r.after, performance.now() - started)
          } catch (e) {
            if (!ctrl.signal.aborted) out.errors.push(`${g.name}: ${(e as Error).message}`)
          }
        }
      })
    } finally {
      await saveSeen(walked.handle, seen.current)
      setStep(null)
      void syncNow()
    }
    return out
  }

  const diskKey = (f: WalkedFile) => `d:${[...f.dirs, f.name].join('/')}`
  const mark = (f: { name: string; size: number }) => void seen.current.add(syncKey(f.name, f.size))

  /** Media written on the disk (their originals while Drive has them), each read again there and checked. */
  async function toDisk(c: Compared, list: TwoWayMedia[]): Promise<Outcome> {
    const out: Outcome = { copied: [], handled: [], already: 0, loose: [], errors: [] }
    if (!list.length) return out
    const ctrl = (stopped.current = new AbortController())
    setStopping(false)
    const places = diskPlaces(list, c.walked.files, c.folders, rootId, c.whole)
    const media = new Map(list.map((m) => [m.id, m]))
    const items = libraryItems(list.map((m) => c.records.get(m.id)!).filter(Boolean), c.folders, rootId)
    const checked: { md5: string; path: string }[] = []
    try {
      for (const [n, item] of items.entries()) {
        if (ctrl.signal.aborted) break
        setStep({ label: t('sync2.copyingToDisk'), done: n, total: items.length })
        const r = await saveItem(c.walked.handle, { ...item, dir: places.get(item.id) ?? item.dir }, ctrl.signal)
        if (r.status === 'saved' || r.status === 'already') {
          if (r.status === 'saved') out.copied.push({ name: r.path.split('/').pop()!, where: r.path.split('/').slice(0, -1).join(' / ') })
          else out.already++
          const m = media.get(item.id)!
          out.handled.push(`m:${m.id}`)
          for (const k of syncKeysOf(m)) seen.current.add(k)
          if (r.md5 && !r.current) checked.push({ md5: r.md5, path: r.path })
        } else out.errors.push(`${item.name}: ${r.status === 'mismatch' ? t('myDrive.mismatch') : ((r as { reason?: string }).reason ?? '')}`)
      }
    } catch (e) {
      if (!ctrl.signal.aborted) out.errors.push((e as Error).message)
    } finally {
      await recordBackups(checked)
      await saveSeen(c.walked.handle, seen.current)
      setStep(null)
    }
    return out
  }

  /** Those ticked that were erased on the other side: put aside on the disk, or to Drive's trash. */
  async function erase(side: Side) {
    if (!data) return
    setConfirm(null)
    setError(null)
    if (side === 'disk' && !(await canWrite(data.walked.handle).catch(() => false))) return setError(t('sync2.noAccess', { name: data.walked.name }))
    const list = ticked.filter((i) => i.side === side && i.erased)
    const errors: string[] = []
    const erased: Listed[] = []
    const keys: string[] = []
    for (const [n, i] of list.entries()) {
      setStep({ label: t('sync2.erasing'), done: n, total: list.length })
      try {
        if (i.side === 'disk') {
          await putAside(data.walked.handle, i.file)
          erased.push(onDisk(data, i.file))
        } else {
          await trashMedia(i.media.id)
          erased.push(inMedia(data, i.media))
          for (const k of syncKeysOf(i.media)) seen.current.delete(k)
        }
        seen.current.delete(syncKey(i.name, i.size))
        keys.push(i.key)
      } catch (e) {
        errors.push(`${i.name}: ${(e as Error).message}`)
      }
    }
    await saveSeen(data.walked.handle, seen.current)
    setStep(null)
    done(keys, { text: t(side === 'disk' ? 'sync2.erasedOnDisk' : 'sync2.erasedInMedia', { count: erased.length, name: TRASH_DIR }), files: erased, hints: [], loose: [], errors })
    if (side === 'media') void syncNow()
  }

  const [stopping, setStopping] = useState(false)
  function stop() {
    setStopping(true)
    stopped.current?.abort()
    cancelImport()
  }

  const shown = !data
    ? []
    : scoped && scopeId
      ? scopedGroups(data.groups, scopeId, data.folders, rootId, (a) => a.category ?? proposal.categoryOf(a.name))
      : data.groups
  const groups = useMemo(
    () => shown.map((g) => ({ ...g, items: g.items.filter((i) => !handled.has(i.key)) })).filter((g) => g.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` is made again at each display from these
    [data, handled, scoped, proposal.categoryOf],
  )
  /** Files the same on both sides (of what is compared). */
  const same = useMemo(() => {
    if (!data) return 0
    if (!scoped || !scopeId) return data.plan.both
    const inside = subtreeIds(scopeId, data.folders.values())
    const differs = new Set([...data.plan.newInMedia, ...data.plan.erasedOnDisk].map((m) => m.id).concat(data.plan.changedIds))
    return data.media.filter((m) => inside.has(m.folderId) && !differs.has(m.id)).length
  }, [data, scoped, scopeId])
  const ticked = useMemo(() => groups.flatMap((g) => g.items.filter((i) => ticks.has(i.key))), [groups, ticks])
  const lib = useLibraryContext()
  const scopeName = scopeId && lib ? placeOf(scopeId, data?.folders ?? lib.folders) : ''
  const toCopy = (side: Side) => ticked.filter((i) => i.side === side)
  const toErase = (side: Side) => ticked.filter((i) => i.side === side && i.erased)

  const tick = (items: DiffItem[], on: boolean) =>
    setTicks((cur) => {
      const n = new Set(cur)
      for (const i of items) if (on) n.add(i.key)
      else n.delete(i.key)
      return n
    })
  const open = (key: string) =>
    setOpened((cur) => {
      const n = new Set(cur)
      if (!n.delete(key)) n.add(key)
      return n
    })

  /** The album beside a folder of the disk, or the one its copy will make. */
  const albumLabel = (g: DiffGroup): { text: string; isNew: boolean } => {
    if (g.folderId) return { text: [placeOf(g.folderId, data!.folders), ...albumPath(g.sub)].join(' / '), isNew: false }
    if (!g.album) return { text: g.items.some((i) => i.side === 'media') ? useApp.getState().settings.rootName : '', isNew: false }
    return { text: [g.album.category ?? proposal.categoryOf(g.album.name), g.album.name, ...albumPath(g.sub)].filter(Boolean).join(' / '), isNew: true }
  }

  if (tidying && data)
    return (
      <DiskSyncDialog
        diskName={data.walked.name}
        diskPath={pathOnComputer(data.walked.name)}
        files={data.walked.files}
        categoryOf={proposal.categoryOf}
        yearFirst={savedYearFirst()}
        onImport={() => setTidying(false)}
        onClose={onClose}
      />
    )

  return (
    <Modal wide title={t('sync2.title')} closeButton={!step} onClose={() => !step && !confirm && onClose()}>
      {root && (
        <div className="row sync-folder">
          <span>
            <HardDrive size={16} /> {t('sync2.folder')} <strong><bdi>{[root.name, ...((scoped && data?.equivalent) || [])].join(' / ')}</bdi></strong>
            {scopeId && scoped && (
              <>
                {' ⟷ '}
                <LibraryIcon size={16} /> MyMedia : <strong><bdi>{scopeName}</bdi></strong>
              </>
            )}
          </span>
          {data && scoped && scopeId && !data.equivalent && <span className="tag warn">{t('sync2.willCreate', { name: scopeName, folder: root.name })}</span>}
        </div>
      )}
      {root && (
        <div className="row sync-folder">
          <button className={`btn small ${data ? '' : 'primary'}`} disabled={!!step} onClick={() => void start(root, { create: !!data })}>
            <RefreshCw size={14} /> {t(data ? 'sync2.compareAgain' : 'sync2.compare')}
          </button>
          <button className="btn small" disabled={!!step} onClick={() => void pick()}>
            <FolderOpen size={14} /> {t('sync2.otherFolder')}
          </button>
          {/* The folder chosen is this album's own: the other albums have no place in it. */}
          {scopeId && data && !data.whole && (
            <button className="btn small" disabled={!!step} onClick={() => setScoped((v) => !v)}>
              {scoped ? t('sync2.showAll') : t('sync2.showOnly', { name: scopeName })}
            </button>
          )}
        </div>
      )}
      {!root && !step && (
        <section className="sync-where">
          {scopeId && (
            <p>
              <strong>{t('sync2.where', { name: scopeName })}</strong>
            </p>
          )}
          {missing && <p className="error-text">{t('sync2.notThere', { folder: missing.name, name: scopeName })}</p>}
          <div className="row">
            <button className="btn primary" onClick={() => void pick()}>
              <FolderOpen size={16} /> {t('sync2.chooseFolder')}
            </button>
            {scopeId && (
              <button className="btn" onClick={() => void (missing ? start(missing, { create: true }) : pick(true))}>
                <FolderPlus size={16} /> {missing ? t('sync2.createThere', { folder: missing.name }) : t('sync2.createIn')}
              </button>
            )}
          </div>
        </section>
      )}
      {!data && !step && <p className="hint">{t(scopeId ? 'sync2.whereHint' : 'sync2.intro')}</p>}

      {step && (
        <div className="import-progress" aria-live="polite">
          <strong>
            <Loader2 size={14} className="spin" /> {step.label}
            {step.total !== undefined && ` ${fmt.number(step.done ?? 0)} / ${fmt.number(step.total)}`}
          </strong>
          {step.total !== undefined && <progress max={step.total || 1} value={step.done ?? 0} />}
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
      {notes.map((n, i) => (
        <DoneList key={notes.length - i} note={n} />
      ))}

      {data && (
        <>
          <p className={groups.length ? 'hint' : 'ok-text'}>
            {!groups.length && <Check size={16} />} {t('sync2.same', { count: same, files: fmt.number(same) })} {!groups.length && t('sync2.noDifference')}
          </p>
          {groups.length > 0 && (
            <>
              <div className="row">
                <button className="btn small" disabled={!!step} onClick={() => tick(groups.flatMap((g) => g.items.filter((i) => !i.erased && copiable(g, i))), true)}>
                  {t('sync2.tickNew')}
                </button>
                <button className="btn small" disabled={!!step} onClick={() => setTicks(new Set())}>
                  {t('sync2.untick')}
                </button>
              </div>
              <div className="sync-two">
                <div className="sync-row sync-head">
                  <strong>
                    <HardDrive size={18} /> {t('sync2.disk')}
                  </strong>
                  <strong>
                    <LibraryIcon size={18} /> MyMedia
                  </strong>
                </div>
                {groups.map((g) => (
                  <Group key={g.key} group={g} root={data.walked.name} album={albumLabel(g)} ticks={ticks} busy={!!step} open={opened.has(g.key)} onOpen={() => open(g.key)} onTick={tick} />
                ))}
              </div>
            </>
          )}
          {!scoped && data.plan.changed > 0 && <p className="hint">{t('sync2.changed', { count: data.plan.changed })}</p>}
          {data.plan.unreadable > 0 && <p className="hint">{t('sync2.unreadable', { count: data.plan.unreadable })}</p>}
          {!scoped && data.tidy > 0 && (
            <div className="tree-followed">
              <p className="hint">{t('sync2.tidy', { count: data.tidy })}</p>
              <button className="btn" disabled={!!step} onClick={() => setTidying(true)}>
                {t('sync2.tidyButton')}
              </button>
            </div>
          )}
        </>
      )}

      <div className="modal-foot sync-foot">
        {step?.total !== undefined && !stopping && (
          <button className="btn" onClick={stop}>
            {t('common.cancel')}
          </button>
        )}
        {!step && groups.length > 0 && (
          <>
            <button className="btn primary" disabled={!toCopy('disk').length} onClick={() => void copy('disk')}>
              {t('sync2.toMedia', { count: toCopy('disk').length })} <span className="sync-size">{fmt.bytes(sizeOf(toCopy('disk')))}</span> <ArrowRight size={16} className="flip-rtl" />
            </button>
            <button className="btn primary" disabled={!toCopy('media').length} onClick={() => void copy('media')}>
              <ArrowLeft size={16} className="flip-rtl" /> {t('sync2.toDisk', { count: toCopy('media').length })} <span className="sync-size">{fmt.bytes(sizeOf(toCopy('media')))}</span>
            </button>
            {(['disk', 'media'] as const).map(
              (side) =>
                toErase(side).length > 0 && (
                  <button key={side} className="btn danger" onClick={() => setConfirm(side)}>
                    <Trash2 size={16} /> {t(side === 'disk' ? 'sync2.eraseDisk' : 'sync2.eraseMedia', { count: toErase(side).length })}
                  </button>
                ),
            )}
          </>
        )}
        <span className="grow" />
        {!step && (
          <button className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        )}
      </div>

      {confirm && data && (
        <Modal title={t(confirm === 'disk' ? 'sync2.eraseDisk' : 'sync2.eraseMedia', { count: toErase(confirm).length })} onClose={() => setConfirm(null)}>
          <div className="sync-ask">
            <p>
              <TriangleAlert size={18} /> <strong>{t(confirm === 'disk' ? 'sync2.askDisk' : 'sync2.askMedia', { count: toErase(confirm).length })}</strong>
            </p>
            <FileList files={toErase(confirm).map((i) => (i.side === 'disk' ? onDisk(data, i.file) : inMedia(data, i.media)))} />
            <p className="hint">{t(confirm === 'disk' ? 'sync2.askDiskHint' : 'sync2.askMediaHint', { name: TRASH_DIR })}</p>
          </div>
          <div className="actions">
            <button className="btn" onClick={() => setConfirm(null)}>
              {t('common.cancel')}
            </button>
            <button className="btn danger" onClick={() => void erase(confirm)}>
              <Trash2 size={16} /> {t(confirm === 'disk' ? 'sync2.eraseDisk' : 'sync2.eraseMedia', { count: toErase(confirm).length })}
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}

/** A file of the disk outside any album folder has nowhere to go in MyMedia. */
const copiable = (g: DiffGroup, i: DiffItem) => i.side === 'media' || !!g.album

/** Files shown when a folder is opened; the rest is counted (its box ticks them all). */
const ROWS = 300

function Group({ group, root, album, ticks, busy, open, onOpen, onTick }: {
  group: DiffGroup
  root: string
  album: { text: string; isNew: boolean }
  ticks: ReadonlySet<string>
  busy: boolean
  open: boolean
  onOpen: () => void
  onTick: (items: DiffItem[], on: boolean) => void
}) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const of = { disk: group.items.filter((i) => i.side === 'disk'), media: group.items.filter((i) => i.side === 'media') }
  const usable = (i: DiffItem) => copiable(group, i) || i.erased
  const box = (side: Side) => {
    const list = of[side].filter(usable)
    if (!list.length) return null
    const on = list.filter((i) => ticks.has(i.key)).length
    return (
      <input
        type="checkbox"
        checked={on === list.length}
        ref={(el) => {
          if (el) el.indeterminate = on > 0 && on < list.length
        }}
        disabled={busy}
        aria-label={t('sync2.tickFolder', { count: list.length })}
        onChange={(e) => onTick(list, e.target.checked)}
      />
    )
  }
  const cell = (i: DiffItem) => (
    <label className="sync-file">
      <input type="checkbox" checked={ticks.has(i.key)} disabled={busy || !usable(i)} onChange={(e) => onTick([i], e.target.checked)} />
      <bdi>{i.name}</bdi> <span className="hint">{fmt.bytes(i.size)}</span>
      {i.side === 'disk' ? <ArrowRight size={14} className="flip-rtl sync-arrow" /> : <ArrowLeft size={14} className="flip-rtl sync-arrow" />}
    </label>
  )
  const absent = (i: DiffItem) => (i.erased ? <span className="sync-erased">{t(i.side === 'disk' ? 'sync2.wasInMedia' : 'sync2.wasOnDisk')}</span> : <span className="hint">{t('sync2.absent')}</span>)
  const count = (side: Side) => (of[side].length > 0 ? <span className="hint">{t('sync2.files', { count: of[side].length })}</span> : null)
  return (
    <section>
      <div className="sync-row sync-group">
        <div>
          {box('disk')}
          <button className="sync-open" aria-expanded={open} onClick={onOpen}>
            <ChevronDown size={16} className={open ? '' : 'sync-closed'} />
            {group.onDisk ? <FolderOpen size={16} /> : <FolderPlus size={16} />} <bdi>{group.dir.join(' / ') || root}</bdi>
          </button>
          {!group.onDisk && <span className="tag auto">{t('sync2.newFolder')}</span>} {count('disk')}
        </div>
        <div>
          {box('media')}
          {album.text ? (
            <button className="sync-open" aria-expanded={open} onClick={onOpen}>
              {album.isNew ? <FolderPlus size={16} /> : <FolderOpen size={16} />} <bdi>{album.text}</bdi>
            </button>
          ) : (
            <span className="hint">{t('sync2.noAlbum')}</span>
          )}
          {album.isNew && <span className="tag auto">{t('diskSync.newAlbum')}</span>} {count('media')}
        </div>
      </div>
      {open &&
        group.items.slice(0, ROWS).map((i) => (
          <div key={i.key} className="sync-row">
            <div>{i.side === 'disk' ? cell(i) : absent(i)}</div>
            <div>{i.side === 'media' ? cell(i) : absent(i)}</div>
          </div>
        ))}
      {open && group.items.length > ROWS && <p className="hint">+{fmt.number(group.items.length - ROWS)}</p>}
    </section>
  )
}

/** What was done, with the files it was done to. */
function DoneList({ note }: { note: Note }) {
  const { t } = useTranslation()
  return (
    <section className="sync-done">
      <p className={note.files.length ? 'ok-text' : 'hint'} aria-live="polite">
        {note.files.length > 0 && <Check size={16} />} <strong>{note.text}</strong>
      </p>
      <FileList files={note.files} />
      {note.hints.map((h) => (
        <p key={h} className="hint">
          {h}
        </p>
      ))}
      {note.loose.length > 0 && (
        <>
          <p className="hint">{t('sync2.loose', { count: note.loose.length })}</p>
          <FileList files={note.loose} />
        </>
      )}
      {note.errors.length > 0 && (
        <details open>
          <summary className="error-text">{t('diskSync.errors', { count: note.errors.length })}</summary>
          <ul className="disk-sync-list">
            {note.errors.slice(0, 50).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** More would slow the window down; the rest is counted. */
const SHOWN = 2000

/** The files by folder, each folder told once. */
function FileList({ files }: { files: Listed[] }) {
  const fmt = useFormat()
  if (!files.length) return null
  const groups = new Map<string, string[]>()
  for (const f of files.slice(0, SHOWN)) (groups.get(f.where) ?? groups.set(f.where, []).get(f.where)!).push(f.name)
  return (
    <div className="sync-files" tabIndex={0}>
      {[...groups].map(([where, names]) => (
        <div key={where}>
          <strong>
            <FolderOpen size={14} /> <bdi>{where}</bdi>
          </strong>
          <ul>
            {names.map((n, i) => (
              <li key={i}>
                <bdi>{n}</bdi>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {files.length > SHOWN && <p>+{fmt.number(files.length - SHOWN)}</p>}
    </div>
  )
}
