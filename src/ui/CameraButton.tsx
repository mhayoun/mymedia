// "Take a photo": opens the phone's camera; the photo goes straight into the
// album shown. It is kept on the device until Google Drive has it whole
// (import/cameraQueue.ts), with a counter while photos wait.

import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Loader2, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db, hasDb } from '../db/db'
import { enqueuePhoto, retryNow } from '../import/cameraQueue'
import { isNative } from '../native'
import { app } from '../store'
import { Modal } from './Dialog'

/** A phone or tablet, whose browser opens the camera for a photo input. */
export function hasCamera(): boolean {
  if (isNative) return true
  const ua = navigator.userAgent
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  return mobile && matchMedia('(pointer: coarse)').matches
}

/** The hidden input that opens the camera (shared by the top bar and the import window). */
export function CameraInput({ inputRef, onPhoto }: { inputRef: React.RefObject<HTMLInputElement | null>; onPhoto: (f: File) => void }) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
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
  const input = useRef<HTMLInputElement>(null)
  const [added, setAdded] = useState<string | null>(null)
  useEffect(() => {
    if (!added) return
    const timer = setTimeout(() => setAdded(null), 6000)
    return () => clearTimeout(timer)
  }, [added])
  const onPhoto = (f: File) => {
    enqueuePhoto(f, destId).then(
      () => setAdded(destName),
      (e) => {
        console.error('[MyMedia] photo not kept', e)
        app().set({ toast: { key: 'camera.notKept', detail: e instanceof Error ? e.message : String(e) } })
      },
    )
  }
  return { input, added, dismiss: () => setAdded(null), open: () => input.current?.click(), onPhoto }
}

export function CameraButton({ destId, destName }: { destId: string; destName: string }) {
  const { t } = useTranslation()
  const pending = usePendingPhotos()
  const [listOpen, setListOpen] = useState(false)
  const take = useTakePhoto(destId, destName)
  return (
    <>
      <button className="btn camera-btn" onClick={take.open} title={t('camera.button')} aria-label={t('camera.button')}>
        <Camera size={16} />
        {pending.length > 0 && (
          <span
            className="camera-badge"
            role="button"
            title={t('camera.waiting', { count: pending.length })}
            onClick={(e) => {
              e.stopPropagation()
              setListOpen(true)
            }}
          >
            {pending.length}
          </span>
        )}
      </button>
      <CameraInput inputRef={take.input} onPhoto={take.onPhoto} />
      {take.added !== null && (
        <div className="toast" role="status">
          <bdi>{t('camera.added', { name: take.added })}</bdi>
          <button
            className="btn small"
            onClick={() => {
              take.dismiss()
              take.open()
            }}
          >
            <Camera size={14} /> {t('camera.another')}
          </button>
          <button className="icon-btn small" onClick={take.dismiss} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>
      )}
      {listOpen && <PendingDialog onClose={() => setListOpen(false)} />}
    </>
  )
}

/** The photos waiting to be sent, with why the last try failed. */
function PendingDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const pending = usePendingPhotos()
  useEffect(() => {
    if (!pending.length) onClose()
  }, [pending.length, onClose])
  return (
    <Modal title={t('camera.waitingTitle', { count: pending.length })} onClose={onClose} closeButton>
      <p className="hint">{t('camera.waitingHint')}</p>
      <ul className="compress-list">
        {pending.map((p) => (
          <li key={p.id}>
            <span>{new Date(p.createdAt).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })}</span>
            {p.lastError ? (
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
        {!navigator.onLine && <p className="hint">{t('camera.offline')}</p>}
        <button className="btn primary" onClick={() => void retryNow()}>
          <RefreshCw size={16} /> {t('camera.retry')}
        </button>
      </div>
    </Modal>
  )
}
