// "Clean the disk" (Chrome / Edge on a computer): a folder of the computer read by day, the days ticked
// analysed one photo at a time (small copies only), and its copies, bursts and blurred photos shown. The photos
// ticked are moved into "MyMedia - à effacer" inside the folder (a web page cannot use the Recycle Bin), which
// can then be emptied for good. MyMedia and Google Drive are not touched.

import { Check, ChevronLeft, CircleHelp, ChevronRight, Copy, Eraser, Film, FolderOpen, Layers, Loader2, Trash2, Upload, X, ZoomIn } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fileAt, filesBelow, removeAt, walkFolder, type FsDir } from '../import/folderWalk'
import { md5Of } from '../import/importer'
import { useFormat } from '../i18n/format'
import { BLUR_LEVEL, blurred, burstGroups, copyGroups, firstTicks, printOf, TRASH_DIR, type Measured } from '../lib/diskClean'
import { pathKey, sameSizeFiles } from '../lib/diskDuplicates'
import { localDay } from '../lib/importDays'
import type { WalkedFile } from '../lib/importPlan'
import { sharpness, toGrey } from '../lib/sharpness'
import { Modal } from './Dialog'

interface Props {
  /** "Import this folder into MyMedia": its photos and videos, as a chosen folder. */
  onImport: (files: File[]) => void
  onClose: () => void
}

type Phase = 'pick' | 'walk' | 'days' | 'scan' | 'results'
type Tab = 'copies' | 'bursts' | 'blurry'
interface Photo extends Measured {
  file: WalkedFile
  thumb: string | null
}

/** Sharpness is measured at this size (as "Blurry photos", see ml.worker). */
const SHARP_SIZE = 256

/** Print, sharpness and a small picture of a photo of the disk, from one small decoded copy. */
async function measure(file: File): Promise<{ print: bigint; sharpness: number; thumb: string } | null> {
  try {
    const bitmap = await createImageBitmap(file, { resizeWidth: 320, resizeQuality: 'medium' })
    const draw = (w: number, h: number) => {
      const c = new OffscreenCanvas(w, h)
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bitmap, 0, 0, w, h)
      return { c, ctx }
    }
    const scale = SHARP_SIZE / Math.max(bitmap.width, bitmap.height)
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const big = draw(w, h)
    const sharp = sharpness(toGrey(big.ctx.getImageData(0, 0, w, h).data), w, h)
    const tiny = draw(9, 8)
    const print = printOf(toGrey(tiny.ctx.getImageData(0, 0, 9, 8).data))
    const t = 160 / Math.max(bitmap.width, bitmap.height)
    const small = draw(Math.round(bitmap.width * t), Math.round(bitmap.height * t))
    bitmap.close()
    const thumb = URL.createObjectURL(await small.c.convertToBlob({ type: 'image/jpeg', quality: 0.75 }))
    return { print, sharpness: sharp, thumb }
  } catch {
    return null
  }
}

/**
 * A photo of the folder moved into the trash folder (same sub-folders). Moved as it is when Chrome can
 * (instant, the file keeps its date), else copied there (dated today) and removed from its place.
 */
async function putAside(root: FsDir, f: WalkedFile): Promise<void> {
  let dir = await root.getDirectoryHandle(TRASH_DIR, { create: true })
  for (const d of f.dirs) dir = await dir.getDirectoryHandle(d, { create: true })
  let from = root
  for (const d of f.dirs) from = await from.getDirectoryHandle(d)
  const handle = await from.getFileHandle(f.name)
  if (handle.move) {
    try {
      await handle.move(dir)
      return
    } catch (e) {
      console.warn('[MyMedia] file not moved, copied instead', f.name, e)
    }
  }
  const source = await handle.getFile()
  const target = await dir.getFileHandle(f.name, { create: true })
  if (!target.createWritable) throw new Error('no write')
  const out = await target.createWritable()
  await out.write(source)
  await out.close()
  await removeAt(root, f.dirs, f.name)
}

/** The photos and videos in the trash folder (null: no such folder). */
async function trashContent(root: FsDir): Promise<{ count: number; bytes: number } | null> {
  let dir: FsDir
  try {
    dir = await root.getDirectoryHandle(TRASH_DIR)
  } catch {
    return null
  }
  const out = { count: 0, bytes: 0 }
  const walk = async (d: FsDir) => {
    for await (const h of d.values()) {
      if (h.kind === 'directory') await walk(h)
      else {
        out.count++
        out.bytes += (await h.getFile().catch(() => null))?.size ?? 0
      }
    }
  }
  await walk(dir)
  return out
}

export function DiskCleanDialog({ onImport, onClose }: Props) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const [phase, setPhase] = useState<Phase>('pick')
  const [moveHelp, setMoveHelp] = useState(false)
  const moveHelpRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (moveHelp) moveHelpRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [moveHelp])
  const [root, setRoot] = useState<FsDir | null>(null)
  const [files, setFiles] = useState<WalkedFile[]>([])
  const [walked, setWalked] = useState(0)
  const [dayTicks, setDayTicks] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [photos, setPhotos] = useState<Photo[]>([])
  // The photos and videos of the days checked (those on screen).
  const [analysed, setAnalysed] = useState<WalkedFile[]>([])
  const [copies, setCopies] = useState<WalkedFile[][]>([])
  const [ticks, setTicks] = useState<Set<string>>(new Set())
  const [tab, setTab] = useState<Tab>('bursts')
  const [level, setLevel] = useState(BLUR_LEVEL)
  // The photo seen large, with the others of its group (copies, burst or blurred list) to go through.
  const [zoom, setZoom] = useState<{ url: string; list: WalkedFile[]; index: number; kept: boolean } | null>(null)
  const [moving, setMoving] = useState<{ done: number; total: number } | null>(null)
  const [moved, setMoved] = useState<{ count: number; bytes: number; errors: string[]; all?: boolean } | null>(null)
  // The result is written under the groups, at the end: after the big "delete" button, it is scrolled to.
  const movedRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (moved?.all) movedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [moved])
  const [trash, setTrash] = useState<{ count: number; bytes: number } | null>(null)
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The analysis running: one stopped (cancel, another started, window closed) ends at its next photo.
  const run = useRef(0)
  const urls = useRef<string[]>([])

  useEffect(
    () => () => {
      run.current++
      for (const u of urls.current) URL.revokeObjectURL(u)
    },
    [],
  )

  async function pick() {
    setError(null)
    let dir: FsDir
    try {
      dir = await (window as unknown as { showDirectoryPicker(o: { mode: 'readwrite'; id: string }): Promise<FsDir> }).showDirectoryPicker({ mode: 'readwrite', id: 'mymedia-clean' })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(t('errors.generic', { message: (e as Error).message }))
      return
    }
    setRoot(dir)
    setPhase('walk')
    try {
      const w = await walkFolder(dir, (_, n) => setWalked(n))
      const media = w.files.filter((f) => f.type !== 'document')
      setFiles(media)
      setTrash(await trashContent(dir))
      setDayTicks(new Set())
      setPhase('days')
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
      setPhase('pick')
    }
  }

  const days = useMemo(() => {
    const by = new Map<string, { day: string; files: WalkedFile[]; bytes: number; videos: number }>()
    for (const f of files) {
      const day = localDay(f.modified ?? 0)
      let d = by.get(day)
      if (!d) by.set(day, (d = { day, files: [], bytes: 0, videos: 0 }))
      d.files.push(f)
      d.bytes += f.size
      if (f.type === 'video') d.videos++
    }
    return [...by.values()].sort((a, b) => a.day.localeCompare(b.day))
  }, [files])

  async function analyse() {
    if (!root || phase === 'scan') return
    const me = ++run.current
    const chosen = days.filter((d) => dayTicks.has(d.day)).flatMap((d) => d.files)
    const toMeasure = chosen.filter((f) => f.type === 'photo')
    const sameSize = sameSizeFiles(chosen)
    setPhase('scan')
    const total = toMeasure.length + sameSize.length
    setProgress({ done: 0, total })
    let done = 0
    const measured: Photo[] = []
    for (const f of toMeasure) {
      if (run.current !== me) return
      const file = await fileAt(root, f.dirs, f.name).catch(() => null)
      const m = file && (await measure(file))
      if (m) {
        urls.current.push(m.thumb)
        measured.push({ key: pathKey(f), time: f.modified ?? 0, print: m.print, sharpness: m.sharpness, file: f, thumb: m.thumb })
      }
      setProgress({ done: ++done, total })
    }
    const hashed: { key: string; hash: string; file: WalkedFile }[] = []
    for (const f of sameSize) {
      if (run.current !== me) return
      const file = await fileAt(root, f.dirs, f.name).catch(() => null)
      if (file) hashed.push({ key: pathKey(f), hash: `${f.size}|${await md5Of(file)}`, file: f })
      setProgress({ done: ++done, total })
    }
    if (run.current !== me) return
    const copyList = copyGroups(hashed)
    const bursts = burstGroups(measured)
    setPhotos(measured)
    setAnalysed(chosen)
    setCopies(copyList.map((g) => g.map((c) => c.file)))
    setTicks(firstTicks(copyList, bursts, blurred(measured)))
    setTab(copyList.length ? 'copies' : bursts.length ? 'bursts' : 'blurry')
    setMoved(null)
    setPhase('results')
  }

  const byKey = useMemo(() => new Map(photos.map((p) => [p.key, p])), [photos])
  const bursts = useMemo(() => burstGroups(photos), [photos])
  const blurry = useMemo(() => blurred(photos, level), [photos, level])
  const sizeOf = useMemo(() => new Map(files.map((f) => [pathKey(f), f])), [files])
  const tickedFiles = [...ticks].map((k) => sizeOf.get(k)).filter((f): f is WalkedFile => !!f)
  const tickedBytes = tickedFiles.reduce((n, f) => n + f.size, 0)

  const toggle = (key: string) =>
    setTicks((cur) => {
      const n = new Set(cur)
      if (!n.delete(key)) n.add(key)
      return n
    })
  const setAll = (keys: string[], on: boolean) =>
    setTicks((cur) => {
      const n = new Set(cur)
      for (const k of keys) {
        if (on) n.add(k)
        else n.delete(k)
      }
      return n
    })

  async function openZoom(list: WalkedFile[], index: number, kept: boolean) {
    if (!root || index < 0 || index >= list.length) return
    const f = list[index]
    const file = await fileAt(root, f.dirs, f.name).catch(() => null)
    if (!file) return
    const url = URL.createObjectURL(file)
    setZoom((cur) => {
      if (cur) URL.revokeObjectURL(cur.url)
      return { url, list, index, kept }
    })
  }
  function closeZoom() {
    if (zoom) URL.revokeObjectURL(zoom.url)
    setZoom(null)
  }
  const zoomStep = (step: number) => zoom && void openZoom(zoom.list, zoom.index + step, zoom.kept)

  useEffect(() => {
    if (!zoom) return
    const onKey = (e: KeyboardEvent) => {
      const rtl = document.documentElement.dir === 'rtl'
      if (e.key === 'ArrowRight') zoomStep(rtl ? -1 : 1)
      else if (e.key === 'ArrowLeft') zoomStep(rtl ? 1 : -1)
      else if (e.key === ' ') {
        e.preventDefault()
        toggle(pathKey(zoom.list[zoom.index]))
      } else return
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  /** The files given (all those ticked, or those ticked in one group) deleted from their place (moved into the trash folder). */
  async function moveTicked(list: WalkedFile[] = tickedFiles) {
    if (!root || !list.length) return
    const errors: string[] = []
    const gone = new Set<string>()
    let bytes = 0
    setMoving({ done: 0, total: list.length })
    for (const [i, f] of list.entries()) {
      try {
        await putAside(root, f)
        gone.add(pathKey(f))
        bytes += f.size
      } catch (e) {
        errors.push(`${[...f.dirs, f.name].join('/')}: ${(e as Error).message}`)
      }
      setMoving({ done: i + 1, total: list.length })
    }
    setFiles((cur) => cur.filter((f) => !gone.has(pathKey(f))))
    setAnalysed((cur) => cur.filter((f) => !gone.has(pathKey(f))))
    setPhotos((cur) => cur.filter((p) => !gone.has(p.key)))
    setCopies((cur) => cur.map((g) => g.filter((f) => !gone.has(pathKey(f)))).filter((g) => g.length > 1))
    setTicks((cur) => new Set([...cur].filter((k) => !gone.has(k))))
    setMoved({ count: gone.size, bytes, errors, all: list === tickedFiles })
    setTrash(await trashContent(root))
    setMoving(null)
  }

  async function emptyTrash() {
    if (!root) return
    setConfirmEmpty(false)
    try {
      await root.removeEntry(TRASH_DIR, { recursive: true })
      setTrash(null)
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
    }
  }

  /** Only the photos and videos kept on screen (the days checked, but those ticked), the others left on the disk. */
  async function importKept() {
    if (!root) return
    setImporting(true)
    try {
      const out: File[] = []
      for (const f of analysed) {
        if (ticks.has(pathKey(f))) continue
        const file = await fileAt(root, f.dirs, f.name).catch(() => null)
        if (!file) continue
        Object.defineProperty(file, 'webkitRelativePath', { value: [root.name, ...f.dirs, f.name].join('/') })
        out.push(file)
      }
      onImport(out)
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
      setImporting(false)
    }
  }
  const keptCount = analysed.filter((f) => !ticks.has(pathKey(f))).length
  // Most kept photos look like no other one, so they are in no group on screen: say how many, or 122 kept beside
  // 17 "kept" tags looks wrong.
  const shownKeys = new Set([...copies.flat().map(pathKey), ...bursts.flat().map((m) => m.key), ...blurry.map((m) => m.key)])
  const aloneCount = analysed.filter((f) => !shownKeys.has(pathKey(f))).length

  async function importFolder() {
    if (!root) return
    setImporting(true)
    try {
      onImport(await filesBelow(root, [[]], root.name, () => undefined))
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
      setImporting(false)
    }
  }

  const busy = phase === 'walk' || phase === 'scan' || !!moving || importing

  const tile = (f: WalkedFile, kept: boolean, group: WalkedFile[], index: number, firstKept: boolean) => {
    const key = pathKey(f)
    const on = ticks.has(key)
    const p = byKey.get(key)
    return (
      <div key={key} className={`clean-tile${on ? ' on' : ''}`}>
        <button className="clean-img" onClick={() => toggle(key)} disabled={!!moving} title={[...f.dirs, f.name].join('/')}>
          {p?.thumb ? <img src={p.thumb} alt="" /> : <Film size={22} />}
        </button>
        <input type="checkbox" checked={on} disabled={!!moving} onChange={() => toggle(key)} aria-label={f.name} />
        {f.type === 'photo' && (
          <button className="clean-zoom" onClick={() => void openZoom(group, index, firstKept)} title={t('diskClean.zoom')}>
            <ZoomIn size={14} />
          </button>
        )}
        <span className="clean-name">
          <bdi>{f.name}</bdi>
        </span>
        {kept && !on && <span className="tag auto">{t('diskClean.kept')}</span>}
      </div>
    )
  }

  const groupKeys = (g: WalkedFile[]) => g.slice(1).map(pathKey)

  /** Tick all (but the one kept), untick all, delete the ticked ones of this group only. */
  const groupBar = (g: WalkedFile[], keepFirst: boolean) => {
    const on = g.filter((f) => ticks.has(pathKey(f)))
    return (
      <div className="row clean-group-bar">
        <button className="btn small" disabled={!!moving} onClick={() => setAll((keepFirst ? g.slice(1) : g).map(pathKey), true)}>
          {t('diskClean.tickAll')}
        </button>
        <button className="btn small" disabled={!!moving} onClick={() => setAll(g.map(pathKey), false)}>
          {t('diskClean.untickAll')}
        </button>
        <button className="btn small danger" disabled={busy || !on.length} onClick={() => void moveTicked(on)}>
          <Trash2 size={14} /> {t('diskClean.groupMove', { count: on.length })}
        </button>
      </div>
    )
  }

  return (
    <Modal wide title={t('diskClean.title')} onClose={zoom ? closeZoom : busy ? () => undefined : onClose}>
      <div className="modal-scroll">
        {error && <p className="error-text">{error}</p>}

        {phase === 'pick' && (
          <>
            <p>{t('diskClean.intro')}</p>
            <p className="hint">{t('diskClean.trashHint', { name: TRASH_DIR })}</p>
            <button className="btn primary" onClick={() => void pick()}>
              <FolderOpen size={18} /> {t('diskClean.pick')}
            </button>
          </>
        )}

        {phase === 'walk' && (
          <p>
            <Loader2 size={16} className="spin" /> {t('diskClean.walking', { count: walked })}
          </p>
        )}

        {(phase === 'days' || phase === 'results') && trash && (
          <div className="browser-warning">
            <p>{t('diskClean.trashHas', { name: TRASH_DIR, count: trash.count, size: fmt.bytes(trash.bytes) })}</p>
            {confirmEmpty ? (
              <>
                <p>
                  <strong>{t('diskClean.emptyConfirm', { count: trash.count })}</strong>
                </p>
                <div className="row">
                  <button className="btn" onClick={() => setConfirmEmpty(false)}>
                    {t('common.cancel')}
                  </button>
                  <button className="btn danger" autoFocus onClick={() => void emptyTrash()}>
                    <Trash2 size={16} /> {t('diskClean.emptyButton', { count: trash.count })}
                  </button>
                </div>
              </>
            ) : (
              <button className="btn small" disabled={busy} onClick={() => setConfirmEmpty(true)}>
                <Trash2 size={14} /> {t('diskClean.empty')}
              </button>
            )}
          </div>
        )}

        {phase === 'days' && root && (
          <>
            <p>{t('diskClean.daysIntro', { name: root.name, count: files.length, size: fmt.bytes(files.reduce((n, f) => n + f.size, 0)) })}</p>
            {!files.length && <p className="ok-text">{t('diskClean.nothing')}</p>}
            <ul className="compress-list">
              {days.map((d) => (
                <li key={d.day} className={dayTicks.has(d.day) ? '' : 'off'}>
                  <label>
                    <input type="checkbox" checked={dayTicks.has(d.day)} onChange={() => setDayTicks((cur) => { const n = new Set(cur); if (!n.delete(d.day)) n.add(d.day); return n })} />
                    <span className="name">
                      <strong>{fmt.date(`${d.day}T12:00:00`)}</strong>
                      <br />
                      <span className="hint">
                        {t('diskClean.photos', { count: d.files.length - d.videos })}
                        {d.videos > 0 && <> · {t('diskClean.videos', { count: d.videos })}</>} · {fmt.bytes(d.bytes)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}

        {phase === 'scan' && (
          <>
            <p>{t('diskClean.scanning', { done: fmt.number(progress.done), total: fmt.number(progress.total) })}</p>
            <progress max={progress.total || 1} value={progress.done} style={{ inlineSize: '100%' }} />
          </>
        )}

        {phase === 'results' && (
          <>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'copies'} onClick={() => setTab('copies')}>
                <Copy size={14} /> {t('diskClean.tabCopies', { count: copies.length })}
              </button>
              <button role="tab" aria-selected={tab === 'bursts'} onClick={() => setTab('bursts')}>
                <Layers size={14} /> {t('diskClean.tabBursts', { count: bursts.length })}
              </button>
              <button role="tab" aria-selected={tab === 'blurry'} onClick={() => setTab('blurry')}>
                <Eraser size={14} /> {t('diskClean.tabBlurry', { count: blurry.length })}
              </button>
            </div>

            {tab === 'copies' && (
              <>
                <p className="hint">{copies.length ? t('diskClean.copiesHint') : t('diskClean.noCopies')}</p>
                {copies.map((g) => (
                  <section key={pathKey(g[0])} className="clean-group">
                    {groupBar(g, true)}
                    {g.map((f, i) => tile(f, i === 0, g, i, true))}
                  </section>
                ))}
              </>
            )}

            {tab === 'bursts' && (
              <>
                <p className="hint">{bursts.length ? t('diskClean.burstsHint') : t('diskClean.noBursts')}</p>
                {bursts.length > 0 && (
                  <div className="row">
                    <button className="btn small" disabled={!!moving} onClick={() => setAll(bursts.flatMap((g) => groupKeys(g.map((p) => p.file))), true)}>
                      {t('diskClean.tickAll')}
                    </button>
                    <button className="btn small" disabled={!!moving} onClick={() => setAll(bursts.flatMap((g) => g.map((p) => p.key)), false)}>
                      {t('diskClean.untickAll')}
                    </button>
                  </div>
                )}
                {bursts.map((g) => (
                  <section key={g[0].key} className="clean-group">
                    {groupBar(g.map((x) => x.file), true)}
                    {g.map((p, i) => tile(p.file, i === 0, g.map((x) => x.file), i, true))}
                  </section>
                ))}
              </>
            )}

            {tab === 'blurry' && (
              <>
                <p className="hint">{t('diskClean.blurryHint')}</p>
                <label className="row">
                  {t('diskClean.level')}
                  <input type="range" min={10} max={300} step={5} value={level} onChange={(e) => setLevel(Number(e.target.value))} />
                </label>
                {blurry.length > 0 && groupBar(blurry.map((p) => p.file), false)}
                {!blurry.length && <p className="ok-text">{t('diskClean.noBlurry')}</p>}
                <section className="clean-group clean-flat">{blurry.map((p, i) => tile(p.file, false, blurry.map((x) => x.file), i, false))}</section>
              </>
            )}

            {moving && (
              <div className="import-progress" aria-live="polite">
                <Loader2 size={14} className="spin" /> {t('diskClean.moving', { done: fmt.number(moving.done), total: fmt.number(moving.total) })}
                <progress max={moving.total || 1} value={moving.done} />
              </div>
            )}
            {moved && (
              <p className="ok-text" aria-live="polite" ref={movedRef}>
                <Check size={16} /> {t('diskClean.moved', { count: moved.count, size: fmt.bytes(moved.bytes), name: TRASH_DIR })}
              </p>
            )}
            {moved && moved.errors.length > 0 && (
              <details>
                <summary className="error-text">{t('diskClean.moveFailed', { count: moved.errors.length })}</summary>
                <ul>
                  {moved.errors.map((e) => (
                    <li key={e} className="hint">
                      {e}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {moveHelp && (
              <p className="cleanup-help" ref={moveHelpRef}>
                {t('diskClean.moveHelp', { name: TRASH_DIR })}
              </p>
            )}
          </>
        )}
      </div>

      {zoom && (
        <div className="clean-zoom-view" onClick={closeZoom} role="dialog" aria-label={zoom.list[zoom.index].name}>
          <img src={zoom.url} alt={zoom.list[zoom.index].name} onClick={(e) => e.stopPropagation()} />
          <button className="btn clean-zoom-close" onClick={closeZoom} aria-label={t('common.close')}>
            <X size={18} />
          </button>
          {zoom.list.length > 1 && (
            <>
              <button className="btn clean-zoom-prev" disabled={zoom.index === 0} onClick={(e) => { e.stopPropagation(); zoomStep(-1) }} aria-label={t('diskClean.prev')}>
                <ChevronLeft size={28} className="flip-rtl" />
              </button>
              <button className="btn clean-zoom-next" disabled={zoom.index === zoom.list.length - 1} onClick={(e) => { e.stopPropagation(); zoomStep(1) }} aria-label={t('diskClean.next')}>
                <ChevronRight size={28} className="flip-rtl" />
              </button>
            </>
          )}
          {(() => {
            const f = zoom.list[zoom.index]
            const key = pathKey(f)
            const on = ticks.has(key)
            return (
              <div className="clean-zoom-bar" onClick={(e) => e.stopPropagation()}>
                <label className="row">
                  <input type="checkbox" checked={on} disabled={!!moving} onChange={() => toggle(key)} />
                  <bdi>{f.name}</bdi>
                </label>
                <span className="hint">
                  {zoom.index + 1} / {zoom.list.length}
                </span>
                {zoom.kept && zoom.index === 0 && !on && <span className="tag auto">{t('diskClean.kept')}</span>}
                {on && <span className="tag warn">{t('diskClean.aside')}</span>}
              </div>
            )
          })()}
        </div>
      )}

      <div className="actions">
        {phase === 'days' && (
          <>
            <button className="btn" onClick={onClose}>
              {t('common.close')}
            </button>
            <button className="btn" disabled={busy || !files.length} onClick={() => void importFolder()}>
              <Upload size={16} /> {t('diskClean.import')}
            </button>
            <button className="btn primary" disabled={!dayTicks.size} onClick={() => void analyse()}>
              {t('diskClean.analyse')}
            </button>
          </>
        )}
        {phase === 'scan' && (
          <button
            className="btn"
            onClick={() => {
              run.current++
              setPhase('days')
            }}
          >
            {t('common.cancel')}
          </button>
        )}
        {phase === 'results' && root && (
          <span className="hint clean-summary">
            {t('diskClean.summary', {
              days: [...new Set(analysed.map((f) => localDay(f.modified ?? 0)))].sort().map((d) => fmt.date(`${d}T12:00:00`)).join(', '),
              count: analysed.length,
            })}
            <br />
            {t('diskClean.keptSplit', { count: keptCount, alone: aloneCount, shown: keptCount - aloneCount })}
            <br />
            <bdi>{root.name}</bdi>
          </span>
        )}
        {phase === 'results' && (
          <>
            <button className="btn" disabled={busy} onClick={() => setPhase('days')}>
              {t('diskClean.otherDays')}
            </button>
            <button className="btn" disabled={busy || !keptCount} onClick={() => void importKept()} title={t('diskClean.importKeptHint')}>
              <Upload size={16} /> {t('diskClean.importKept', { count: keptCount })}
            </button>
            <button className="btn danger" disabled={busy || !tickedFiles.length} onClick={() => void moveTicked()}>
              <Trash2 size={16} /> {t('diskClean.move', { count: tickedFiles.length, size: fmt.bytes(tickedBytes) })}
            </button>
            <button
              className={`icon-btn small ${moveHelp ? 'active' : ''}`}
              onClick={() => setMoveHelp((v) => !v)}
              aria-expanded={moveHelp}
              title={t('diskClean.moveHelpButton')}
              aria-label={t('diskClean.moveHelpButton')}
            >
              <CircleHelp size={18} />
            </button>
          </>
        )}
        {(phase === 'pick' || phase === 'walk') && (
          <button className="btn" disabled={busy} onClick={onClose}>
            {t('common.close')}
          </button>
        )}
      </div>
    </Modal>
  )
}
