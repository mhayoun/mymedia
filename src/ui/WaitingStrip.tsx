// The photos, videos and files kept on this device until Google Drive has them (taken or added
// without a network), shown above the photos of the album they will go into.

import { CloudOff, CloudUpload, FileText, Music, Trash2, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PendingUpload } from '../db/db'
import { heldBack, removeWaiting, retryNow } from '../import/cameraQueue'
import { useFormat } from '../i18n/format'
import { mediaTypeOf } from '../lib/media'
import { smallPreview } from '../lib/smallPreview'
import { placementOf } from '../lib/tree'
import { useApp } from '../store'
import { Modal } from './Dialog'
import { useOnline } from './hooks'
import type { Library } from './useLibrary'

/** More would only slow the screen down; the count says how many there are. */
const SHOWN = 60

// One at a time: a phone's photo takes a lot of memory once opened.
let chain: Promise<unknown> = Promise.resolve()

function Small({ file }: { file: PendingUpload }) {
  const type = mediaTypeOf(file.mimeType, file.name)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (type !== 'photo') return
    let gone = false
    let made: string | null = null
    chain = chain.then(async () => {
      if (gone) return
      made = await smallPreview(file.file, 180)
      if (!gone) setUrl(made)
      else if (made) URL.revokeObjectURL(made)
    })
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
    // The row changes at each try to send it, the picture does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id, type])
  if (url) return <img src={url} alt="" />
  const Icon = type === 'video' ? Video : type === 'audio' ? Music : FileText
  return (
    <span>
      {type !== 'photo' && <Icon size={24} />}
      <bdi className="clamp-1">{file.name}</bdi>
    </span>
  )
}

export function WaitingStrip({ files, lib }: { files: PendingUpload[]; lib: Library }) {
  const { t } = useTranslation()
  const online = useOnline()
  const [openId, setOpenId] = useState<string | null>(null)
  const open = files.find((f) => f.id === openId)
  return (
    <section className="waiting-strip">
      <div className="row">
        <strong>{t('offline.strip', { count: files.length })}</strong>
        {online && (
          <button className="btn small" onClick={() => void retryNow()}>
            <CloudUpload size={16} /> {t('camera.retry')}
          </button>
        )}
      </div>
      <ul>
        {files.slice(0, SHOWN).map((f) => (
          <li key={f.id}>
            <button className="waiting-item" title={f.name} aria-label={f.name} onClick={() => setOpenId(f.id)}>
              <Small file={f} />
              <span className="cloud">{online ? <CloudUpload size={14} /> : <CloudOff size={14} />}</span>
            </button>
          </li>
        ))}
        {files.length > SHOWN && <li className="waiting-more">{t('offline.more', { count: files.length - SHOWN })}</li>}
      </ul>
      {open && <WaitingView file={open} lib={lib} online={online} onClose={() => setOpenId(null)} />}
    </section>
  )
}

function WaitingView({ file, lib, online, onClose }: { file: PendingUpload; lib: Library; online: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const rootId = useApp((s) => s.rootId)!
  const rootName = useApp((s) => s.settings.rootName)
  const type = mediaTypeOf(file.mimeType, file.name)
  const [url, setUrl] = useState<string | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState(false)
  useEffect(() => {
    const u = URL.createObjectURL(file.file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id])
  const place = placementOf(file.destId, lib.folders, rootId)
  const dest = [place.category, place.album, ...(file.added?.relDir ?? [])].filter(Boolean).join(' / ') || rootName
  const cannotShow = unreadable || type === 'document' || type === null
  return (
    <Modal title={file.name} onClose={onClose} closeButton>
      <div className="waiting-view">
        {url && !cannotShow && type === 'photo' && <img src={url} alt="" onError={() => setUnreadable(true)} />}
        {url && !cannotShow && type === 'video' && <video src={url} controls playsInline onError={() => setUnreadable(true)} />}
        {url && !cannotShow && type === 'audio' && <audio src={url} controls onError={() => setUnreadable(true)} />}
        {cannotShow && <p className="hint">{t('offline.noPreview')}</p>}
      </div>
      <p>
        <bdi>{t('offline.dest', { name: dest })}</bdi> · {fmt.bytes(file.file.size)}
      </p>
      <p className="hint">{t('offline.onlyHere')}</p>
      {online && file.lastError && <p className="error-text">{file.lastError}</p>}
      {online && heldBack(file) && <p className="hint">{t('camera.slowWait')}</p>}
      {sending && <p className="error-text">{t('offline.removeSending')}</p>}
      {asking && !sending && <p className="error-text">{t('offline.removeSure')}</p>}
      <div className="actions">
        {asking && !sending ? (
          <>
            <button className="btn" onClick={() => setAsking(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn danger" onClick={() => void removeWaiting(file.id).then((ok) => (ok ? onClose() : setSending(true)))}>
              <Trash2 size={16} /> {t('offline.removeYes')}
            </button>
          </>
        ) : (
          <>
            <button className="btn" disabled={sending} onClick={() => setAsking(true)}>
              <Trash2 size={16} /> {t('offline.remove')}
            </button>
            <button className="btn primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
