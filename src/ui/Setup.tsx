import { Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { rootReady } from '../session'
import { useApp } from '../store'
import { prepareLibrary } from '../sync/firstRun'
import { openLibrary } from '../sync/library'
import { SharedLibraries } from './SharedLibraries'

/** First sign-in: the folders are created without a question; only a shared MyMedia asks which to open. */
export function Setup() {
  const { t } = useTranslation()
  const [state, setState] = useState<'working' | 'choose' | 'failed'>('working')
  const [error, setError] = useState('')

  const prepare = useCallback(
    (own: boolean) =>
      prepareLibrary(own).then(
        (r) => r === 'choose' && setState('choose'),
        (e) => {
          console.error('[MyMedia] first run', e)
          setError((e as Error).message)
          setState('failed')
        },
      ),
    [],
  )
  useEffect(() => void prepare(false), [prepare])

  const go = () => {
    setState('working')
    void prepare(true)
  }
  return (
    <div className="center-screen sign-in">
      <div className="card">
        <img className="logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
        <h1>{t('app.name')}</h1>
        {state === 'working' && (
          <p className="hint" role="status">
            <Loader2 size={16} className="spin" /> {t('setup.creating')}
          </p>
        )}
        {state === 'choose' && <SharedLibraries hideEmpty intro={t('library.setupShared')} />}
        {state === 'failed' && <p className="error-text">{t('errors.generic', { message: error })}</p>}
        {state !== 'working' && (
          <div className="actions">
            <button className="btn primary" onClick={go}>
              {t(state === 'choose' ? 'setup.createMine' : 'common.retry')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function RootMissing() {
  const { t } = useTranslation()
  const rootName = useApp((s) => s.settings.rootName)
  const set = useApp((s) => s.set)
  const shared = useApp((s) => s.shared)
  const user = useApp((s) => s.user)
  const [busy, setBusy] = useState(false)
  return (
    <div className="center-screen">
      <div className="card">
        <h1>{t('setup.rootMissingTitle')}</h1>
        <p>{t('setup.rootMissingText', { name: rootName })}</p>
        <div className="actions">
          <button
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await rootReady()
                if (useApp.getState().phase !== 'app') set({ phase: 'rootMissing' })
              } finally {
                setBusy(false)
              }
            }}
          >
            {t('setup.restored')}
          </button>
          {shared && user ? (
            <button className="btn" onClick={() => openLibrary(user.email, null)}>
              {t('library.backToMine')}
            </button>
          ) : (
            <button className="btn" onClick={() => set({ phase: 'setup' })}>
              {t('setup.createNew')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
