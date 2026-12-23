import { FolderPlus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FolderExistsError } from '../drive/api'
import { syncNow } from '../sync/engine'
import { newFolder } from '../sync/folders'

interface Props {
  parentId: string
  parentName: string
  /** The folder made (or the one of that name already there). */
  onMade: (id: string) => void
}

/** "New folder": asks its name on the spot and makes it in the folder already chosen. */
export function NewFolderHere({ parentId, parentName, onMade }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setOpen(false)
    setName('')
    setError(null)
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError(t('folders.invalidName'))
    setBusy(true)
    setError(null)
    try {
      onMade((await newFolder(name, parentId)).id)
      close()
    } catch (ex) {
      if (ex instanceof FolderExistsError) {
        // Already in Drive, perhaps not loaded here yet.
        void syncNow()
        onMade(ex.folder.id)
        close()
      } else setError(t('errors.generic', { message: (ex as Error).message }))
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <button className="btn ghost" onClick={() => setOpen(true)}>
        <FolderPlus size={16} /> {t('import.newFolder')}
      </button>
    )
  return (
    <form className="new-folder-here" onSubmit={submit}>
      <label className="field">
        {t('import.newFolderIn', { name: parentName })}
        <input type="text" dir="auto" autoFocus value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </label>
      {error && <p className="error-text">{error}</p>}
      <div className="row">
        <button type="submit" className="btn primary" disabled={busy}>
          {t('common.create')}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={close}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}
