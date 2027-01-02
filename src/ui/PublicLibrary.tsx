// A MyMedia shared by a link (Share → "Share by a link"): shown to anyone who has the link, without
// signing in. Drive gives the files of a folder set to "anyone with the link" to MyMedia Free's API key
// (no account, so no place among the full door's 100). Read-only: albums, photos, videos, dates.

import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, FileText, Folder, Loader2, MessageCircle, Music, Play, Share2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadConfig } from '../config'
import { useFormat } from '../i18n/format'
import { FOLDER_MIME, mediaTypeOf, type MediaType } from '../lib/media'
import { mediaShareLink } from '../lib/publicLink'
import { LanguageSwitch } from './SignIn'

const API = 'https://www.googleapis.com/drive/v3'
const FILE_FIELDS = 'id,name,mimeType,thumbnailLink,createdTime,properties,imageMediaMetadata(time)'
const FIELDS = `nextPageToken,files(${FILE_FIELDS})`

interface PubFile {
  id: string
  name: string
  mimeType: string
  thumbnailLink?: string
  createdTime?: string
  properties?: Record<string, string>
  imageMediaMetadata?: { time?: string }
  /** From a person's list: its thumbnail is asked to Drive's API (thumbnailsOf), never by the plain address. */
  listed?: boolean
}

class Gone extends Error {}

async function read<T>(path: string, key: string): Promise<T> {
  const r = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`)
  if (r.status === 404 || r.status === 403 || r.status === 401) throw new Gone(String(r.status))
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
  return (await r.json()) as T
}

/** Everything directly in a folder (every page). */
async function children(id: string, key: string): Promise<PubFile[]> {
  const out: PubFile[] = []
  let page: string | undefined
  do {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`)
    const r = await read<{ files: PubFile[]; nextPageToken?: string }>(
      `/files?q=${q}&pageSize=1000&fields=${encodeURIComponent(FIELDS)}${page ? `&pageToken=${page}` : ''}`,
      key,
    )
    out.push(...r.files)
    page = r.nextPageToken
  } while (page)
  return out
}

const isFolder = (f: PubFile) => f.mimeType === FOLDER_MIME
const isMedia = (f: PubFile) => mediaTypeOf(f.mimeType, f.name) !== null
const isDocument = (f: PubFile) => mediaTypeOf(f.mimeType, f.name) === 'document'
const isVideo = (f: PubFile) => f.mimeType.startsWith('video/')
const isAudio = (f: PubFile) => mediaTypeOf(f.mimeType, f.name) === 'audio'
type Kind = MediaType
const KINDS: Kind[] = ['photo', 'video', 'document', 'audio']
const kindOf = (f: PubFile): Kind => mediaTypeOf(f.mimeType, f.name) ?? 'photo'

// By year is the default; a new key so the choices made before it was ("All" by default) don't keep it away.
const BY_YEAR = 'mymedia-public-by-year-2'

/** The media in groups of one year, newest first (they come sorted by date); those without a date last. */
function yearGroups(media: PubFile[]): { year: string; start: number; items: PubFile[] }[] {
  const groups: { year: string; start: number; items: PubFile[] }[] = []
  media.forEach((f, i) => {
    const year = /^\d{4}/.test(takenAt(f)) ? takenAt(f).slice(0, 4) : ''
    const last = groups[groups.length - 1]
    if (last?.year === year) last.items.push(f)
    else groups.push({ year, start: i, items: [f] })
  })
  return groups
}

/** The date the photo was taken, as MyMedia knows it (its public label), else the camera's, else the upload. */
function takenAt(f: PubFile): string {
  const own = f.properties?.mymedia_date_set ?? f.properties?.mymedia_taken
  if (own) return own
  const exif = f.imageMediaMetadata?.time?.replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T')
  return exif ?? f.createdTime ?? ''
}

/** A size of Google's preview (the link ends with "=s220"); a public file's preview needs no account. */
const sized = (f: PubFile, px: number): string | undefined =>
  f.thumbnailLink ? f.thumbnailLink.replace(/=s\d+(-c)?$/, `=s${px}`) : f.listed ? undefined : `https://drive.google.com/thumbnail?id=${f.id}&sz=w${px}`

/** The phone can send a file to another app (WhatsApp, mail…): Android, iPhone, some computers. */
function canShareFiles(): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([''], 'x.jpg', { type: 'image/jpeg' })] })
  } catch {
    return false
  }
}

/**
 * "Share" on an open photo or video: the file itself to another app (the phone's share menu), else
 * download it or send a link that shows this file only.
 */
function ShareMedia({ file, apiKey }: { file: PubFile; apiKey: string }) {
  const { t } = useTranslation()
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'menu'>('idle')
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const got = useRef<{ id: string; file: File } | null>(null)
  const link = mediaShareLink(file.id)

  useEffect(() => {
    setState('idle')
    setFailed(false)
  }, [file.id])

  /** The original, read once (the same photo shared again is not downloaded again). */
  async function original(): Promise<File> {
    if (got.current?.id === file.id) return got.current.file
    const r = await fetch(`${API}/files/${file.id}?alt=media&key=${encodeURIComponent(apiKey)}`)
    if (!r.ok) throw new Error(String(r.status))
    const blob = await r.blob()
    const f = new File([blob], file.name, { type: blob.type || file.mimeType })
    got.current = { id: file.id, file: f }
    return f
  }

  async function send(f: File) {
    try {
      await navigator.share({ files: [f], title: file.name })
      setState('idle')
    } catch (e) {
      const name = (e as Error).name
      // The download took too long for the browser: one more tap sends it at once.
      if (name === 'NotAllowedError') setState('ready')
      else if (name === 'AbortError') setState('idle')
      else setState('menu')
    }
  }

  async function tap() {
    if (state === 'menu') return setState('idle')
    if (!canShareFiles()) return setState('menu')
    if (got.current?.id === file.id) return send(got.current.file)
    setState('loading')
    try {
      await send(await original())
    } catch {
      setState('menu')
    }
  }

  async function download() {
    setFailed(false)
    try {
      const f = await original()
      const url = URL.createObjectURL(f)
      const a = document.createElement('a')
      a.href = url
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      setFailed(true)
    }
  }

  return (
    <>
      <button className="pub-share btn" onClick={() => void tap()} disabled={state === 'loading'} aria-label={t('publicLib.share')} title={t('publicLib.share')}>
        {state === 'loading' ? <Loader2 size={20} className="spin" /> : <Share2 size={20} />}
        {state === 'ready' && <span>{t('publicLib.shareReady')}</span>}
      </button>
      {state === 'menu' && (
        <div className="pub-share-menu">
          <button className="btn" onClick={() => void download()}>
            <Download size={16} /> {t('publicLib.download')}
          </button>
          <button
            className="btn"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }, () => undefined)
            }
          >
            <Copy size={16} /> {copied ? t('share.linkCopied') : t('publicLib.copyPhotoLink')}
          </button>
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={16} /> WhatsApp
          </a>
          {failed && <span className="error-text">{t('publicLib.downloadFailed')}</span>}
        </div>
      )}
    </>
  )
}

/** Several albums chosen together: the link's first page shows them side by side. */
const CHOSEN = '*'

/** The albums of a link of several (those still shared; one stopped since is left out). */
async function chosenAlbums(ids: string[], key: string): Promise<PubFile[]> {
  const got = await Promise.all(
    ids.map((id) =>
      read<PubFile>(`/files/${id}?fields=id,name,mimeType`, key).catch((e) => {
        if (e instanceof Gone) return null
        throw e
      }),
    ),
  )
  const albums = got.filter((f): f is PubFile => !!f)
  if (!albums.length) throw new Gone('404')
  return albums
}

/** One file alone (the link made from an open photo): nothing of its album is read or shown. */
const ONE = '.'

async function oneFile(id: string, key: string): Promise<PubFile[]> {
  const f = await read<PubFile>(`/files/${id}?fields=${encodeURIComponent(FILE_FIELDS)}`, key)
  if (!isMedia(f)) throw new Gone('not a media file')
  return [f]
}

/** One person's photos (a link made from the person's window): their list, read from its file. */
const PERSON = '@'

/** The list of a person shared by a link (share/personLink), as the page's files. */
async function personList(id: string, key: string): Promise<{ name: string; owner: string; files: PubFile[] }> {
  const data = await read<{ format?: string; name?: string; owner?: string; media?: { id: string; name: string; mimeType: string; takenAt: string }[] }>(
    `/files/${id}?alt=media`,
    key,
  )
  if (data.format !== 'mymedia-person' && data.format !== 'mymedia-selection') throw new Gone('format')
  return {
    name: data.name ?? '',
    owner: data.owner ?? '',
    files: (data.media ?? []).map((m) => ({ id: m.id, name: m.name, mimeType: m.mimeType, properties: { mymedia_taken: m.takenAt }, listed: true })),
  }
}

/** Drive's thumbnails of these files (a person's list names them only), a few at a time, reported as they come. */
async function thumbnailsOf(ids: string[], key: string, onSome: (links: Record<string, string>) => void, alive: () => boolean) {
  let next = 0
  let found: Record<string, string> = {}
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    timer = null
    if (!alive() || !Object.keys(found).length) return
    onSome(found)
    found = {}
  }
  const worker = async () => {
    while (next < ids.length && alive()) {
      const id = ids[next++]
      try {
        const f = await read<{ thumbnailLink?: string }>(`/files/${id}?fields=thumbnailLink`, key)
        if (f.thumbnailLink) found[id] = f.thumbnailLink
      } catch {
        // Not shared any more: its square stays empty.
      }
      timer ??= setTimeout(flush, 150)
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  if (timer) clearTimeout(timer)
  flush()
}

export function PublicLibrary({ rootIds, personListId, mediaId }: { rootIds: string[]; personListId?: string; mediaId?: string }) {
  const rootId = mediaId ? ONE : personListId ? PERSON : rootIds.length > 1 ? CHOSEN : rootIds[0]
  const ids = rootIds.join(',')
  const { t } = useTranslation()
  const fmt = useFormat()
  const [key, setKey] = useState<string | null>(null)
  const [path, setPath] = useState<{ id: string; name: string }[]>([])
  const [loaded, setFiles] = useState<PubFile[] | null>(null)
  const [error, setError] = useState<'gone' | 'failed' | 'noKey' | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [person, setPerson] = useState<{ owner: string; files: PubFile[] } | null>(null)
  // By year, or all together: the visitor's choice, kept on this device.
  const [byYear, setByYear] = useState(() => localStorage.getItem(BY_YEAR) !== '0')
  const [kind, setKind] = useState<'all' | Kind>('all')
  // The years' bar stays just under the header, whatever its height.
  const head = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = head.current
    if (!el) return
    const set = () => el.parentElement?.style.setProperty('--pub-head-h', `${el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [error])
  const here = path[path.length - 1]?.id ?? rootId
  // A person's page: its list, completed by the thumbnails as they come.
  const files = here === PERSON ? (person?.files ?? null) : loaded
  // The photo to open at once: the only one of its link, or (links sent before 1.0.214: &photo=…&in=…) one
  // of a shared album, in that album when it is not on the first page.
  const wanted = useRef(mediaId ?? new URLSearchParams(location.search).get('photo'))
  const wantedIn = useRef(mediaId ? null : new URLSearchParams(location.search).get('in'))

  useEffect(() => {
    loadConfig().then((c) => (c.googleApiKey ? setKey(c.googleApiKey) : setError('noKey')))
  }, [])

  // The library's name (its root folder).
  useEffect(() => {
    if (!key) return
    if (personListId) {
      let live = true
      personList(personListId, key).then(
        (p) => {
          if (!live) return
          setPerson(p)
          setPath([{ id: PERSON, name: p.name }])
          document.title = `${p.name} · MyMedia`
          // Each file's thumbnail address, asked to Drive's API: Google refuses the plain address of many at once.
          void thumbnailsOf(
            p.files.map((f) => f.id),
            key,
            (links) => setPerson((cur) => cur && { ...cur, files: cur.files.map((f) => (links[f.id] ? { ...f, thumbnailLink: links[f.id] } : f)) }),
            () => live,
          )
        },
        (e) => live && setError(e instanceof Gone ? 'gone' : 'failed'),
      )
      return () => {
        live = false
      }
    }
    if (rootId === ONE) {
      setPath([{ id: ONE, name: t('app.name') }])
      return
    }
    if (rootId === CHOSEN) {
      setPath([{ id: CHOSEN, name: t('publicLib.albums') }])
      document.title = `${t('publicLib.albums')} · MyMedia`
      return
    }
    read<{ name: string }>(`/files/${rootId}?fields=name`, key).then(
      (f) => {
        setPath([{ id: rootId, name: f.name }])
        document.title = `${f.name} · MyMedia`
      },
      (e) => setError(e instanceof Gone ? 'gone' : 'failed'),
    )
  }, [key, rootId, personListId, t])

  useEffect(() => {
    if (!key || !path.length || here === PERSON) return
    let alive = true
    setFiles(null)
    setOpen(null)
    const listed = mediaId ? oneFile(mediaId, key) : here === CHOSEN ? chosenAlbums(ids.split(','), key) : children(here, key)
    listed.then(
      (f) => alive && setFiles(f),
      (e) => alive && setError(e instanceof Gone ? 'gone' : 'failed'),
    )
    return () => {
      alive = false
    }
  }, [key, here, path.length, ids, mediaId])

  // The album of a photo's link, once the first page is known.
  useEffect(() => {
    const inId = wantedIn.current
    if (!key || path.length !== 1 || !inId) return
    wantedIn.current = null
    if (inId === path[0].id) return
    read<{ name: string }>(`/files/${inId}?fields=name`, key).then(
      (f) => setPath((p) => (p.length === 1 ? [...p, { id: inId, name: f.name }] : p)),
      () => undefined,
    )
  }, [key, path])

  const folders = (files ?? []).filter(isFolder).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const allMedia = (files ?? []).filter(isMedia).sort((a, b) => takenAt(b).localeCompare(takenAt(a)))
  // All, or only the photos, the videos or the documents: only when there are several kinds here.
  const kinds = KINDS.map((k) => ({ kind: k, count: allMedia.filter((f) => kindOf(f) === k).length })).filter((k) => k.count > 0)
  const only = kind !== 'all' && kinds.some((k) => k.kind === kind) ? kind : 'all'
  const media = only === 'all' ? allMedia : allMedia.filter((f) => kindOf(f) === only)

  useEffect(() => {
    const id = wanted.current
    if (!id || !files || wantedIn.current) return
    const i = media.findIndex((f) => f.id === id)
    if (i < 0) return
    wanted.current = null
    setOpen(i)
  }, [files, media])

  const step = useCallback((d: number) => setOpen((i) => (i === null ? null : Math.min(Math.max(i + d, 0), media.length - 1))), [media.length])
  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
      // Right-to-left pages: the arrow keys follow the reading direction.
      const rtl = document.dir === 'rtl'
      if (e.key === 'ArrowRight') step(rtl ? -1 : 1)
      if (e.key === 'ArrowLeft') step(rtl ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, step])

  if (error) {
    return (
      <div className="center-screen">
        <div className="card">
          <img className="logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <h1>{t('app.name')}</h1>
          <p className="error-text">{t(error === 'gone' ? 'publicLib.gone' : 'publicLib.failed')}</p>
          <p>
            <a href="/">{t('publicLib.makeYours')}</a>
          </p>
          <LanguageSwitch />
        </div>
      </div>
    )
  }

  const shown = open === null ? null : media[open]
  const groups = yearGroups(media)
  function chooseByYear(on: boolean) {
    setByYear(on)
    localStorage.setItem(BY_YEAR, on ? '1' : '0')
  }
  const thumb = (f: PubFile, i: number) => (
    <button key={f.id} className="pub-thumb" onClick={() => setOpen(i)} title={fmt.date(takenAt(f) || undefined)}>
      {isAudio(f) ? <Music size={40} aria-hidden="true" /> : <img loading="lazy" src={sized(f, 400)} alt={f.name} referrerPolicy="no-referrer" />}
      {isVideo(f) && <Play className="pub-play" size={22} />}
      {(isDocument(f) || isAudio(f)) && (
        <span className="doc-name">
          {isAudio(f) ? <Music size={12} /> : <FileText size={12} />} <bdi>{f.name}</bdi>
        </span>
      )}
    </button>
  )

  return (
    <div className="pub">
      <header className="pub-head" ref={head}>
        <img className="pub-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
        <div className="pub-title">
          <strong>{path[0]?.name ?? t('app.name')}</strong>
          <span className="hint">{person?.owner ? t('publicLib.personBy', { owner: person.owner }) : t('publicLib.readOnly')}</span>
        </div>
        <a className="btn" href="/">
          {t('publicLib.makeYours')}
        </a>
      </header>

      {path.length > 1 && (
        <nav className="pub-path">
          {path.map((p, i) => (
            <span key={p.id}>
              {i > 0 && <span className="hint"> › </span>}
              {i < path.length - 1 ? (
                <button className="btn" onClick={() => setPath(path.slice(0, i + 1))}>
                  {p.name}
                </button>
              ) : (
                <strong>{p.name}</strong>
              )}
            </span>
          ))}
        </nav>
      )}

      {!files ? (
        <p className="center-screen">
          <Loader2 className="spin" />
        </p>
      ) : (
        <>
          {folders.length > 0 && (
            <div className="pub-folders">
              {folders.map((f) => (
                <button key={f.id} className="btn pub-folder" onClick={() => setPath([...path, { id: f.id, name: f.name }])}>
                  <Folder size={18} /> <bdi>{f.name}</bdi>
                </button>
              ))}
            </div>
          )}
          {media.length > 0 && (
            <div className="pub-count-row">
              <p className="hint pub-count">{t('publicLib.count', { count: media.length })}</p>
              {kinds.length > 1 && (
                <div className="segmented">
                  <button aria-pressed={only === 'all'} onClick={() => setKind('all')}>
                    {t('publicLib.all')} <span className="hint">{allMedia.length}</span>
                  </button>
                  {kinds.map((k) => (
                    <button key={k.kind} aria-pressed={only === k.kind} onClick={() => setKind(k.kind)}>
                      {t(`publicLib.kind.${k.kind}`)} <span className="hint">{k.count}</span>
                    </button>
                  ))}
                </div>
              )}
              {groups.length > 1 && (
                <div className="segmented">
                  <button aria-pressed={!byYear} onClick={() => chooseByYear(false)}>
                    {t('publicLib.all')}
                  </button>
                  <button aria-pressed={byYear} onClick={() => chooseByYear(true)}>
                    {t('publicLib.byYear')}
                  </button>
                </div>
              )}
            </div>
          )}
          {byYear && groups.length > 1 ? (
            <>
              <nav className="pub-years">
                {groups.map((g) => (
                  <button key={g.year} className="btn" onClick={() => document.getElementById(`pub-year-${g.year || 'none'}`)?.scrollIntoView({ behavior: 'smooth' })}>
                    {g.year || t('publicLib.noDate')} <span className="hint">{g.items.length}</span>
                  </button>
                ))}
              </nav>
              {groups.map((g) => (
                <section key={g.year} id={`pub-year-${g.year || 'none'}`} className="pub-year">
                  <h3>
                    {g.year || t('publicLib.noDate')} <span className="hint">{t('publicLib.count', { count: g.items.length })}</span>
                  </h3>
                  <div className="pub-grid">{g.items.map((f, j) => thumb(f, g.start + j))}</div>
                </section>
              ))}
            </>
          ) : (
            <div className="pub-grid">{media.map((f, i) => thumb(f, i))}</div>
          )}
          {!folders.length && !media.length && <p className="hint pub-count">{t('publicLib.empty')}</p>}
        </>
      )}

      {shown && key && (
        <div className="pub-viewer" role="dialog" aria-label={shown.name}>
          <button className="pub-close btn" onClick={() => setOpen(null)} aria-label={t('common.close')}>
            <X size={20} />
          </button>
          {!isDocument(shown) && <ShareMedia file={shown} apiKey={key} />}
          {open! > 0 && (
            <button className="pub-nav pub-prev btn" onClick={() => step(-1)} aria-label={t('publicLib.prev')}>
              <ChevronLeft size={24} />
            </button>
          )}
          {isDocument(shown) ? (
            <div className="doc-stage">
              {shown.thumbnailLink ? <img key={shown.id} className="doc-page" src={sized(shown, 1600)} alt={shown.name} referrerPolicy="no-referrer" /> : <FileText size={96} />}
              <a className="btn primary" href={`https://drive.google.com/file/d/${shown.id}/view`} target="_blank" rel="noreferrer">
                <ExternalLink size={16} /> {t('viewer.openDocument')}
              </a>
            </div>
          ) : isAudio(shown) ? (
            <div className="doc-stage">
              <Music size={96} aria-hidden="true" />
              <audio key={shown.id} src={`${API}/files/${shown.id}?alt=media&key=${encodeURIComponent(key)}`} controls autoPlay />
            </div>
          ) : isVideo(shown) ? (
            <video key={shown.id} src={`${API}/files/${shown.id}?alt=media&key=${encodeURIComponent(key)}`} controls autoPlay playsInline />
          ) : (
            <img key={shown.id} src={sized(shown, 2000)} alt={shown.name} referrerPolicy="no-referrer" />
          )}
          {open! < media.length - 1 && (
            <button className="pub-nav pub-next btn" onClick={() => step(1)} aria-label={t('publicLib.next')}>
              <ChevronRight size={24} />
            </button>
          )}
          <p className="pub-caption">
            <bdi>{shown.name}</bdi>
            {takenAt(shown) && <> · {fmt.date(takenAt(shown))}</>}
          </p>
        </div>
      )}
    </div>
  )
}
