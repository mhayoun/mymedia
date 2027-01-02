import { Loader2, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FolderExistsError, NotAllChildrenError } from '../drive/api'
import { StillSharedError } from '../share/stillShared'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  /** An X at the end of the title (long windows, whose own buttons may be far down). */
  closeButton?: boolean
  /** Shown just after the title (a help button). */
  titleExtra?: ReactNode
}

export function Modal({ title, onClose, children, wide, closeButton, titleExtra }: ModalProps) {
  const { t } = useTranslation()
  // Text selected with the mouse and released outside the window is a click on the backdrop too: it must not close it.
  const pressedOutside = useRef(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onPointerUp={(e) => {
        if (e.target !== e.currentTarget) pressedOutside.current = false
      }}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget) onClose()
      }}
    >
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className={closeButton ? 'with-close' : undefined}>
          <bdi>{title}</bdi>
          {titleExtra}
          {closeButton && (
            <button className="icon-btn small" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
              <X size={18} />
            </button>
          )}
        </h2>
        {children}
      </div>
    </div>
  )
}

interface PromptProps {
  title: string
  initial?: string
  /** Values proposed while typing. */
  suggestions?: string[]
  label?: string
  confirmLabel?: string
  validate?: (value: string) => string | null
  onSubmit: (value: string) => Promise<void>
  onClose: () => void
}

export function PromptDialog({ title, initial = '', suggestions, label, confirmLabel, validate, onSubmit, onClose }: PromptProps) {
  const { t } = useTranslation()
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const v = value.trim()
    const err = !v ? t('folders.invalidName') : (validate?.(v) ?? null)
    if (err) return setError(err)
    setBusy(true)
    try {
      await onSubmit(v)
      onClose()
    } catch (ex) {
      setError(ex instanceof FolderExistsError ? t('folders.exists') : t('errors.generic', { message: (ex as Error).message }))
      setBusy(false)
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">
          {label ?? t('common.name')}
          <input ref={input} type="text" value={value} dir="auto" list={suggestions ? 'prompt-suggestions' : undefined} onChange={(e) => setValue(e.target.value)} />
          {suggestions && (
            <datalist id="prompt-suggestions">
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          )}
        </label>
        {error && <div className="error-text">{error}</div>}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {confirmLabel ?? t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Before deleting whole albums: a red frame, how many files in big. */
export function DeleteWarning({ count }: { count: number }) {
  const { t, i18n } = useTranslation()
  const shown = count.toLocaleString(i18n.language)
  return (
    <div className="delete-warning" role="alert">
      <div className="delete-warning-title">
        <TriangleAlert size={26} /> {t('folders.deleteWarning')}
      </div>
      <strong className="delete-warning-count">{t('folders.deleteAll', { count, shown })}</strong>
      <div>{t('folders.deleteGone')}</div>
      <div className="hint">{t('folders.deleteRestore')}</div>
    </div>
  )
}

interface ConfirmProps {
  title: string
  text: ReactNode
  confirmLabel: string
  danger?: boolean
  /** Long work (file by file) reports how far it is: shown in the window. */
  onConfirm: (onProgress: (done: number, total: number) => void) => Promise<void>
  onClose: () => void
}

export function ConfirmDialog({ title, text, confirmLabel, danger, onConfirm, onClose }: ConfirmProps) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A link MyMedia cannot stop: to stop in Google Drive.
  const [inDrive, setInDrive] = useState<string | null>(null)
  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm((done, total) => setProgress({ done, total }))
      onClose()
    } catch (ex) {
      if (ex instanceof NotAllChildrenError) {
        setError(t('errors.notAllChildren'))
        setInDrive(ex.fileId)
      } else if (ex instanceof StillSharedError) setError(ex.message)
      else setError(ex instanceof FolderExistsError ? t('folders.exists') : t('errors.generic', { message: (ex as Error).message }))
      setBusy(false)
      setProgress(null)
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      {typeof text === 'string' ? <p>{text}</p> : text}
      {busy && progress && progress.total > 0 && (
        <p className="hint" role="status">
          {t('select.working', progress)}
        </p>
      )}
      {error && <div className="error-text" style={{ whiteSpace: 'pre-line' }}>{error}</div>}
      <div className="actions">
        <button type="button" className="btn" onClick={onClose}>
          {/* Once started, closing the window does not stop the work. */}
          {t(busy ? 'common.close' : 'common.cancel')}
        </button>
        {inDrive ? (
          <a className="btn primary" href={`https://drive.google.com/open?id=${inDrive}`} target="_blank" rel="noopener noreferrer">
            {t('errors.openInDrive')}
          </a>
        ) : (
          <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy} aria-busy={busy} onClick={confirm}>
            {busy && <Loader2 size={16} className="spin" />} {confirmLabel}
          </button>
        )}
      </div>
    </Modal>
  )
}
