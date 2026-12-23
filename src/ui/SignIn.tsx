import { CircleHelp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { auth } from '../auth/google'
import { changeLanguage, LANGUAGES } from '../i18n'
import { signOut } from '../session'
import { useApp } from '../store'
import { fullProjectFor } from '../models/pro'
import { useAuthError } from './hooks'
import { trackStep } from '../stats/track'

export function LanguageSwitch() {
  const { t } = useTranslation()
  const language = useApp((s) => s.settings.language)
  const updateSettings = useApp((s) => s.updateSettings)
  return (
    <div className="lang-switch">
      {LANGUAGES.map((l) => (
        <button
          key={l}
          lang={l}
          aria-pressed={language === l}
          onClick={() => {
            updateSettings({ language: l, languageAuto: false })
            void changeLanguage(l)
          }}
        >
          {t(`languages.${l}`)}
        </button>
      ))}
    </div>
  )
}

export function SignIn() {
  const { t, i18n } = useTranslation()
  const [helpOpen, setHelpOpen] = useState(false)
  const error = useAuthError()
  // Statistics: the visitor closed Google's window or refused there.
  useEffect(() => {
    if (error === 'popup_closed' || error === 'access_denied' || error === 'scope_denied') trackStep('refused')
  }, [error])
  return (
    <div className="center-screen sign-in">
      <div className="card">
        <img className="logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
        <h1>{t('app.name')}</h1>
        <p>{t('app.tagline')}</p>
        <p className="hint sign-in-why">
          {t('auth.whichDrive')}{' '}
          <button
            className="icon-btn small"
            title={t('nav.help')}
            aria-label={t('nav.help')}
            aria-expanded={helpOpen}
            aria-controls="sign-in-help"
            onClick={() => setHelpOpen((o) => !o)}
          >
            <CircleHelp size={20} />
          </button>
        </p>
        {helpOpen && (
          <div className="help-box" id="sign-in-help">
            {(['folder', 'albums', 'private', 'keep'] as const).map((k) => (
              <p key={k}>{t(`auth.help.${k}`)}</p>
            ))}
          </div>
        )}
        <div className="actions">
          <button
            className="btn primary"
            onClick={() => {
              trackStep('click')
              auth.signIn(!auth.loginHint)
            }}
          >
            {t('auth.signIn')}
          </button>
        </div>
        {error === 'scope_denied' && <p className="error-text">{t('auth.scopeDenied')}</p>}
        {error === 'popup_failed_to_open' && <p className="error-text">{t('auth.popupBlocked')}</p>}
        <LanguageSwitch />
        <p className="hint sign-in-privacy">
          <a href={`/privacy.html?lang=${i18n.language.slice(0, 2)}`}>{t('auth.privacyLink')}</a>
        </p>
      </div>
    </div>
  )
}

export function NotConfigured() {
  const { t } = useTranslation()
  return (
    <div className="center-screen">
      <div className="card">
        <h1>{t('app.name')}</h1>
        <p className="error-text">{t('auth.configMissing')}</p>
        <LanguageSwitch />
      </div>
    </div>
  )
}

/**
 * This account used MyMedia's full door (whole Drive): it came in by the free one on this device,
 * Google must now give the full access (a click is needed to open Google's window).
 */
export function FullAccess() {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  const error = useAuthError()
  return (
    <div className="center-screen">
      <div className="card">
        <img className="logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
        <h1>{t('app.name')}</h1>
        <p>
          <bdi dir="ltr">{user?.email}</bdi>
        </p>
        <p>
          <strong>{t('door.welcome')}</strong>
        </p>
        <div className="actions">
          <button className="btn primary" onClick={() => user && auth.upgrade(user.email, fullProjectFor())}>
            {t('door.continue')}
          </button>
        </div>
        <p className="hint">{t('door.confirmHint')}</p>
        {error === 'scope_denied' && <p className="error-text">{t('door.denied')}</p>}
        {error === 'popup_failed_to_open' && <p className="error-text">{t('auth.popupBlocked')}</p>}
        <p className="hint">
          <button className="btn" onClick={() => signOut()}>
            {t('auth.switchAccount')}
          </button>
        </p>
      </div>
    </div>
  )
}
