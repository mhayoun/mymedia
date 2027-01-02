// Sharing a folder by a link: the whole library (its root) or one album. Anyone who has the link sees
// that folder and everything in it, without signing in (ui/PublicLibrary), and nothing above it.

import { Copy, Link2, Loader2, MessageCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { useFormat } from '../i18n/format'
import { linkPermission, listPermissions, removePermission, shareWithLink, type Permission } from '../drive/api'
import { MAX_LINK_FOLDERS, personShareLink, publicLink, selectionShareLink } from '../lib/publicLink'
import { confirmedMedia, personShare, personShares, selectionShares, sharePerson, shareSelection, stopPersonShare, stopSelectionShare, type PersonShare, type SelectionShare } from '../share/personLink'
import { foldersAbove, linkSources, StillSharedError } from '../share/stillShared'
import { useApp } from '../store'
import { ConfirmDialog, Modal } from './Dialog'
import { FolderChecklist } from './FolderChecklist'
import { useLibraryContext } from './libraryContext'

/** The link of one folder: create it, copy it, send it, stop it. `album`: the folder is an album (not the whole library). */
export function LinkShare({ folderId, album }: { folderId: string; album?: string }) {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  const [perm, setPerm] = useState<Permission | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stopLinks = useStopLinks()
  const link = publicLink(folderId)

  const load = useCallback(async () => {
    try {
      setPerm((await listPermissions(folderId)).find((p) => p.type === 'anyone') ?? null)
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
    }
  }, [folderId, t])

  useEffect(() => {
    void load()
  }, [load])

  async function create() {
    setBusy(true)
    setError(null)
    try {
      await shareWithLink(folderId)
      await load()
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
    } finally {
      setBusy(false)
    }
  }

  // An album's link joins the links sent (the whole library's link is shown above them).
  const remember = () => album && void rememberSent([folderId], [album])

  async function copy() {
    remember()
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard refused: the link stays shown, to copy by hand.
    }
  }

  const owner = user?.name || user?.email || ''
  return (
    <>
      {perm === undefined && !error ? (
        <Loader2 size={16} className="spin" />
      ) : perm ? (
        <>
          <input className="share-link" type="text" dir="ltr" readOnly value={link} onFocus={(e) => e.target.select()} />
          <div className="actions">
            <button className="btn primary" onClick={() => void copy()}>
              <Copy size={16} /> {copied ? t('share.linkCopied') : t('share.linkCopy')}
            </button>
            <a
              className="btn"
              href={`https://wa.me/?text=${encodeURIComponent(
                album ? t('share.albumWhatsappText', { owner, album, link }) : t('share.linkWhatsappText', { owner, link }),
              )}`}
              onClick={remember}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={16} /> {t('share.whatsapp')}
            </a>
            <button className="btn" onClick={() => setStopping(true)}>
              {t('share.linkStop')}
            </button>
          </div>
          <p className="hint">{t(album ? 'share.albumWarning' : 'share.linkWarning')}</p>
        </>
      ) : (
        perm === null && (
          <div className="actions">
            <button className="btn primary" onClick={() => void create()} disabled={busy}>
              {busy ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />} {t('share.linkCreate')}
            </button>
          </div>
        )
      )}
      {error && <p className="error-text">{error}</p>}
      {stopping && perm && (
        <ConfirmDialog
          title={t('share.linkStopTitle')}
          text={t('share.linkStopText')}
          confirmLabel={t('share.linkStop')}
          danger
          onConfirm={async () => {
            const check = await stopLinks([folderId])
            await load()
            check()
          }}
          onClose={() => setStopping(false)}
        />
      )}
    </>
  )
}

/** From an album's title bar: that album alone, shared by a link. */
export function AlbumLinkDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Modal title={t('share.albumTitle', { name })} onClose={onClose}>
      <p className="hint">{t('share.albumIntro')}</p>
      <LinkShare folderId={id} album={name} />
      <div className="actions">
        <button className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Modal>
  )
}

/**
 * From a person's title bar (the same 🔗 as an album's): the photos and videos where the user confirmed
 * this person, shared by a link. The link follows the person: confirmed later, a photo joins it.
 */
export function PersonLinkDialog({ personId, name, onClose }: { personId: string; name: string; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  const [share, setShare] = useState<PersonShare | null | undefined>(undefined)
  const [counts, setCounts] = useState<{ confirmed: number; recognizedOnly: number } | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Also the photos MyMedia only recognized (kept in the link once it exists). */
  const [withAll, setWithAll] = useState(false)
  const fail = (e: unknown) => setError(t('errors.generic', { message: (e as Error).message }))

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([personShare(personId), confirmedMedia(personId)])
      setShare(s)
      if (s) setWithAll(!!s.data.all)
      setCounts({ confirmed: c.confirmed, recognizedOnly: c.recognizedOnly })
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
    }
  }, [personId, t])

  useEffect(() => {
    void load()
  }, [load])

  /** Shares (or brings up to date) the person; the link is then shown. */
  async function make(all = withAll): Promise<string | null> {
    setBusy(true)
    setError(null)
    try {
      const link = await sharePerson(personId, (done, total) => setProgress({ done, total }), all)
      await load()
      return link
    } catch (e) {
      fail(e)
      return null
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const link = share ? personShareLink(share.fileId) : ''
  const owner = user?.name || user?.email || ''

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard refused: the link stays shown, to copy by hand.
    }
  }

  return (
    <Modal title={t('share.personTitle', { name })} onClose={onClose}>
      <p className="hint">{t('share.personIntro', { name })}</p>
      {counts && (
        <p>
          {t('share.personCount', { count: counts.confirmed, name })}
          {counts.recognizedOnly > 0 && !withAll && <span className="hint"> {t('share.personRecognizedOnly', { count: counts.recognizedOnly })}</span>}
        </p>
      )}
      {counts && counts.recognizedOnly > 0 && (
        <label className="row">
          <input
            type="checkbox"
            checked={withAll}
            disabled={busy}
            onChange={(e) => {
              const v = e.target.checked
              setWithAll(v)
              // A link already made follows at once (the photos join it, or stop being shared).
              if (share) void make(v)
            }}
          />
          <span>{t('share.personWithAll', { count: counts.recognizedOnly })}</span>
        </label>
      )}
      {share === undefined && !error ? (
        <Loader2 size={16} className="spin" />
      ) : share ? (
        <>
          <input className="share-link" type="text" dir="ltr" readOnly value={link} onFocus={(e) => e.target.select()} />
          <div className="actions">
            <button className="btn primary" onClick={() => void copy()} disabled={busy}>
              <Copy size={16} /> {copied ? t('share.linkCopied') : t('share.linkCopy')}
            </button>
            <a
              className="btn"
              href={`https://wa.me/?text=${encodeURIComponent(t('share.personWhatsappText', { owner, name, link }))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={16} /> {t('share.whatsapp')}
            </a>
            <button className="btn" onClick={() => setStopping(true)} disabled={busy}>
              {t('share.linkStop')}
            </button>
          </div>
          <p className="hint">{t('share.personWarning', { name })}</p>
        </>
      ) : (
        share === null && (
          <div className="actions">
            <button className="btn primary" onClick={() => void make()} disabled={busy || !counts || !(counts.confirmed || (withAll && counts.recognizedOnly))}>
              {busy ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />} {t('share.linkCreate')}
            </button>
          </div>
        )
      )}
      {counts && !counts.confirmed && !withAll && !share && <p className="hint">{t('share.personNone', { name })}</p>}
      {progress && progress.total > 0 && <p className="hint">{t('share.personProgress', { done: progress.done, total: progress.total })}</p>}
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
      {stopping && (
        <ConfirmDialog
          title={t('share.linkStopTitle')}
          text={t('share.personStopText', { name })}
          confirmLabel={t('share.linkStop')}
          danger
          onConfirm={async (onProgress) => {
            await stopPersonShare(personId, onProgress)
            await load()
          }}
          onClose={() => setStopping(false)}
        />
      )}
    </Modal>
  )
}

/** The people shared by a link from this library (Share window), each to copy, send again or stop. */
export function SentPersonLinks() {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  const [list, setList] = useState<PersonShare[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const [stopping, setStopping] = useState<PersonShare | null>(null)

  const load = useCallback(() => personShares().then(setList, (e) => console.warn('[MyMedia] person links', e)), [])
  useEffect(() => void load(), [load])

  if (!list.length) return null
  const owner = user?.name || user?.email || ''
  return (
    <>
      <h3>{t('share.personSentTitle')}</h3>
      {list.map((s) => {
        const link = personShareLink(s.fileId)
        return (
          <div key={s.fileId} className="sent-link">
            <div>
              <Link2 size={14} /> <bdi>{s.data.name}</bdi> <span className="hint">· {t('publicLib.count', { count: s.data.media.length })}</span>
            </div>
            <div className="actions">
              <button
                className="btn"
                onClick={() =>
                  void navigator.clipboard.writeText(link).then(() => {
                    setCopied(s.fileId)
                    setTimeout(() => setCopied(null), 2000)
                  }, () => undefined)
                }
              >
                <Copy size={16} /> {copied === s.fileId ? t('share.linkCopied') : t('share.linkCopy')}
              </button>
              <a
                className="btn"
                href={`https://wa.me/?text=${encodeURIComponent(t('share.personWhatsappText', { owner, name: s.data.name, link }))}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={16} /> {t('share.whatsapp')}
              </a>
              <button className="btn" onClick={() => setStopping(s)}>
                {t('share.linkStop')}
              </button>
            </div>
          </div>
        )
      })}
      {stopping && (
        <ConfirmDialog
          title={t('share.linkStopTitle')}
          text={t('share.personStopText', { name: stopping.data.name })}
          confirmLabel={t('share.linkStop')}
          danger
          onConfirm={async (onProgress) => {
            await stopPersonShare(stopping.data.personId, onProgress)
            await load()
          }}
          onClose={() => setStopping(null)}
        />
      )}
    </>
  )
}

/**
 * "By a link": the whole library ticked by default, or one or more of its albums. The link is made (Drive's
 * "anyone with the link") when it is copied or sent, and joins the links sent below.
 */
export function LinkPicker() {
  const { t } = useTranslation()
  const lib = useLibraryContext()
  const user = useApp((s) => s.user)
  const rootId = useApp((s) => s.rootId)
  const rootName = useApp((s) => s.settings.rootName)
  const [checked, setChecked] = useState<Set<string>>(() => new Set(rootId ? [rootId] : []))
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!lib || !rootId) return null
  // A ticked folder takes what it holds: only the top ones go in the link.
  const top = checked.has(rootId)
    ? [rootId]
    : [...checked].filter((id) => {
        for (let p = lib.folders.get(id)?.parentId; p; p = lib.folders.get(p)?.parentId) if (checked.has(p)) return false
        return true
      })
  const nameOf = (id: string) => (id === rootId ? rootName : (lib.folders.get(id)?.name ?? ''))
  const names = top.map(nameOf)
  const link = top.length ? publicLink(top) : ''
  const tooMany = top.length > MAX_LINK_FOLDERS
  const parents = [...lib.folders.values()].filter((f) => [...lib.folders.values()].some((c) => c.parentId === f.id)).map((f) => f.id)

  /** Shares the ticked folders by a link (those not shared yet), and keeps the link in the list below. */
  async function make(): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      for (const id of top) if (!(await linkPermission(id))) await shareWithLink(id)
      await rememberSent(top, names)
      return true
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!(await make())) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard refused: the link stays in the list below, to copy from there.
    }
  }

  async function whatsapp() {
    // Opened at once (still the click), filled once the link works.
    const w = window.open('', '_blank')
    if (!(await make())) return w?.close()
    const text = top[0] === rootId ? t('share.linkWhatsappText', { owner: user?.name || user?.email || '', link }) : t('share.albumWhatsappText', { owner: user?.name || user?.email || '', album: names.join(', '), link })
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`
    if (w) w.location.href = url
    else location.href = url
  }

  return (
    <>
      <p className="hint">{t('share.linkIntro')}</p>
      <div className="row">
        <span className="hint" style={{ flex: 1 }}>
          {checked.has(rootId) && t('share.pickHint', { name: rootName })}
        </span>
        <button className="btn" onClick={() => setExpanded((x) => !x)}>
          {expanded ? t('share.collapseAll') : t('share.expandAll')}
        </button>
      </div>
      <div className="folder-checklist-scroll">
        <FolderChecklist
          key={String(expanded)}
          categories={lib.categories}
          checked={checked}
          onChange={setChecked}
          disabled={busy}
          root={{ id: rootId, label: rootName }}
          collapsibleRoot
          initialOpen={expanded ? [rootId, ...parents] : []}
        />
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => void copy()} disabled={busy || !top.length || tooMany}>
          {busy ? <Loader2 size={16} className="spin" /> : <Copy size={16} />} {copied ? t('share.linkCopied') : t('share.linkCopy')}
        </button>
        <button className="btn" onClick={() => void whatsapp()} disabled={busy || !top.length || tooMany}>
          <MessageCircle size={16} /> {t('share.whatsapp')}
        </button>
      </div>
      {!top.length && <p className="hint">{t('share.pickNone')}</p>}
      {tooMany && <p className="error-text">{t('share.chosenTooMany', { max: MAX_LINK_FOLDERS })}</p>}
      {error && <p className="error-text">{error}</p>}
      <p className="hint">{t('share.linkWarning')}</p>
    </>
  )
}

/**
 * Stops the links of these folders. A folder also shown through a link set higher up (its category, the
 * whole library) cannot be hidden alone: the error then names what shows it, and where to stop that.
 */
function useStopLinks(): (ids: string[]) => Promise<() => void> {
  const { t } = useTranslation()
  const lib = useLibraryContext()
  const rootId = useApp((s) => s.rootId)
  const rootName = useApp((s) => s.settings.rootName)
  const nameOf = (id: string) => (id === rootId ? rootName : (lib?.folders.get(id)?.name ?? ''))
  return async (ids) => {
    const shown: string[] = []
    const sources = new Set<string>()
    const inherited = async (id: string, exact: boolean) => {
      shown.push(id)
      if (!rootId) return
      const above = foldersAbove(id, (f) => lib?.folders.get(f)?.parentId, rootId)
      for (const s of await linkSources(above, linkPermission, exact)) sources.add(s)
    }
    for (const id of ids) {
      const perm = await linkPermission(id)
      if (!perm) continue
      if (perm.inherited) {
        await inherited(id, true)
        continue
      }
      try {
        await removePermission(id, perm.id)
      } catch (e) {
        // Google's answer for a permission set on a folder above.
        if (!/inherited/i.test((e as Error).message)) throw e
        await inherited(id, false)
      }
    }
    // The library's link is stopped from the list of links sent: put there if this device does not know it.
    if (rootId && sources.has(rootId) && !(await sentLinks()).some((l) => l.ids.length === 1 && l.ids[0] === rootId)) {
      await rememberSent([rootId], [rootName])
    }
    return () => {
      if (!shown.length) return
      if (!sources.size) throw new StillSharedError(t('share.inheritedStop'))
      const quoted = (list: string[]) => list.map((id) => t('share.quoted', { name: nameOf(id) })).join(', ')
      throw new StillSharedError(
        [
          t('share.stillShown', { names: quoted(shown), sources: quoted([...sources]) }),
          ...[...sources].map((id) => t(id === rootId ? 'share.stillShownRoot' : 'share.stillShownFolder', { name: nameOf(id) })),
        ].join('\n'),
      )
    }
  }
}

// ---- The links sent (copied or sent by WhatsApp), to find them again ----------------------------

export interface SentLink {
  ids: string[]
  names: string[]
  at: string
}

const SENT_KEY = 'sentLinks'
const sentListeners = new Set<() => void>()

async function sentLinks(): Promise<SentLink[]> {
  return (await db().getKv<SentLink[]>(SENT_KEY)) ?? []
}

async function saveSent(list: SentLink[]) {
  await db().setKv(SENT_KEY, list)
  for (const fn of sentListeners) fn()
}

/** Kept when the link is copied or sent: the same albums again replace the older line. */
export async function rememberSent(ids: string[], names: string[]): Promise<void> {
  const key = [...ids].sort().join(',')
  const others = (await sentLinks()).filter((l) => [...l.ids].sort().join(',') !== key)
  await saveSent([{ ids, names, at: new Date().toISOString() }, ...others])
}

/** The album links sent from this library, each to copy, send again or stop. */
export function SentLinks() {
  const { t } = useTranslation()
  const fmt = useFormat()
  const user = useApp((s) => s.user)
  const rootId = useApp((s) => s.rootId)
  const [list, setList] = useState<SentLink[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const [stopping, setStopping] = useState<SentLink | null>(null)
  const stopLinks = useStopLinks()

  const load = useCallback(async () => {
    const all = await sentLinks()
    // A link whose albums were all stopped (from an album's 🔗) is gone.
    const alive = await Promise.all(
      all.map(async (l) => {
        const shared = await Promise.all(l.ids.map((id) => listPermissions(id).then((p) => p.some((x) => x.type === 'anyone'), () => false)))
        return shared.some(Boolean)
      }),
    )
    const kept = all.filter((_, i) => alive[i])
    if (kept.length !== all.length) await db().setKv(SENT_KEY, kept)
    setList(kept)
  }, [])

  useEffect(() => {
    const reload = () => void load().catch((e) => console.warn('[MyMedia] links sent', e))
    reload()
    sentListeners.add(reload)
    return () => void sentListeners.delete(reload)
  }, [load])

  if (!list.length) return null
  const owner = user?.name || user?.email || ''
  return (
    <>
      <h3>{t('share.sentTitle')}</h3>
      {list.map((l) => {
        const link = publicLink(l.ids)
        const key = l.ids.join(',')
        return (
          <div key={key} className="sent-link">
            <div>
              <Link2 size={14} /> <bdi>{l.names.join(', ')}</bdi> <span className="hint">· {fmt.date(l.at)}</span>
            </div>
            <div className="actions">
              <button
                className="btn"
                onClick={() =>
                  void navigator.clipboard.writeText(link).then(() => {
                    setCopied(key)
                    setTimeout(() => setCopied(null), 2000)
                  }, () => undefined)
                }
              >
                <Copy size={16} /> {copied === key ? t('share.linkCopied') : t('share.linkCopy')}
              </button>
              <a
                className="btn"
                href={`https://wa.me/?text=${encodeURIComponent(
                  l.ids[0] === rootId ? t('share.linkWhatsappText', { owner, link }) : t('share.albumWhatsappText', { owner, album: l.names.join(', '), link }),
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={16} /> {t('share.whatsapp')}
              </a>
              <button className="btn" onClick={() => setStopping(l)}>
                {t('share.linkStop')}
              </button>
            </div>
          </div>
        )
      })}
      {stopping && (
        <ConfirmDialog
          title={t('share.linkStopTitle')}
          text={t('share.sentStopText', { names: stopping.names.join(', ') })}
          confirmLabel={t('share.linkStop')}
          danger
          onConfirm={async () => {
            const check = await stopLinks(stopping.ids)
            await saveSent((await sentLinks()).filter((l) => l.ids.join(',') !== stopping.ids.join(',')))
            check()
          }}
          onClose={() => setStopping(null)}
        />
      )}
    </>
  )
}

/**
 * From the selection bar: the chosen photos and videos shared by a link, under a title. The link shows them
 * as they are now (choosing more later makes another link).
 */
export function SelectionLinkDialog({ ids, defaultName, onClose }: { ids: string[]; defaultName?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  // From an album's or a person's title bar: its name, to keep or change.
  const [name, setName] = useState(defaultName ?? '')
  const [link, setLink] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const title = name.trim() || t('share.selectionDefaultName', { count: ids.length })
  const owner = user?.name || user?.email || ''

  async function make() {
    setBusy(true)
    setError(null)
    try {
      setLink(await shareSelection(ids, title, (done, total) => setProgress({ done, total })))
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard refused: the link stays shown, to copy by hand.
    }
  }

  return (
    <Modal title={t('share.selectionTitle', { count: ids.length })} onClose={onClose}>
      <p className="hint">{t('share.selectionIntro')}</p>
      {link ? (
        <>
          <p>
            <bdi>{title}</bdi>
          </p>
          <input className="share-link" type="text" dir="ltr" readOnly value={link} onFocus={(e) => e.target.select()} />
          <div className="actions">
            <button className="btn primary" onClick={() => void copy()}>
              <Copy size={16} /> {copied ? t('share.linkCopied') : t('share.linkCopy')}
            </button>
            <a
              className="btn"
              href={`https://wa.me/?text=${encodeURIComponent(t('share.selectionWhatsappText', { owner, name: title, link }))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={16} /> {t('share.whatsapp')}
            </a>
          </div>
          <p className="hint">{t('share.selectionWarning')}</p>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void make()
          }}
        >
          <label className="field">
            <span>{t('share.selectionName')}</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('share.selectionDefaultName', { count: ids.length })} disabled={busy} />
          </label>
          <div className="actions">
            <button className="btn primary" type="submit" disabled={busy || !ids.length}>
              {busy ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />} {t('share.linkCreate')}
            </button>
          </div>
        </form>
      )}
      {progress && progress.total > 0 && <p className="hint">{t('share.personProgress', { done: progress.done, total: progress.total })}</p>}
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Modal>
  )
}

/** The selections shared by a link from this library (Share window), each to copy, send again or stop. */
export function SentSelectionLinks() {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  const [list, setList] = useState<SelectionShare[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const [stopping, setStopping] = useState<SelectionShare | null>(null)

  const load = useCallback(() => selectionShares().then(setList, (e) => console.warn('[MyMedia] selection links', e)), [])
  useEffect(() => void load(), [load])

  if (!list.length) return null
  const owner = user?.name || user?.email || ''
  return (
    <>
      <h3>{t('share.selectionSentTitle')}</h3>
      {list.map((s) => {
        const link = selectionShareLink(s.fileId)
        return (
          <div key={s.fileId} className="sent-link">
            <div>
              <Link2 size={14} /> <bdi>{s.data.name}</bdi> <span className="hint">· {t('publicLib.count', { count: s.data.media.length })}</span>
            </div>
            <div className="actions">
              <button
                className="btn"
                onClick={() =>
                  void navigator.clipboard.writeText(link).then(() => {
                    setCopied(s.fileId)
                    setTimeout(() => setCopied(null), 2000)
                  }, () => undefined)
                }
              >
                <Copy size={16} /> {copied === s.fileId ? t('share.linkCopied') : t('share.linkCopy')}
              </button>
              <a
                className="btn"
                href={`https://wa.me/?text=${encodeURIComponent(t('share.selectionWhatsappText', { owner, name: s.data.name, link }))}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={16} /> {t('share.whatsapp')}
              </a>
              <button className="btn" onClick={() => setStopping(s)}>
                {t('share.linkStop')}
              </button>
            </div>
          </div>
        )
      })}
      {stopping && (
        <ConfirmDialog
          title={t('share.linkStopTitle')}
          text={t('share.selectionStopText', { name: stopping.data.name })}
          confirmLabel={t('share.linkStop')}
          danger
          onConfirm={async (onProgress) => {
            await stopSelectionShare(stopping.fileId, onProgress)
            await load()
          }}
          onClose={() => setStopping(null)}
        />
      )}
    </>
  )
}
