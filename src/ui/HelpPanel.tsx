import { ChevronDown, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { HELP, menuLine } from '../help/content'
import { useApp } from '../store'

/** Splits "Lead sentence. The rest" so the lead can be shown in bold. */
function lead(text: string): [string, string] {
  const m = /^(.+?[.?:؟])\s+(.*)$/s.exec(text)
  return m && m[1].length < 90 ? [m[1], m[2]] : ['', text]
}

/** One line of the help, which opens on its text and closes the one open before. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    // Same name: the browser closes the one open before. A long one closed above moves the page: back to the title.
    <details name="help" onToggle={(e) => e.currentTarget.open && e.currentTarget.querySelector('summary')?.scrollIntoView({ block: 'nearest' })}>
      <summary>
        <h3>{title}</h3>
        <ChevronDown size={18} aria-hidden />
      </summary>
      {children}
    </details>
  )
}

/** The points of a section, each with its first words in bold. */
function Items({ items }: { items?: string[] }) {
  return items?.map((item) => {
    const [bold, rest] = lead(item)
    return (
      <li key={item}>
        {bold && <strong>{bold} </strong>}
        {rest}
      </li>
    )
  })
}

/** In-app help, in the interface language: one line per section, one per scenario, then one per line of the ☰ menu. */
export function HelpPanel() {
  const { t } = useTranslation()
  const language = useApp((s) => s.settings.language)
  const set = useApp((s) => s.set)
  const help = HELP[language] ?? HELP.en
  const close = () => set({ helpOpen: false })
  return (
    <>
      <div className="drawer-backdrop" onClick={close} />
      <aside className="drawer help" role="dialog" aria-modal="true" aria-label={help.title}>
        <header>
          <h2>{help.title}</h2>
          <button className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X />
          </button>
        </header>
        <p className="help-tagline">{help.tagline}</p>
        {help.sections.map((s) => (
          <Fold key={s.title} title={s.title}>
            {s.intro && <p>{s.intro}</p>}
            <ul>
              <Items items={s.items} />
            </ul>
          </Fold>
        ))}
        <h2 className="help-menu-title">{help.scenarios.title}</h2>
        <p className="help-menu-intro">{help.scenarios.intro}</p>
        {help.scenarios.items.map((s) => (
          <Fold key={s.title} title={s.title}>
            {s.intro && <p>{s.intro}</p>}
            <ol>
              <Items items={s.items} />
            </ol>
          </Fold>
        ))}
        <h2 className="help-menu-title">{help.menu.title}</h2>
        <p className="help-menu-intro">{help.menu.intro}</p>
        {help.menu.items.map((item) => {
          const [name, text] = menuLine(item)
          return (
            <Fold key={name} title={name}>
              <p>{text}</p>
            </Fold>
          )
        })}
      </aside>
    </>
  )
}
