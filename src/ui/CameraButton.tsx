// "Take a photo" / "Film": opens the phone's camera; the photo or video goes straight into the
// album shown. It is kept on the device until Google Drive has it whole
// (import/cameraQueue.ts), counted next to the logo while it waits (WaitingCount).

import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Loader2, RefreshCw, Video, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { db, hasDb, type PendingUpload } from '../db/db'
import { deliver, enqueuePhoto, heldBack, kindOf, retryNow, type CaptureKind } from '../import/cameraQueue'
import { isNative } from '../native'
import { app } from '../store'
import { Modal } from './Dialog'
import { useOnline } from './hooks'

/** A phone or tablet, whose browser opens the camera for a photo input. */
export function hasCamera(): boolean {
  if (isNative) return true
  const ua = navigator.userAgent
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  return mobile && matchMedia('(pointer: coarse)').matches
}

/** The hidden input that opens the camera (shared by the top bar and the import window). */
export function CameraInput({ inputRef, kind = 'photo', onPhoto }: { inputRef: React.RefObject<HTMLInputElement | null>; kind?: CaptureKind; onPhoto: (f: File) => void }) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept={kind === 'video' ? 'video/*' : 'image/*'}
      capture="environment"
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) onPhoto(f)
      }}
    />
  )
}

export function usePendingPhotos() {
  return useLiveQuery(() => (hasDb() ? db().pendingUploads.orderBy('createdAt').toArray() : []), [], []) ?? []
}

/** Keeps the photo on the device and tells where it goes; "Another one" opens the camera again. */
export function useTakePhoto(destId: string, destName: string) {
  const photoInput = useRef<HTMLInputElement>(null)
  const videoInput = useRef<HTMLInputElement>(null)
  const [added, setAdded] = useState<{ name: string; kind: CaptureKind } | null>(null)
  /** A video the device could not keep (no room): sent directly, with the window open. */
  const [unkept, setUnkept] = useState<{ file: File; destId: string; destName: string } | null>(null)
  useEffect(() => {
    if (!added) return
    const timer = setTimeout(() => setAdded(null), 6000)
    return () => clearTimeout(timer)
  }, [added])
  const onCapture = (f: File, kind: CaptureKind) => {
    enqueuePhoto(f, destId, kind).then(
      () => setAdded({ name: destName, kind }),
      (e) => {
        console.error('[MyMedia] photo not kept', e)
        if (kind === 'video') return setUnkept({ file: f, destId, destName })
        app().set({ toast: { key: 'camera.notKept', detail: e instanceof Error ? e.message : String(e) } })
      },
    )
  }
  return {
    photoInput,
    videoInput,
    added,
    setAdded,
    unkept,
    closeUnkept: () => setUnkept(null),
    dismiss: () => setAdded(null),
    open: (kind: CaptureKind) => (kind === 'video' ? videoInput : photoInput).current?.click(),
    onCapture,
  }
}

/** In the top bar, next to the logo: how many photos and videos still wait to be sent; a tap tells why. */
export function WaitingCount() {
  const { t } = useTranslation()
  const pending = usePendingPhotos()
  const [listOpen, setListOpen] = useState(false)
  // Everything sent: the list closes, and stays closed for the next photo.
  useEffect(() => {
    if (!pending.length) setListOpen(false)
  }, [pending.length])
  if (!pending.length) return null
  const videos = pending.filter((p) => kindOf(p) === 'video').length
  const photos = pending.length - videos
  const label = t('camera.waiting', { count: pending.length })
  return (
    <>
      <button className="waiting-count" onClick={() => setListOpen(true)} title={label} aria-label={label}>
        {photos > 0 && (
          <span>
            <Camera size={16} /> {photos}
          </span>
        )}
        {videos > 0 && (
          <span>
            <Video size={16} /> {videos}
          </span>
        )}
      </button>
      {listOpen && createPortal(<PendingDialog pending={pending} onClose={() => setListOpen(false)} />, document.body)}
    </>
  )
}

export function CameraButton({ destId, destName }: { destId: string; destName: string }) {
  const { t } = useTranslation()
  const take = useTakePhoto(destId, destName)
  return (
    <>
      <button className="btn camera-btn" onClick={() => take.open('photo')} title={t('camera.button')} aria-label={t('camera.button')}>
        <Camera size={16} />
      </button>
      <button className="btn camera-btn" onClick={() => take.open('video')} title={t('camera.film')} aria-label={t('camera.film')}>
        <Video size={16} />
      </button>
      <CameraInput inputRef={take.photoInput} onPhoto={(f) => take.onCapture(f, 'photo')} />
      <CameraInput inputRef={take.videoInput} kind="video" onPhoto={(f) => take.onCapture(f, 'video')} />
      {take.unkept && (
        <UnkeptDialog
          {...take.unkept}
          onSent={() => {
            take.setAdded({ name: take.unkept!.destName, kind: 'video' })
            take.closeUnkept()
          }}
          onClose={take.closeUnkept}
        />
      )}
      {take.added !== null && (
        <div className="toast" role="status">
          <bdi>{t(take.added.kind === 'video' ? 'camera.addedVideo' : 'camera.added', { name: take.added.name })}</bdi>
          <button
            className="btn small"
            onClick={() => {
              const { kind } = take.added!
              take.dismiss()
              take.open(kind)
            }}
          >
            {take.added.kind === 'video' ? <Video size={14} /> : <Camera size={14} />} {t('camera.another')}
          </button>
          <button className="icon-btn small" onClick={take.dismiss} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>
      )}
    </>
  )
}

/** A video that could not be kept on the device (no room left): only this window has it until Drive receives it. */
function UnkeptDialog({ file, destId, onSent, onClose }: { file: File; destId: string; onSent: () => void; onClose: () => void }) {
  const { t } = useTranslation()
  const [state, setState] = useState<'ask' | 'sending'>('ask')
  const [error, setError] = useState<string | null>(null)
  const send = async () => {
    setState('sending')
    setError(null)
    const typed = file.type ? file : new File([file], file.name || `VID_${Date.now()}.mp4`, { type: 'video/mp4', lastModified: file.lastModified })
    const why = await deliver(typed, destId).catch((e) => (e instanceof Error ? e.message || e.name : String(e)))
    if (why === null) return onSent()
    setError(why)
    setState('ask')
  }
  return (
    // A tap beside the window must not lose the video.
    <Modal title={t('camera.unkeptTitle')} onClose={() => undefined}>
      <p>{t('camera.unkept')}</p>
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        <button className="btn" disabled={state === 'sending'} onClick={onClose}>
          {t('camera.discard')}
        </button>
        <button className="btn primary" disabled={state === 'sending'} onClick={() => void send()}>
          {state === 'sending' ? <Loader2 size={16} className="spin" /> : <Video size={16} />} {t(state === 'sending' ? 'camera.sending' : 'camera.sendDirect')}
        </button>
      </div>
    </Modal>
  )
}

/** The photos and videos waiting to be sent, with why the last try failed. */
function PendingDialog({ pending, onClose }: { pending: PendingUpload[]; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const online = useOnline()
  return (
    <Modal title={t('camera.waitingTitle', { count: pending.length })} onClose={onClose} closeButton>
      <p className="hint">{t('camera.waitingHint')}</p>
      <ul className="compress-list">
        {pending.map((p) => (
          <li key={p.id}>
            <span>
              {p.mimeType.startsWith('video/') ? <Video size={14} /> : <Camera size={14} />} {new Date(p.createdAt).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })}
            </span>
            {heldBack(p) ? (
              <span className="hint">{t('camera.slowWait')}</span>
            ) : !online ? (
              <span className="hint">{t('offline.waits')}</span>
            ) : p.lastError ? (
              <span className="error-text">{p.lastError}</span>
            ) : (
              <span className="hint">
                <Loader2 size={14} className="spin" /> {t('camera.sending')}
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="actions">
        {!online && <p className="hint">{t('camera.offline')}</p>}
        <button className="btn primary" disabled={!online} onClick={() => void retryNow()}>
          <RefreshCw size={16} /> {t('camera.retry')}
        </button>
      </div>
    </Modal>
  )
}
