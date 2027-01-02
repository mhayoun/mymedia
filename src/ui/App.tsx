import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { boot } from '../session'
import { useApp } from '../store'
import { RootMissing, Setup } from './Setup'
import { publicLibraryIds, publicMediaId, publicPersonId } from '../lib/publicLink'
import { PublicLibrary } from './PublicLibrary'
import { Shell } from './Shell'
import { FullAccess, NotConfigured, SignIn } from './SignIn'

export function App() {
  // A library shared by a link: shown without signing in, nothing else of the app starts.
  const view = publicLibraryIds()
  const person = publicPersonId()
  const media = publicMediaId()
  if (media) return <PublicLibrary rootIds={[]} mediaId={media} />
  return person ? <PublicLibrary rootIds={[]} personListId={person} /> : view ? <PublicLibrary rootIds={view} /> : <MainApp />
}

function MainApp() {
  const { t } = useTranslation()
  const phase = useApp((s) => s.phase)
  const [configured, setConfigured] = useState(true)

  useEffect(() => {
    boot().then((r) => setConfigured(r === 'ok'))
  }, [])

  if (!configured) return <NotConfigured />
  switch (phase) {
    case 'boot':
      return <div className="center-screen">{t('common.loading')}</div>
    case 'signedOut':
      return <SignIn />
    case 'setup':
      return <Setup />
    case 'rootMissing':
      return <RootMissing />
    case 'fullAccess':
      return <FullAccess />
    case 'app':
      return <Shell />
  }
}
