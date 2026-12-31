import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, FolderPlus, Info, Loader2, Maximize2, MessageCircle, Music, Pencil, Play, RotateCcw, RotateCw, Share2, Trash2, UserPlus, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { downloadBlob } from '../drive/api'
import { originalOf, originalRevision } from '../import/diskBackup'
import { useFormat } from '../i18n/format'
import { audioMime, canPlayVideo, ORIGINS, sizedThumbnailLink, type Origin, isPicture } from '../lib/media'
import { ALBUM_SEPARATOR } from '../lib/tree'
import { bytesBeforePlay, VIDEO_CHANNEL, type VideoProgress } from '../lib/videoBuffer'
import { isPhone } from '../lib/phone'
import { MAX_ZOOM } from '../lib/zoom'
import { app, useApp } from '../store'
import { db } from '../db/db'
import { renameMedia, trashMedia } from '../sync/media'
import { updateMeta } from '../sync/metaStore'
import { lastFolder } from '../lib/importSource'
import { streamUrl } from '../sync/stream'
import { loadOriginal, loadPreview, prefetchPreviews, previewIsOriginal, showable } from '../sync/previews'
import { cannotRotate, rotateMedia } from '../sync/rotate'
import { cachedThumbUrl, setViewing, thumbVersion } from '../sync/thumbs'
import { chooseFolder } from '../classify/engine'
import { addPersonByHand, assignFaces, namePerson, personNamed, removeFaces, removePersonByHand, splitFaces } from '../faces/engine'
import { hasName, personKey } from '../lib/byHand'
import { AlbumTreeChoice } from './AlbumTreeChoice'
import { CompressDialog } from './CompressDialog'
import { DateDialog } from './DateDialog'
import { ConfirmDialog, Modal, PromptDialog } from './Dialog'
import { FaceImg } from './FaceImg'
import { MakeVideoDialog } from './MakeVideoDialog'
import { NewAlbumDialog } from './NewAlbumDialog'
import { useLibraryContext } from './libraryContext'
import { useOpenPerson, usePeopleContext } from './peopleContext'
import type { LibraryItem } from './useLibrary'
import { useProvenanceLabel } from './useProvenanceLabel'
import { useZoom } from './useZoom'

const NEW_PERSON = '__new'
const NO_PERSON = '__none'

interface Props {
  ids: string[]
  items: LibraryItem[]
}

export function Viewer({ ids, items }: Props) {
  const { t, i18n } = useTranslation()
  const fmt = useFormat()
  const viewerId = useApp((s) => s.viewerId)!
  const set = useApp((s) => s.set)
  const byId = useMemo(() => new Map(items.map((i) => [i.rec.id, i])), [items])
  const item = byId.get(viewerId)
  const index = ids.indexOf(viewerId)
  const [showInfo, setShowInfo] = useState(() => window.innerWidth > 800)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const readOnly = useApp((s) => s.readOnly)
  const rtl = i18n.dir() === 'rtl'
  // Quarter turns asked and not saved yet: the photo or video is shown turned meanwhile.
  const [turning, setTurning] = useState<{ id: string; turns: number; progress: number | null }>({ id: '', turns: 0, progress: null })
  const pendingTurns = turning.id === viewerId ? turning.turns : 0
  const rotate = (turns: 1 | -1) => {
    const id = viewerId
    const add = (n: number) => setTurning((p) => ({ id, turns: (p.id === id ? p.turns : 0) + n, progress: p.id === id ? p.progress : null }))
    add(turns)
    // A video is downloaded and uploaded whole: its progress is shown.
    rotateMedia(id, turns, (progress) => setTurning((p) => (p.id === id ? { ...p, progress } : p)))
      .catch((e) => app().set({ toast: { key: 'rotate.failed', detail: e instanceof Error ? t(e.message) : String(e) } }))
      .finally(() => {
        add(-turns)
        setTurning((p) => (p.id === id && !p.turns ? { ...p, progress: null } : p))
      })
  }
  const isPhoto = item?.rec.type === 'photo'
  const { stage, zoom, gesture, zoomIn, zoomOut, reset, handlers } = useZoom(viewerId, isPhoto, pendingTurns % 2 !== 0)
  const zoomed = zoom.scale > 1
  const rotateBlocked = item ? cannotRotate(item.rec) : null

  useEffect(() => {
    setViewing(true)
    return () => setViewing(false)
  }, [])
  // The next and previous photos are prepared while this one is looked at.
  useEffect(() => {
    const t = setTimeout(() => prefetchPreviews([1, -1, 2, 3].map((d) => byId.get(ids[index + d])?.rec)), 300)
    return () => clearTimeout(t)
  }, [byId, ids, index])

  const close = useCallback(() => set({ viewerId: null, viewerFaces: null }), [set])
  const go = useCallback(
    (delta: number) => {
      const next = ids[index + delta]
      if (next) set({ viewerId: next })
    },
    [ids, index, set],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      if (document.querySelector('.modal-backdrop')) return // a dialog handles its own keys
      if (e.key === 'Escape') close()
      // In Hebrew the "next" photo is on the left.
      if (e.key === 'ArrowRight') go(rtl ? -1 : 1)
      if (e.key === 'ArrowLeft') go(rtl ? 1 : -1)
      if (e.ctrlKey || e.metaKey) return // the browser's own zoom
      if (e.key === '+' || e.key === '=') zoomIn()
      if (e.key === '-') zoomOut()
      if (e.key === '0') reset()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close, go, rtl, zoomIn, zoomOut, reset])

  const touchX = useRef<number | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    // Zoomed in, a finger moves the photo; two fingers zoom: neither goes to another photo.
    touchX.current = zoomed || e.touches.length > 1 ? null : e.touches[0].clientX
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current === null) return
    const dx = e.changedTouches[0].clientX - touchX.current
    touchX.current = null
    if (Math.abs(dx) < 50) return
    // Swiping towards the reading direction's start shows the next item.
    const isNext = rtl ? dx > 0 : dx < 0
    go(isNext ? 1 : -1)
  }

  if (!item) return null

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={item.rec.name}>
      <div
        ref={stage}
        className={`stage ${isPhoto ? 'zoomable' : ''} ${zoomed ? 'zoomed' : ''} ${gesture ? 'gesture' : ''}`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        {...handlers}
      >
        <div className="top">
          <button className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X />
          </button>
          <span className="name">
            <bdi>{item.rec.name}</bdi>
          </span>
          {item.rec.webViewLink && (
            <a className="icon-btn" href={item.rec.webViewLink} target="_blank" rel="noreferrer" aria-label={t('viewer.openInDrive')} title={t('viewer.openInDrive')}>
              <ExternalLink />
            </a>
          )}
          <ShareButton key={item.rec.id} item={item} />
          {item.rec.type !== 'document' && <DownloadIconButton key={`dl:${item.rec.id}`} item={item} />}
          {!readOnly && isPicture(item.rec.type) && (
            <>
              <button className="icon-btn" disabled={!!rotateBlocked} onClick={() => rotate(-1)} aria-label={t('rotate.left')} title={rotateBlocked ? t(rotateBlocked) : t('rotate.left')}>
                <RotateCcw />
              </button>
              <button className="icon-btn" disabled={!!rotateBlocked} onClick={() => rotate(1)} aria-label={t('rotate.right')} title={rotateBlocked ? t(rotateBlocked) : t('rotate.right')}>
                <RotateCw />
              </button>
            </>
          )}
          {!readOnly && (
            <button className="icon-btn" onClick={() => setConfirmDelete(true)} aria-label={t('viewer.delete')} title={t('viewer.delete')}>
              <Trash2 />
            </button>
          )}
          <button className="icon-btn" onClick={() => setShowInfo((v) => !v)} aria-label={t('viewer.info')} aria-pressed={showInfo}>
            <Info />
          </button>
        </div>
        {index > 0 && (
          <button className="icon-btn nav prev" onClick={() => go(-1)} aria-label={t('common.previous')}>
            <ChevronLeft className="flip-rtl" />
          </button>
        )}
        {index < ids.length - 1 && (
          <button className="icon-btn nav next" onClick={() => go(1)} aria-label={t('common.next')}>
            <ChevronRight className="flip-rtl" />
          </button>
        )}
        {/* A new version (turned) is shown again from its new content. */}
        <div className={`turn ${pendingTurns % 2 ? 'sideways' : ''}`} style={{ '--turn': `${pendingTurns * 90}deg`, '--zoom': zoom.scale, '--zoom-x': `${zoom.x}px`, '--zoom-y': `${zoom.y}px` } as React.CSSProperties}>
          {item.rec.type === 'document' ? (
            <DocumentStage key={item.rec.id} item={item} />
          ) : item.rec.type === 'audio' ? (
            <AudioStage key={item.rec.id} item={item} />
          ) : item.rec.type === 'photo' ? (
            <PhotoStage key={`${item.rec.id}:${thumbVersion(item.rec)}`} item={item} turned={pendingTurns !== 0} />
          ) : (
            <VideoStage key={`${item.rec.id}:${thumbVersion(item.rec)}`} item={item} />
          )}
        </div>
        {isPhoto && (
          <div className="zoom-bar" dir="ltr">
            <button className="icon-btn" disabled={!zoomed} onClick={zoomOut} aria-label={t('viewer.zoomOut')} title={t('viewer.zoomOut')}>
              <ZoomOut />
            </button>
            {zoomed && (
              <button className="icon-btn zoom-level" onClick={reset} aria-label={t('viewer.zoomReset')} title={t('viewer.zoomReset')}>
                {fmt.percent(zoom.scale)}
              </button>
            )}
            <button className="icon-btn" disabled={zoom.scale >= MAX_ZOOM} onClick={zoomIn} aria-label={t('viewer.zoomIn')} title={t('viewer.zoomIn')}>
              <ZoomIn />
            </button>
          </div>
        )}
        {turning.id === item.rec.id && turning.progress !== null && item.rec.type === 'video' && (
          <div className="status">
            <span>
              <Loader2 size={14} className="spin" /> {t('rotate.saving', { percent: fmt.percent(turning.progress) })}
            </span>
          </div>
        )}
      </div>
      {showInfo && <InfoPanel key={item.rec.id} item={item} />}
      {confirmDelete && (
        <ConfirmDialog
          title={t('viewer.deleteTitle', { name: item.rec.name })}
          text={t('viewer.deleteText')}
          confirmLabel={t('viewer.delete')}
          danger
          onConfirm={async () => {
            // Show the next item (or the previous one at the end) once deleted.
            const after = ids[index + 1] ?? ids[index - 1] ?? null
            await trashMedia(item.rec.id)
            set({ viewerId: after })
          }}
          onClose={() => setConfirmDelete(false)}
        />
      )}
    </div>
  )
}

function useObjectUrl() {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
  return [url, (blob: Blob) => setUrl(URL.createObjectURL(blob))] as const
}

/**
 * Shares the original file with another app (WhatsApp, mail…) through the phone's or
 * computer's Share menu; where there is none, the file is downloaded instead.
 */
function ShareButton({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const { rec } = item
  const [progress, setProgress] = useState<number | null>(null)
  // Downloaded, but the browser no longer counts the first tap (iPhone after a long
  // download): a second tap shares it.
  const [ready, setReady] = useState<File | null>(null)
  // A computer without a Share menu for files: WhatsApp Web, the file saved to attach it there.
  const [desktop, setDesktop] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  /** WhatsApp Web opens (in the tap, or the browser blocks it) while the file is saved, to attach it there. */
  const toWhatsappWeb = async () => {
    window.open('https://web.whatsapp.com/', '_blank', 'noopener')
    setDesktop(false)
    abort.current = new AbortController()
    setProgress(0)
    try {
      saveToDevice(await loadOriginal(rec, setProgress, abort.current.signal), rec.name)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        console.warn('[MyMedia] share download failed', e)
        app().set({ toast: { key: 'viewer.shareFailed' } })
      }
    } finally {
      setProgress(null)
    }
  }

  const share = async (file: File) => {
    setReady(null)
    if (!navigator.canShare?.({ files: [file] })) {
      const url = URL.createObjectURL(file)
      const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      return
    }
    try {
      await navigator.share({ files: [file], title: file.name })
    } catch (e) {
      const name = (e as Error).name
      if (name === 'NotAllowedError') setReady(file)
      else if (name !== 'AbortError') {
        console.warn('[MyMedia] share failed', e)
        app().set({ toast: { key: 'viewer.shareFailed' } })
      }
    }
  }

  const start = async () => {
    if (progress !== null) return abort.current?.abort()
    if (!navigator.canShare?.({ files: [new File([''], rec.name, { type: rec.mimeType || 'image/jpeg' })] })) return setDesktop(true)
    abort.current = new AbortController()
    setProgress(0)
    try {
      const blob = await loadOriginal(rec, setProgress, abort.current.signal)
      setProgress(null)
      await share(new File([blob], rec.name, { type: blob.type || rec.mimeType }))
    } catch (e) {
      setProgress(null)
      if ((e as Error).name !== 'AbortError') {
        console.warn('[MyMedia] share download failed', e)
        app().set({ toast: { key: 'viewer.shareFailed' } })
      }
    }
  }

  const label = progress !== null ? t('viewer.sharePreparing', { percent: fmt.percent(progress) }) : t('viewer.share')
  return (
    <>
      <button className="icon-btn" onClick={() => void start()} aria-label={label} title={label}>
        {progress !== null ? <Loader2 className="spin" /> : <Share2 />}
      </button>
      {desktop && (
        <Modal title={t('viewer.share')} onClose={() => setDesktop(false)}>
          <p className="hint">{t('viewer.shareDesktopHint')}</p>
          <div className="actions">
            <button className="btn ghost" onClick={() => setDesktop(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" onClick={() => void toWhatsappWeb()}>
              <MessageCircle size={16} /> {t('viewer.shareWhatsappWeb')}
            </button>
          </div>
        </Modal>
      )}
      {ready && (
        <Modal title={t('viewer.share')} onClose={() => setReady(null)}>
          <p>{t('viewer.shareReady')}</p>
          <div className="actions">
            <button className="btn ghost" onClick={() => setReady(null)}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" onClick={() => void share(ready)}>
              <Share2 size={16} /> {t('viewer.share')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

/**
 * A document (scanned paper, letter…): its first page as Google shows it, and the button that opens the
 * whole document in Google Drive's viewer (every page, zoom, print, download).
 */
function DocumentStage({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const { rec } = item
  const [failed, setFailed] = useState(false)
  const page = rec.thumbnailLink && !failed ? sizedThumbnailLink(rec.thumbnailLink, 1600) : null
  const open = rec.webViewLink ?? `https://drive.google.com/file/d/${rec.id}/view`
  return (
    <div className="doc-stage">
      {page ? (
        <img className="doc-page" src={page} alt={rec.name} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <FileText size={96} aria-hidden="true" />
      )}
      <a className="btn primary" href={open} target="_blank" rel="noreferrer">
        <ExternalLink size={16} /> {t('viewer.openDocument')}
      </a>
    </div>
  )
}

/** A sound: streamed like a video; downloaded whole where that is not possible. */
function AudioStage({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const { rec } = item
  const type = audioMime(rec.mimeType, rec.name)
  const [src, setSrc] = useState<string | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const blobUrl = useRef<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  const download = useCallback(async () => {
    const ctrl = (abort.current = new AbortController())
    setSrc(null)
    setProgress(0)
    try {
      const blob = await downloadBlob(rec.id, setProgress, ctrl.signal)
      if (ctrl.signal.aborted) return
      blobUrl.current = URL.createObjectURL(new Blob([blob], { type }))
      setSrc(blobUrl.current)
    } catch {
      if (!ctrl.signal.aborted) setFailed(true)
    } finally {
      setProgress(null)
    }
  }, [rec.id, type])

  useEffect(() => {
    let live = true
    void streamUrl({ ...rec, mimeType: type })
      .catch(() => null)
      .then((url) => {
        if (!live) return
        if (url) setSrc(url)
        else void download()
      })
    return () => {
      live = false
      abort.current?.abort()
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current)
      blobUrl.current = null
      // Closed or another media: the service worker stops downloading this one.
      const c = new BroadcastChannel(VIDEO_CHANNEL)
      c.postMessage({ stop: rec.id })
      c.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.id])

  return (
    <div className="doc-stage">
      <Music size={96} aria-hidden="true" />
      <bdi>{rec.name}</bdi>
      {src && !failed && (
        // Streaming refused (e.g. token being renewed): downloaded instead; then not a sound this browser plays.
        <audio src={src} controls autoPlay onError={() => (blobUrl.current ? setFailed(true) : void download())} />
      )}
      {progress !== null && <span>{t('viewer.downloading', { percent: fmt.percent(progress) })}</span>}
      {failed && (
        <>
          <span>{t('viewer.cannotPlayAudio')}</span>
          <a className="btn primary" href={rec.webViewLink ?? `https://drive.google.com/file/d/${rec.id}/view`} target="_blank" rel="noreferrer">
            <ExternalLink size={16} /> {t('viewer.openInDrive')}
          </a>
        </>
      )}
    </div>
  )
}

/** A frame around a face on the photo shown (its box is 0..1 of the picture). */
function FaceFrame({ box, img }: { box: [number, number, number, number]; img: React.RefObject<HTMLImageElement | null> }) {
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useEffect(() => {
    const el = img.current
    if (!el) return
    const measure = () => setRect({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [img])
  if (!rect || !rect.w) return null
  const [x, y, w, h] = box
  // A little room around the face.
  const pad = 0.15
  const left = Math.max(0, x - w * pad)
  const top = Math.max(0, y - h * pad)
  const right = Math.min(1, x + w * (1 + pad))
  const bottom = Math.min(1, y + h * (1 + pad))
  return (
    <div
      className="face-frame"
      aria-hidden="true"
      style={{ left: rect.x + left * rect.w, top: rect.y + top * rect.h, width: (right - left) * rect.w, height: (bottom - top) * rect.h }}
    />
  )
}

function PhotoStage({ item, turned }: { item: LibraryItem; turned: boolean }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const placeholder = cachedThumbUrl(item.rec.id)
  const [preview, setPreview] = useObjectUrl()
  const [loaded, setLoaded] = useState(false)
  const [original, setOriginal] = useObjectUrl()
  const [originalShown, setOriginalShown] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const previewImg = useRef<HTMLImageElement>(null)
  const originalImg = useRef<HTMLImageElement>(null)
  // Opened from a face ("Is it X?"): that face is framed on the photo.
  const faceBox = useApp((s) => s.viewerFaces?.[item.rec.id])
  // Small photos: the preview already is the original. HEIC: browsers cannot show it.
  const wantOriginal = showable(item.rec) && !previewIsOriginal(item.rec)

  async function fetchOriginal() {
    abort.current = new AbortController()
    setProgress(0)
    try {
      setOriginal(await loadOriginal(item.rec, setProgress, abort.current.signal))
    } catch {
      // cancelled (another photo) or offline: the preview stays
    } finally {
      setProgress(null)
    }
  }

  useEffect(() => {
    let alive = true
    loadPreview(item.rec).then((b) => alive && b && setPreview(b))
    // Full quality at once, except when the phone asks to save data.
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    if (wantOriginal && !saveData) void fetchOriginal()
    return () => {
      alive = false
      abort.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.rec.id])

  const alt = item.meta?.description ?? item.rec.name
  return (
    <>
      {placeholder && !loaded && <img className="placeholder" src={placeholder} alt="" referrerPolicy="no-referrer" />}
      {/* The preview stays until the full-quality photo is ready, then gives way to it. */}
      {preview && !originalShown && <img ref={previewImg} src={preview} alt={alt} onLoad={() => setLoaded(true)} />}
      {original && !failed && (
        <img
          ref={originalImg}
          src={original}
          alt={alt}
          className={originalShown ? '' : 'loading-original'}
          onLoad={() => {
            setLoaded(true)
            setOriginalShown(true)
          }}
          onError={() => setFailed(true)}
        />
      )}
      {faceBox && loaded && !turned && <FaceFrame box={faceBox} img={originalShown ? originalImg : previewImg} />}
      <div className="status">
        {progress !== null ? (
          <span>{t('viewer.loadingOriginal', { percent: fmt.percent(progress) })}</span>
        ) : failed ? (
          <span>{t('viewer.cannotShow')}</span>
        ) : wantOriginal && !original ? (
          <button className="btn" onClick={fetchOriginal}>
            <Maximize2 size={16} /> {t('viewer.original')}
          </button>
        ) : null}
      </div>
    </>
  )
}

/** Wi-Fi or a wired connection: no need to wait before playing (where the browser tells). */
function fastConnection(): boolean {
  const type = (navigator as Navigator & { connection?: { type?: string } }).connection?.type
  return type === 'wifi' || type === 'ethernet'
}

/** Without news from the service worker this long, the video just plays. */
const NO_NEWS_MS = 4000
/** The speed is measured over at least this long before deciding. */
const MEASURE_MS = 1500

/**
 * On mobile data: the video loads, paused, until the rest will arrive before
 * it is needed, then plays without stopping. Returns the share loaded of
 * what is needed, null when playing (or not waiting).
 */
function useBufferBeforePlay(
  video: React.RefObject<HTMLVideoElement | null>,
  id: string,
  durationMs: number | undefined,
  active: boolean,
): number | null {
  const [share, setShare] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!active) return
    let done = false
    let first: { at: number; loaded: number } | null = null
    const start = () => {
      if (done) return
      done = true
      setPlaying(true)
      // Refused (e.g. iPhone, not right after a tap): the controls are there.
      video.current?.play().catch(() => undefined)
    }
    const timer = setTimeout(() => !first && start(), NO_NEWS_MS)
    const channel = new BroadcastChannel(VIDEO_CHANNEL)
    channel.onmessage = (e: MessageEvent<VideoProgress>) => {
      const { id: of, loaded, size } = e.data
      if (of !== id || done) return
      if (loaded >= size) return start()
      const now = Date.now()
      if (!first) first = { at: now, loaded }
      const elapsed = (now - first.at) / 1000
      if (elapsed * 1000 < MEASURE_MS) return
      const rate = (loaded - first.loaded) / elapsed
      const d = video.current?.duration
      const duration = d && Number.isFinite(d) ? d : (durationMs ?? 0) / 1000
      const needed = bytesBeforePlay(size, rate, duration)
      if (loaded >= needed) start()
      else setShare(loaded / needed)
    }
    // The user pressed play: they decide.
    const v = video.current
    const onPlay = () => {
      done = true
      setPlaying(true)
    }
    v?.addEventListener('play', onPlay)
    return () => {
      done = true
      clearTimeout(timer)
      channel.close()
      v?.removeEventListener('play', onPlay)
    }
  }, [video, id, durationMs, active])
  return active && !playing ? share : null
}

function VideoStage({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const poster = cachedThumbUrl(item.rec.id)
  const [src, setSrc] = useObjectUrl()
  const [stream, setStream] = useState<string | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  // AVI: no browser plays it; its preview and Google Drive's player instead.
  const [failed, setFailed] = useState(() => !canPlayVideo(item.rec.mimeType, item.rec.name))
  const readOnly = useApp((s) => s.readOnly)
  const [converting, setConverting] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const videoRef = useRef<HTMLVideoElement | null>(null)
  // Closed or another photo: the service worker stops downloading this video.
  useEffect(() => {
    const id = item.rec.id
    return () => {
      const c = new BroadcastChannel(VIDEO_CHANNEL)
      c.postMessage({ stop: id })
      c.close()
    }
  }, [item.rec.id])
  const [buffered] = useState(() => !fastConnection())
  const waiting = useBufferBeforePlay(videoRef, item.rec.id, item.rec.durationMs, !!stream && buffered)

  async function download() {
    abort.current = new AbortController()
    setProgress(0)
    try {
      setSrc(await downloadBlob(item.rec.id, setProgress, abort.current.signal))
    } catch {
      // cancelled or failed: stay on the poster
    } finally {
      setProgress(null)
    }
  }

  // An MP4 whose picture no browser decodes (MPEG-4 Part 2 of old cameras): only its sound would play, on a black
  // screen. Its preview and Google Drive's player instead, like an AVI.
  function undecodable(e: SyntheticEvent<HTMLVideoElement>) {
    const v = e.currentTarget
    if (v.videoWidth === 0 && v.videoHeight === 0) {
      v.pause()
      setStream(null)
      setFailed(true)
    }
  }

  async function play() {
    // Streaming plays at once; downloading everything first is the fallback.
    const url = await streamUrl(item.rec)
    if (url) setStream(url)
    else await download()
  }

  if (stream && !failed)
    return (
      <>
        <video
          ref={videoRef}
          src={stream}
          poster={poster}
          controls
          autoPlay={!buffered}
          preload="auto"
          playsInline
          onLoadedMetadata={undecodable}
          onError={() => {
            // Streaming refused (e.g. token being renewed): download instead.
            setStream(null)
            void download()
          }}
        />
        {waiting !== null && (
          <div className="status">
            <span>{t('viewer.buffering', { percent: fmt.percent(waiting) })}</span>
          </div>
        )}
      </>
    )
  if (src && !failed)
    return <video src={src} controls autoPlay playsInline onLoadedMetadata={undecodable} onError={() => setFailed(true)} />
  return (
    <>
      {poster && <img className="placeholder" src={poster} alt="" style={{ filter: 'none', opacity: 1 }} />}
      {progress === null && !failed && (
        <button className="center-play" onClick={play} aria-label={t('gallery.video')}>
          <Play size={34} className="flip-rtl" />
        </button>
      )}
      <div className="status">
        {progress !== null && <span>{t('viewer.downloading', { percent: fmt.percent(progress) })}</span>}
        {failed && (
          <span>
            {t('viewer.cannotPlay')}{' '}
            {item.rec.webViewLink && (
              <a href={item.rec.webViewLink} target="_blank" rel="noreferrer">
                {t('viewer.openInDrive')}
              </a>
            )}
            {!readOnly && !isPhone() && (
              <>
                {' '}
                <button className="btn" onClick={() => setConverting(true)}>{t('makeVideo.convertButton')}</button>
              </>
            )}
          </span>
        )}
      </div>
      {converting && createPortal(
        <MakeVideoDialog mode="convert" recs={[item.rec]} onClose={() => setConverting(false)} onTrashed={() => app().set({ viewerId: null })} />,
        document.body,
      )}
    </>
  )
}

function InfoPanel({ item }: { item: LibraryItem }) {
  const provenance = useProvenanceLabel()
  const { t } = useTranslation()
  const fmt = useFormat()
  const { rec, meta, place } = item
  const readOnly = useApp((s) => s.readOnly)
  const set = useApp((s) => s.set)
  const setFilters = useApp((s) => s.setFilters)
  const people = usePeopleContext()
  const openPerson = useOpenPerson()
  const faces = people?.facesOfMedia.get(rec.id) ?? []
  const namedPeople = useMemo(
    () => [...(people?.named ?? [])].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    [people],
  )
  // The face being given a new name here, and the name typed.
  const [naming, setNaming] = useState<string | null>(null)
  // The face whose person is being chosen.
  const [picking, setPicking] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [dating, setDating] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [sourcing, setSourcing] = useState(false)
  const giveName = async (f: (typeof faces)[number]) => {
    const name = newName.trim()
    if (!name) return
    const p = f.personId ? people?.byId.get(f.personId) : undefined
    // A group without a name is named (all its faces); a named face becomes this new person.
    if (p && !p.name) await namePerson(p.id, name)
    else await namePerson(await splitFaces([f.id]), name)
    setNaming(null)
    setNewName('')
  }

  return (
    <aside className="info-panel">
      <dl>
        <dt>{t('viewer.fileName')}</dt>
        <dd style={{ overflowWrap: 'anywhere' }}>
          <bdi>{rec.name}</bdi>
          {!readOnly && (
            <button className="icon-btn small" onClick={() => setRenaming(true)} aria-label={t('viewer.rename')} title={t('viewer.rename')}>
              <Pencil size={14} />
            </button>
          )}
          {renaming && <RenameDialog rec={rec} onClose={() => setRenaming(false)} />}
        </dd>
        <dt>{t('viewer.date')}</dt>
        <dd>
          {fmt.dateTime(rec.takenAt)}
          {!readOnly && (
            <button
              className="icon-btn small"
              onClick={() => setDating(true)}
              aria-label={t('dates.change')}
              title={t('dates.change')}
            >
              <Pencil size={14} />
            </button>
          )}
          {dating && <DateDialog recs={[rec]} onClose={() => setDating(false)} onDone={() => setDating(false)} />}
        </dd>
        {meta?.group && (
          <>
            <dt>{t('viewer.group')}</dt>
            <dd>
              <bdi>{meta.group}</bdi>
            </dd>
          </>
        )}
        {meta?.imported && (
          <>
            <dt>{t('viewer.imported')}</dt>
            <dd>
              {meta.imported.path ? (
                <bdi dir="ltr" style={{ overflowWrap: 'anywhere' }}>
                  {meta.imported.path}
                </bdi>
              ) : (
                <bdi>{provenance.sourceName(meta.imported)}</bdi>
              )}
              {meta.imported.via === 'katia' && <span className="hint"> · {t('provenance.katiaFolder')}</span>}
              {!readOnly && !meta.imported.via && (
                <button className="icon-btn small" onClick={() => setSourcing(true)} aria-label={t('viewer.editSource')} title={t('viewer.editSource')}>
                  <Pencil size={14} />
                </button>
              )}
              {sourcing && (
                <PromptDialog
                  title={t('viewer.editSource')}
                  label={t('viewer.sourceLabel')}
                  initial={meta.imported.path ?? meta.imported.from}
                  onSubmit={(path) => updateMeta(rec.id, { imported: { ...meta.imported!, from: meta.imported!.from || lastFolder(path), path } })}
                  onClose={() => setSourcing(false)}
                />
              )}
            </dd>
            {meta.imported.on && (
              <>
                <dt>{t('viewer.importedOn')}</dt>
                <dd>{fmt.date(`${meta.imported.on}T12:00:00`)}</dd>
              </>
            )}
          </>
        )}
        <dt>{t('viewer.size')}</dt>
        <dd>{fmt.bytes(rec.size)}</dd>
        {rec.width && rec.height ? (
          <>
            <dt>{t('viewer.dimensions')}</dt>
            <dd dir="ltr" style={{ textAlign: 'start' }}>
              {fmt.number(rec.width)} × {fmt.number(rec.height)}
            </dd>
          </>
        ) : null}
        {rec.durationMs ? (
          <>
            <dt>{t('viewer.duration')}</dt>
            <dd>{fmt.duration(rec.durationMs)}</dd>
          </>
        ) : null}
        <dt>{t('viewer.category')}</dt>
        <dd>
          <bdi>{place.category ?? t('nav.unfiled')}</bdi>
        </dd>
        {place.album && (
          <>
            <dt>{t('viewer.album')}</dt>
            <dd>
              {place.album.split(ALBUM_SEPARATOR).map((p, i) => (
                <span key={i}>
                  {i > 0 && ' / '}
                  <bdi>{p}</bdi>
                </span>
              ))}
            </dd>
          </>
        )}
        {meta?.source && (
          <>
            <dt>{t('classify.source')}</dt>
            <dd>
              {t(`classify.sources.${meta.source}`)}
              {meta.confidence != null && meta.source !== 'folder' && meta.source !== 'manual' ? ` · ${fmt.percent(meta.confidence)}` : ''}
              {meta.auto && <span className="tag auto">{t('classify.autoTag')}</span>}
              {meta.toCheck && !meta.novel && <span className="tag warn">{t('classify.toCheck')}</span>}
            </dd>
          </>
        )}
        <dt>{t('compress.status')}</dt>
        <dd>
          {meta?.compression?.status === 'compressed' && meta.compression.sizeBefore
            ? t('compress.statusDone', { before: fmt.bytes(meta.compression.sizeBefore), after: fmt.bytes(meta.compression.sizeAfter ?? rec.size) })
            : t(`compress.statusLabel.${meta?.compression?.status ?? (rec.appProperties?.mymedia_compressed ? 'compressed' : 'not')}`)}
        </dd>
      </dl>
      {faces.length > 0 && (
        <>
          <div className="hint">{t('faces.inThisPhoto')}</div>
          <div className="info-faces">
            {faces.map((f) => {
              const p = f.personId ? people?.byId.get(f.personId) : undefined
              return (
                <div key={f.id} className={`info-face ${f.personId ? '' : 'unknown'}`}>
                  <button
                    onClick={() => {
                      if (!p) return
                      // Read-only: the person's photos (nothing to change about them).
                      if (!readOnly) return openPerson(p.id)
                      setFilters({ personId: p.id, categoryId: null, albumId: null, provenance: null })
                      set({ viewerId: null, viewerFaces: null })
                    }}
                    disabled={!p || (readOnly && !p.name)}
                    title={p?.name ?? (readOnly ? undefined : t('faces.nameIt'))}
                  >
                    <FaceImg face={f} size={48} />
                    <span>{p?.name ? <bdi>{p.name}</bdi> : f.personId ? '?' : t('faces.unknownFace')}</span>
                  </button>
                  {!readOnly && (
                    <button className="btn face-pick" onClick={() => setPicking(f.id)}>
                      {t('faces.itIs')}
                    </button>
                  )}
                  {picking === f.id && (
                    <PersonPicker
                      people={namedPeople.filter((x) => x.id !== p?.id)}
                      canRemove={!!f.personId}
                      onClose={() => setPicking(null)}
                      onPick={async (v) => {
                        setPicking(null)
                        if (v === NEW_PERSON) {
                          setNewName('')
                          setNaming(f.id)
                        }
                        else if (v === NO_PERSON) await removeFaces([f.id])
                        else await assignFaces([f.id], v)
                      }}
                    />
                  )}
                  {naming === f.id && (
                    <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void giveName(f)
                      }}
                    >
                      <input
                        autoFocus
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder={t('faces.namePlaceholder')}
                        aria-label={t('faces.nameIt')}
                        onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setNaming(null))}
                      />
                      <button className="btn primary" type="submit" disabled={!newName.trim()}>
                        {t('common.ok')}
                      </button>
                      <button className="btn ghost" type="button" onClick={() => setNaming(null)}>
                        {t('common.cancel')}
                      </button>
                    </form>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      <PeopleByHand item={item} />
      <DownloadButtons item={item} />
      {readOnly ? (
        <dl>
          <dt>{t('viewer.origin')}</dt>
          <dd>{t(`origin.${meta?.origin ?? 'unknown'}`)}</dd>
          {meta?.description && (
            <>
              <dt>{t('viewer.description')}</dt>
              <dd dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
                {meta.description}
              </dd>
            </>
          )}
        </dl>
      ) : (
        <InfoEdit item={item} />
      )}
    </aside>
  )
}

/** The people named by hand on this photo or video (no face needed): shown, added, taken off. */
function PeopleByHand({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const { rec, meta } = item
  const readOnly = useApp((s) => s.readOnly)
  const set = useApp((s) => s.set)
  const setFilters = useApp((s) => s.setFilters)
  const people = usePeopleContext()
  /** Without the people, there is no page to open. */
  const enabled = useApp((s) => s.settings.facesEnabled)
  const [adding, setAdding] = useState<'pick' | 'new' | null>(null)
  const names = meta?.peopleManual ?? []
  // Those not on this photo yet, by their face or by hand.
  const others = (people?.named ?? []).filter((p) => !p.mediaIds.has(rec.id) && !hasName(names, p.name!))
  if (readOnly && !names.length) return null
  const open = async (name: string) => {
    const known = people?.named.find((p) => personKey(p.name!) === personKey(name))
    if (!known && readOnly) return
    // A name given before names had their own page: it gets one now.
    const id = known?.id ?? (await personNamed(name)).id
    setFilters({ personId: id, categoryId: null, albumId: null, provenance: null })
    set({ viewerId: null, viewerFaces: null })
  }
  return (
    <div className="by-hand">
      {names.length > 0 && <div className="hint">{t('faces.byHand')}</div>}
      <div className="chip-list">
        {names.map((n) => (
          <span key={n} className="chip">
            <button className="name" disabled={!enabled} onClick={() => void open(n)} title={t('faces.seeTheirPhotos', { name: n })}>
              <bdi>{n}</bdi>
            </button>
            {!readOnly && (
              <button className="icon-btn small" onClick={() => void removePersonByHand([rec.id], n)} aria-label={t('faces.removeName', { name: n })} title={t('faces.removeName', { name: n })}>
                <X size={14} />
              </button>
            )}
          </span>
        ))}
        {!readOnly && (
          <button className="btn" onClick={() => setAdding(others.length ? 'pick' : 'new')}>
            <UserPlus size={16} /> {t('faces.addPerson')}
          </button>
        )}
      </div>
      {adding === 'pick' && (
        <PersonPicker
          title={t('faces.addPerson')}
          people={others}
          canRemove={false}
          onClose={() => setAdding(null)}
          onPick={(v) => {
            if (v === NEW_PERSON) return setAdding('new')
            setAdding(null)
            const name = others.find((p) => p.id === v)?.name
            if (name) void addPersonByHand([rec.id], name)
          }}
        />
      )}
      {adding === 'new' && createPortal(
        <PromptDialog title={t('faces.addPerson')} label={t('faces.namePlaceholder')} onSubmit={(name) => addPersonByHand([rec.id], name)} onClose={() => setAdding(null)} />,
        document.body,
      )}
    </div>
  )
}

/** The file's new name; its extension stays (the file would not open any more without it). */
function RenameDialog({ rec, onClose }: { rec: LibraryItem['rec']; onClose: () => void }) {
  const { t } = useTranslation()
  const ext = /\.[^.\s]{1,5}$/.exec(rec.name)?.[0] ?? ''
  // The names of the other files of the album: two the same could not be told apart.
  const [others, setOthers] = useState<Set<string>>(new Set())
  useEffect(() => {
    db()
      .media.where('folderId')
      .equals(rec.folderId)
      .toArray()
      .then((all) => setOthers(new Set(all.filter((r) => r.id !== rec.id).map((r) => r.name.toLowerCase()))), () => undefined)
  }, [rec.id, rec.folderId])
  const full = (v: string) => (ext && v.toLowerCase().endsWith(ext.toLowerCase()) ? v.slice(0, -ext.length).trim() : v) + ext
  return (
    <PromptDialog
      title={t('viewer.rename')}
      label={ext ? t('viewer.renameLabel', { ext }) : undefined}
      initial={ext ? rec.name.slice(0, -ext.length) : rec.name}
      validate={(v) => (/[\\/:*?"<>|]/.test(v) ? t('viewer.renameChars') : full(v) === ext ? t('folders.invalidName') : others.has(full(v).toLowerCase()) ? t('viewer.renameTaken') : null)}
      onSubmit={(v) => renameMedia(rec.id, full(v))}
      onClose={onClose}
    />
  )
}

/** What can be changed about a media: compress, move, origin, description. */
function InfoEdit({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const lib = useLibraryContext()
  const { rec, meta } = item
  const [moving, setMoving] = useState(false)
  const [compressOpen, setCompressOpen] = useState(false)
  const [newAlbumOpen, setNewAlbumOpen] = useState(false)
  const [description, setDescription] = useState(meta?.description ?? '')
  const saveDescription = () => {
    const value = description.trim()
    if (value !== (meta?.description ?? '')) void updateMeta(rec.id, { description: value || null })
  }
  return (
    <>
      {!rec.appProperties?.mymedia_compressed && isPicture(rec.type) && (
        <button className="btn" style={{ marginBlockEnd: 12 }} onClick={() => setCompressOpen(true)}>
          {t('compress.button')}
        </button>
      )}
      {compressOpen && <CompressDialog mode="manual" title={t('compress.titleFor', { name: rec.name })} items={[rec]} videosOnPhone onClose={() => setCompressOpen(false)} />}
      {lib && (
        <div className="field">
          {t('classify.moveTo')}
          <AlbumTreeChoice
            categories={lib.categories}
            label={t('classify.otherAlbum')}
            disabled={moving}
            exclude={rec.folderId}
            onChoose={async (folderId) => {
              setMoving(true)
              try {
                await chooseFolder(rec.id, folderId)
              } finally {
                setMoving(false)
              }
            }}
          />
        </div>
      )}
      {lib && (
        <button type="button" className="btn" style={{ marginBlockEnd: 12 }} disabled={moving} onClick={() => setNewAlbumOpen(true)}>
          <FolderPlus size={16} /> {t('viewer.newAlbum')}
        </button>
      )}
      {lib && newAlbumOpen && <NewAlbumDialog lib={lib} ids={[rec.id]} onClose={() => setNewAlbumOpen(false)} />}
      <label className="field">
        {t('viewer.origin')}
        <select
          value={meta?.origin ?? 'unknown'}
          disabled={!meta}
          onChange={(e) => void updateMeta(rec.id, { origin: e.target.value as Origin, originManual: true })}
        >
          {ORIGINS.map((o) => (
            <option key={o} value={o}>
              {t(`origin.${o}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {t('viewer.description')}
        <textarea
          dir="auto"
          value={description}
          disabled={!meta}
          placeholder={t('viewer.descriptionPlaceholder')}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={saveDescription}
        />
      </label>
    </>
  )
}

/**
 * Chooses who a face is. Not a <select>: with many people, phones and browsers
 * could not always show the end of its list.
 */
function PersonPicker({ title, people, canRemove, onPick, onClose }: {
  title?: string
  people: { id: string; name?: string | null }[]
  canRemove: boolean
  onPick: (value: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const shown = q ? people.filter((x) => (x.name ?? '').toLocaleLowerCase().includes(q)) : people
  // In the body: the face row's button styles must not apply to the list.
  return createPortal(
    <Modal title={title ?? t('faces.itIs')} onClose={onClose}>
      {people.length > 8 && (
        <input type="search" dir="auto" autoFocus className="person-search" placeholder={t('faces.searchPerson')} value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <div className="person-list">
        {shown.map((x) => (
          <button key={x.id} className="btn ghost" onClick={() => onPick(x.id)}>
            <bdi>{x.name}</bdi>
          </button>
        ))}
        <button className="btn ghost" onClick={() => onPick(NEW_PERSON)}>
          {t('faces.itIsNew')}
        </button>
        {/* Not known and not wanted: out of its group, never grouped or asked again. */}
        {canRemove && (
          <button className="btn ghost" onClick={() => onPick(NO_PERSON)}>
            {t('faces.itIsNobody')}
          </button>
        )}
      </div>
    </Modal>,
    document.body,
  )
}

/**
 * The toolbar's ⬇: saves the file to the device at once; for a compressed photo, asks first which one
 * (the compressed version or the original), with the details' buttons.
 */
function DownloadIconButton({ item }: { item: LibraryItem }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const { rec } = item
  const readOnly = useApp((s) => s.readOnly)
  const compressed = !!rec.appProperties?.mymedia_compressed && !readOnly
  const [asking, setAsking] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  async function start() {
    if (progress !== null) return abort.current?.abort()
    const ctrl = (abort.current = new AbortController())
    setProgress(0)
    try {
      // The choice only while Drive still keeps the original; else the compressed version, at once.
      if (compressed && (await originalRevision(rec))) {
        if (!ctrl.signal.aborted) setAsking(true)
        return
      }
      saveToDevice(await loadOriginal(rec, setProgress, ctrl.signal), rec.name)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        console.warn('[MyMedia] download failed', e)
        app().set({ toast: { key: 'viewer.downloadFailed' } })
      }
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  const label = progress !== null ? t('viewer.downloading', { percent: fmt.percent(progress) }) : t('viewer.downloadTitle')
  return (
    <>
      <button className="icon-btn" onClick={() => void start()} aria-label={label} title={label}>
        {progress !== null ? <Loader2 className="spin" /> : <Download />}
      </button>
      {asking && (
        <Modal title={t('viewer.downloadTitle')} onClose={() => setAsking(false)}>
          <DownloadButtons item={item} kept />
        </Modal>
      )}
    </>
  )
}

/** A file saved to the device ("Downloads"), named `name`. */
function saveToDevice(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov' }

/** The name with the extension of its content's type (an original HEIC kept under a compressed ".jpg"'s name). */
function nameFor(name: string, type: string): string {
  const ext = EXT[type]
  if (!ext || name.toLowerCase().endsWith(`.${ext}`) || (ext === 'jpg' && /\.jpe?g$/i.test(name))) return name
  return `${name.replace(/\.[^.]+$/, '')}.${ext}`
}

/**
 * Details → "Download": the file as it is in MyMedia; for a compressed one also "Download the original", while
 * Google Drive keeps it (an older version of the file).
 */
function DownloadButtons({ item, kept: knownKept }: { item: LibraryItem; kept?: boolean }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const { rec } = item
  const readOnly = useApp((s) => s.readOnly)
  const maybeCompressed = !!rec.appProperties?.mymedia_compressed && !readOnly
  // Whether Google Drive still keeps the original (null: being checked): the choice only then.
  const [kept, setKept] = useState<boolean | null>(knownKept ?? (maybeCompressed ? null : false))
  useEffect(() => {
    if (knownKept !== undefined || !maybeCompressed) return
    let live = true
    void originalRevision(rec).then((r) => live && setKept(!!r))
    return () => {
      live = false
    }
  }, [rec, knownKept, maybeCompressed])
  const compressed = maybeCompressed && kept === true
  const [busy, setBusy] = useState<'file' | 'original' | null>(null)
  const [progress, setProgress] = useState(0)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  if (rec.type === 'document') return null

  async function run(which: 'file' | 'original') {
    if (busy) return abort.current?.abort()
    const ctrl = (abort.current = new AbortController())
    setBusy(which)
    setProgress(0)
    try {
      if (which === 'file') {
        const blob = await loadOriginal(rec, setProgress, ctrl.signal)
        saveToDevice(blob, rec.name)
      } else {
        const r = await originalOf(rec, ctrl.signal)
        if (r.current) app().set({ toast: { key: 'viewer.noOriginal' } })
        else saveToDevice(r.blob, nameFor(rec.name, r.blob.type))
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        console.warn('[MyMedia] download failed', e)
        app().set({ toast: { key: 'viewer.downloadFailed' } })
      }
    }
    abort.current = null
    setBusy(null)
  }

  const button = (which: 'file' | 'original', label: string) => (
    <button className="btn small" onClick={() => void run(which)} disabled={!!busy && busy !== which}>
      {busy === which ? <Loader2 size={14} className="spin" /> : <Download size={14} />}{' '}
      {busy === which ? (which === 'file' && progress ? t('viewer.downloading', { percent: fmt.percent(progress) }) : t('common.cancel')) : label}
    </button>
  )
  return (
    <p className="row">
      {button('file', compressed ? t('viewer.downloadCompressed', { size: fmt.bytes(rec.size || 0) }) : t('viewer.download', { size: fmt.bytes(rec.size || 0) }))}
      {maybeCompressed && kept === null && <Loader2 size={14} className="spin" aria-hidden="true" />}
      {compressed && button('original', t('viewer.downloadOriginal', { size: fmt.bytes(Number(rec.appProperties?.mymedia_original_size) || 0) }))}
    </p>
  )
}
