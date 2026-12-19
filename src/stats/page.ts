// The statistics page (stats.html, www.media-keep.com/stats), for MyMedia's admins (MYMEDIA_ADMINS):
// who used MyMedia and how long, and the visitors who did not sign in. In French.

import { auth } from '../auth/google'
import { isConfigured, loadConfig } from '../config'
import { call, ShopError } from '../models/shop'

type Device = 'computer' | 'android' | 'iphone' | 'app'

interface DayUse {
  day: string
  s: number
  n: number
  first: string
  last: string
  devices: Device[]
}

interface Account {
  email: string
  since: string
  firstVisit: string | null
  last: string
  daysActive: number
  seconds: number
  sessions: number
  devices: Device[]
  version: string
  lang: string
  door: 'free' | 'mymedia' | 'pro'
  pro: 'free' | 'year' | 'life' | 'offered'
  proUntil: string | null
  days: DayUse[]
}

interface StepCounts {
  visitors: number
  newVisitors: number
  clicked: number
  refused: number
  signed: number
  notContinued: number
}

interface Stats {
  from: string
  to: string
  accounts: Account[]
  funnel: StepCounts
  byDevice: Partial<Record<Device, StepCounts>>
  daily: { day: string; visitors: number; notContinued: number; accounts: number; seconds: number }[]
}

const PERIODS = [
  { days: 1, label: "Aujourd'hui" },
  { days: 7, label: '7 jours' },
  { days: 30, label: '30 jours' },
  { days: 0, label: 'Tout' },
]
const FILTERS = [
  { id: 'all', label: 'Tous' },
  { id: 'free', label: 'Gratuits' },
  { id: 'pro', label: 'Pro' },
] as const
type Filter = (typeof FILTERS)[number]['id']

const DEVICE_NAMES: Record<Device, string> = { computer: 'Ordinateur', android: 'Android', iphone: 'iPhone', app: 'Appli Android' }
const DOOR_NAMES: Record<Account['door'], string> = { free: 'MyMedia Free', mymedia: 'Accès complet', pro: 'MyMedia Pro' }

const root = document.getElementById('root')!
let days = 7
let filter: Filter = 'all'
let data: Stats | null = null
const open = new Set<string>()

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function duration(seconds: number): string {
  if (seconds < 60) return seconds > 0 ? '< 1 min' : '0'
  const m = Math.round(seconds / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

const dateTime = (iso: string) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–'
const date = (iso: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–')
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)} %` : '–')

function proTag(a: Account): string {
  if (a.pro === 'free') return '<span class="tag">Gratuit</span>'
  if (a.pro === 'life') return '<span class="tag pro">Pro à vie</span>'
  if (a.pro === 'offered') return '<span class="tag pro">Pro offert</span>'
  return `<span class="tag pro">Pro jusqu'au ${date(a.proUntil ?? '')}</span>`
}

/** Time from the first visit of the site to the first sign-in, when known. */
function delay(a: Account): string {
  if (!a.firstVisit) return ''
  const s = (Date.parse(a.since) - Date.parse(a.firstVisit)) / 1000
  return s < 0 ? '' : ` · connecté ${s < 3600 ? duration(s) : s < 86400 * 2 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} jours`} après sa 1re visite`
}

function card(n: string | number, label: string, cls = ''): string {
  return `<div class="card"><div class="n ${cls}">${n}</div><div class="l">${label}</div></div>`
}

function render() {
  if (!data) return
  const accounts = data.accounts.filter((a) => filter === 'all' || (filter === 'pro' ? a.pro !== 'free' : a.pro === 'free'))
  const total = accounts.reduce((s, a) => s + a.seconds, 0)
  const f = data.funnel
  const funnelRow = (name: string, c: StepCounts) => `<tr>
      <td>${name}</td>
      <td class="num">${c.visitors}</td>
      <td class="num">${c.newVisitors}</td>
      <td class="num">${c.clicked} <span class="muted">(${pct(c.clicked, c.visitors)})</span></td>
      <td class="num">${c.refused}</td>
      <td class="num">${c.signed} <span class="muted">(${pct(c.signed, c.visitors)})</span></td>
      <td class="num bad">${c.notContinued} <span class="muted">(${pct(c.notContinued, c.visitors)})</span></td>
    </tr>`

  root.innerHTML = `
    <h1>MyMedia – statistiques</h1>
    <div class="muted">Du ${esc(day(data.from))} au ${esc(day(data.to))} (heure d'Israël) · compté depuis la mise en ligne des statistiques</div>
    <div class="bar">
      ${PERIODS.map((p) => `<button data-days="${p.days}" aria-pressed="${p.days === days}">${p.label}</button>`).join('')}
      <span class="sep"></span>
      ${FILTERS.map((x) => `<button data-filter="${x.id}" aria-pressed="${x.id === filter}">${x.label}</button>`).join('')}
      <span class="sep"></span>
      <button data-reload>Actualiser</button>
    </div>

    <div class="cards">
      ${card(accounts.length, 'comptes actifs')}
      ${card(duration(total), 'temps total')}
      ${card(duration(accounts.length ? Math.round(total / accounts.length) : 0), 'temps moyen par compte')}
      ${card(f.visitors, 'visiteurs')}
      ${card(f.signed, 'se sont connectés')}
      ${card(f.notContinued, "n'ont pas continué", 'bad')}
    </div>

    <h2>Visiteurs : où ils s'arrêtent</h2>
    <div class="wrap"><table>
      <thead><tr><th>Appareil</th><th class="num">Visiteurs</th><th class="num">Nouveaux</th><th class="num">Ont cliqué « Se connecter »</th>
        <th class="num">Ont refusé chez Google</th><th class="num">Se sont connectés</th><th class="num">N'ont pas continué</th></tr></thead>
      <tbody>
        ${funnelRow('<b>Tous</b>', f)}
        ${(Object.keys(DEVICE_NAMES) as Device[])
          .filter((d) => data!.byDevice[d])
          .map((d) => funnelRow(DEVICE_NAMES[d], data!.byDevice[d]!))
          .join('')}
      </tbody>
    </table></div>

    <h2>Comptes (${accounts.length})</h2>
    <div class="wrap"><table>
      <thead><tr><th>Compte</th><th>Première connexion</th><th>Dernière connexion</th><th class="num">Jours actifs</th>
        <th class="num">Sessions</th><th class="num">Temps sur la période</th><th>Appareil</th><th>Version</th><th>Pro</th></tr></thead>
      <tbody>
        ${
          accounts.length
            ? accounts
                .map(
                  (a) => `<tr class="account" data-email="${esc(a.email)}">
          <td>${open.has(a.email) ? '▾' : '▸'} ${esc(a.email)}</td>
          <td>${esc(date(a.since))}</td>
          <td>${esc(dateTime(a.last))}</td>
          <td class="num">${a.daysActive}</td>
          <td class="num">${a.sessions}</td>
          <td class="num"><b>${duration(a.seconds)}</b></td>
          <td>${a.devices.map((d) => DEVICE_NAMES[d] ?? d).join(', ')}</td>
          <td>${esc(a.version)}</td>
          <td>${proTag(a)}</td>
        </tr>${
          open.has(a.email)
            ? `<tr class="detail"><td colspan="9">
          <div class="muted" style="padding:8px 0">${DOOR_NAMES[a.door] ?? esc(a.door)} · langue ${esc(a.lang)}${esc(delay(a))}</div>
          <table><thead><tr><th>Jour</th><th>De</th><th>À</th><th class="num">Sessions</th><th class="num">Temps</th><th>Appareil</th></tr></thead><tbody>
          ${a.days
            .map(
              (d) => `<tr><td>${esc(day(d.day))}</td>
              <td>${new Date(d.first).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td>
              <td>${new Date(d.last).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td>
              <td class="num">${d.n}</td><td class="num">${duration(d.s)}</td>
              <td>${d.devices.map((x) => DEVICE_NAMES[x] ?? x).join(', ')}</td></tr>`,
            )
            .join('')}
          </tbody></table></td></tr>`
            : ''
        }`,
                )
                .join('')
            : '<tr><td colspan="9" class="muted">Aucun compte sur cette période.</td></tr>'
        }
      </tbody>
    </table></div>

    <h2>Jour par jour</h2>
    <div class="wrap"><table>
      <thead><tr><th>Jour</th><th class="num">Visiteurs</th><th class="num">N'ont pas continué</th><th class="num">Comptes actifs</th><th class="num">Temps total</th></tr></thead>
      <tbody>
        ${
          data.daily.length
            ? data.daily
                .map(
                  (r) =>
                    `<tr><td>${esc(day(r.day))}</td><td class="num">${r.visitors}</td><td class="num bad">${r.notContinued}</td><td class="num">${r.accounts}</td><td class="num">${duration(r.seconds)}</td></tr>`,
                )
                .join('')
            : '<tr><td colspan="5" class="muted">Rien sur cette période.</td></tr>'
        }
      </tbody>
    </table></div>
    <p class="muted" style="margin-top:24px">Le jour par jour compte les comptes de tous les types (le filtre Gratuits / Pro ne s'applique qu'aux cartes et au tableau des comptes).</p>
  `
}

function message(html: string) {
  root.innerHTML = `<div class="center">${html}</div>`
}

async function load() {
  if (!data) message('<p class="muted">Chargement des statistiques…</p>')
  try {
    data = await call<Stats>('GET', `?action=stats&days=${days}`)
    render()
  } catch (e) {
    if (e instanceof ShopError && e.status === 403) {
      message(`<h1>Accès réservé aux administrateurs</h1><p class="muted">Ce compte n'a pas accès aux statistiques.</p>
        <p><button class="primary" data-switch>Changer de compte</button></p>`)
    } else message(`<h1>Statistiques indisponibles</h1><p class="muted">${esc((e as Error).message)}</p><p><button data-reload>Réessayer</button></p>`)
  }
}

root.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('button, tr.account')
  if (!el) return
  if (el.dataset.days !== undefined) {
    days = Number(el.dataset.days)
    void load()
  } else if (el.dataset.filter) {
    filter = el.dataset.filter as Filter
    render()
  } else if (el.dataset.email) {
    const email = el.dataset.email
    if (open.has(email)) open.delete(email)
    else open.add(email)
    render()
  } else if (el.hasAttribute('data-reload')) void load()
  else if (el.hasAttribute('data-signin')) auth.signIn(!auth.loginHint)
  else if (el.hasAttribute('data-switch')) auth.signIn(true)
})

async function start() {
  const cfg = await loadConfig()
  if (!isConfigured(cfg)) return message('<h1>MyMedia n\'est pas configuré</h1>')
  await auth.init(cfg.googleClientId, cfg.googleFreeClientId ?? '', cfg.googleProClientId ?? '')
  let loaded = false
  const show = () => {
    if (auth.status === 'signedIn') {
      if (!loaded) {
        loaded = true
        void load()
      }
    } else if (!loaded)
      message(`<h1>MyMedia – statistiques</h1><p class="muted">Connectez-vous avec un compte administrateur.</p>
        <p><button class="primary" data-signin>Se connecter avec Google</button></p>`)
  }
  auth.subscribe(show)
  show()
}

void start().catch((e: unknown) => message(`<h1>Erreur</h1><p class="muted">${esc((e as Error).message ?? String(e))}</p>`))
