import { Download, Link2, Loader2, MessageCircle, Share2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MediaRecord } from '../db/db'
import { useFormat } from '../i18n/format'
import { planShare, shareLimits, type Sendable } from '../lib/shareFiles'
import { loadOriginal } from '../sync/previews'
import { Modal } from './Dialog'

/** The device has a Share menu that takes files (Android, iPhone, some computers; not the Android app's web view). */
function canShareFiles(): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([''], 'x.jpg', { type: 'image/jpeg' })] })
  } catch {
    return false
  }
}

async function fileOf(s: Sendable, onProgress: (p: number) => void, signal: AbortSignal): Promise<File> {
  let blob = await loadOriginal(s.rec, onProgress, signal)
  if (s.toJpeg) {
    const { compressPhoto } = await import('../compress/media')
    blob = await compressPhoto(s.rec, blob, { quality: 0.92, maxDimension: 0 })
  }
  return new File([blob], s.name, { type: s.type || blob.type })
}

interface Props {
  recs: MediaRecord[]
  /** Share by a link instead (absent when it is not allowed). */
  onLink?: () => void
  onClose: () => void
  /** Everything was handed to the other app. */
  onDone: () => void
}

/**
 * The selected files themselves sent to another app (WhatsApp, mail…) through the device's Share menu, in
 * several sendings when the browser limits them; on a computer without that menu, saved to be attached by hand.
 */
export function ShareFilesDialog({ recs, onLink, onClose, onDone }: Props) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const [menu] = useState(canShareFiles)
  const { batches, refused } = useMemo(
    () => (menu ? planShare(recs, shareLimits(navigator.userAgent)) : { batches: [], refused: [] }),
    [menu, recs],
  )
  const [step, setStep] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [progress, setProgress] = useState(0)
  const [files, setFiles] = useState<File[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [refusedByMenu, setRefusedByMenu] = useState(false)
  const batch = batches[step]

  const sendRef = useRef(send)
  useEffect(() => {
    sendRef.current = send
  })

  // Each sending is prepared as soon as the one before has left.
  useEffect(() => {
    if (!batch) return
    const ctrl = new AbortController()
    setFiles(null)
    setFailed(false)
    setProgress(0)
    void (async () => {
      try {
        const ready: File[] = []
        for (const [n, s] of batch.entries()) {
          ready.push(await fileOf(s, (p) => !ctrl.signal.aborted && setProgress((n + p) / batch.length), ctrl.signal))
          if (ctrl.signal.aborted) return
          setProgress((n + 1) / batch.length)
        }
        setFiles(ready)
        // Quick enough for the browser to still count the last tap: the menu opens by itself.
        if (navigator.userActivation?.isActive) void sendRef.current(ready)
      } catch (e) {
        if (ctrl.signal.aborted) return
        console.warn('[MyMedia] share download failed', e)
        setFailed(true)
      }
    })()
    return () => ctrl.abort()
  }, [batch, attempt])

  // Otherwise the menu opens in a tap: browsers refuse it after a long download.
  async function send(files: File[]) {
    setRefusedByMenu(false)
    try {
      await navigator.share({ files })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return // the menu closed without choosing: still ready
      console.warn('[MyMedia] share failed', e)
      return setRefusedByMenu(true)
    }
    if (step + 1 < batches.length) setStep(step + 1)
    else onDone()
  }

  const link = onLink && (
    <button className="btn" onClick={onLink}>
      <Link2 size={16} /> {t('shareFiles.byLink')}
    </button>
  )
  const title = t('shareFiles.title', { count: recs.length })
  if (!menu) return <SaveAndAttach title={title} recs={recs} link={link} onClose={onClose} />

  return (
    <Modal title={title} onClose={onClose}>
      {batch && (
        <>
          {batches.length > 1 && (
            <p>
              <strong>{t('shareFiles.step', { n: fmt.number(step + 1), total: fmt.number(batches.length), count: batch.length })}</strong>
              <br />
              <span className="hint">{t('shareFiles.severalHint')}</span>
            </p>
          )}
          {failed ? (
            <p className="error-text">{t('viewer.shareFailed')}</p>
          ) : files ? (
            <p>{t('shareFiles.ready', { count: files.length })}</p>
          ) : (
            <>
              <p>{t('viewer.sharePreparing', { percent: fmt.percent(progress) })}</p>
              <progress max={1} value={progress} style={{ inlineSize: '100%' }} />
            </>
          )}
          {refusedByMenu && <p className="error-text">{t('shareFiles.menuRefused')}</p>}
        </>
      )}
      {refused.length > 0 && (
        <p className="hint">
          {t('shareFiles.refused', { count: refused.length })} <bdi>{refused.slice(0, 3).map((r) => r.name).join(', ')}{refused.length > 3 ? '…' : ''}</bdi>
        </p>
      )}
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>
          {t(step > 0 || !batch ? 'common.close' : 'common.cancel')}
        </button>
        {link}
        {batch &&
          (failed ? (
            <button className="btn primary" onClick={() => setAttempt(attempt + 1)}>
              {t('common.retry')}
            </button>
          ) : (
            <button className="btn primary" disabled={!files} onClick={() => files && void send(files)}>
              {files ? <Share2 size={16} /> : <Loader2 size={16} className="spin" />} {t('viewer.share')}
            </button>
          ))}
      </div>
    </Modal>
  )
}

/** No Share menu for files: they go to "Downloads", to attach in WhatsApp Web or a mail. */
function SaveAndAttach({ title, recs, link, onClose }: { title: string; recs: MediaRecord[]; link: React.ReactNode; onClose: () => void }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const [progress, setProgress] = useState<number | null>(null)
  const [result, setResult] = useState<{ saved: number; failed: number } | null>(null)
  const [ctrl] = useState(() => new AbortController())
  const close = () => {
    ctrl.abort()
    onClose()
  }

  async function save() {
    setResult(null)
    setProgress(0)
    let saved = 0
    for (const [n, rec] of recs.entries()) {
      try {
        const blob = await loadOriginal(rec, (p) => setProgress((n + p) / recs.length), ctrl.signal)
        if (ctrl.signal.aborted) return
        const url = URL.createObjectURL(blob)
        Object.assign(document.createElement('a'), { href: url, download: rec.name }).click()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
        saved++
        await new Promise((r) => setTimeout(r, 300)) // browsers drop downloads started together
      } catch (e) {
        if (ctrl.signal.aborted) return
        console.warn('[MyMedia] share download failed', e)
      }
      setProgress((n + 1) / recs.length)
    }
    setProgress(null)
    setResult({ saved, failed: recs.length - saved })
  }

  return (
    <Modal title={title} onClose={close}>
      <p className="hint">{t('shareFiles.desktopHint')}</p>
      {progress !== null && (
        <>
          <p>{t('viewer.sharePreparing', { percent: fmt.percent(progress) })}</p>
          <progress max={1} value={progress} style={{ inlineSize: '100%' }} />
        </>
      )}
      {result && result.saved > 0 && <p>{t('shareFiles.saved', { count: result.saved })}</p>}
      {result && result.failed > 0 && <p className="error-text">{t('shareFiles.notSaved', { count: result.failed })}</p>}
      <div className="actions">
        <button className="btn ghost" onClick={close}>
          {t(result ? 'common.close' : 'common.cancel')}
        </button>
        {progress === null && link}
        {result && result.saved > 0 ? (
          <a className="btn primary" href="https://web.whatsapp.com/" target="_blank" rel="noreferrer">
            <MessageCircle size={16} /> {t('viewer.shareWhatsappWeb')}
          </a>
        ) : (
          <button className="btn primary" disabled={progress !== null} onClick={() => void save()}>
            {progress !== null ? <Loader2 size={16} className="spin" /> : <Download size={16} />} {t('shareFiles.save')}
          </button>
        )}
      </div>
    </Modal>
  )
}
