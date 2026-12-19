// Usage statistics for MyMedia's admins (api/models.ts, "Statistics"):
// - how long each Google account uses MyMedia: while it is on screen and signed in, the time is counted
//   and sent every 15 minutes and when it is hidden or closed;
// - the visitors who open it without signing in: a random number kept in this browser (no name, no
//   address) and the steps it reached (opened, clicked "Sign in", refused at Google, signed in).
// Nothing is sent from `npm run dev` (its /api is the live site's).

import { auth } from '../auth/google'
import { apiBase, isNative } from '../native'

type Step = 'open' | 'click' | 'refused' | 'signed'

const VISITOR_KEY = 'mymedia.visitor'
const SENT_KEY = 'mymedia.visitSteps'
const TICK_MS = 30 * 1000
const SEND_EVERY_MS = 15 * 60 * 1000
/** A tick later than this (computer asleep): not counted as use. */
const MAX_TICK_MS = 2 * TICK_MS

const off = import.meta.env.DEV || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)

/** Local date, e.g. 2026-12-19. */
function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function visitor(): { id: string; first: number; isNew: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(VISITOR_KEY) ?? 'null') as { id: string; first: number } | null
    if (saved?.id) return { ...saved, isNew: false }
    const v = { id: crypto.randomUUID().replace(/-/g, ''), first: Date.now() }
    localStorage.setItem(VISITOR_KEY, JSON.stringify(v))
    return { ...v, isNew: true }
  } catch {
    // Storage unavailable (private mode): a number for this visit only.
    return { id: crypto.randomUUID().replace(/-/g, ''), first: Date.now(), isNew: true }
  }
}

const me = visitor()

function device(): string {
  if (isNative) return 'app'
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) return 'iphone'
  return /Android/i.test(navigator.userAgent) ? 'android' : 'computer'
}

const lang = () => (document.documentElement.lang || navigator.language || '').slice(0, 2).toLowerCase()

function send(action: 'visit' | 'ping', body: Record<string, unknown>, token: string | null): Promise<boolean> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  // keepalive: still sent when the page is being closed.
  return fetch(`${apiBase}/api/models?action=${action}`, { method: 'POST', headers, body: JSON.stringify(body), keepalive: true }).then(
    (r) => r.ok,
    () => false,
  )
}

/** A step of this visitor, sent once a day. */
export function trackStep(step: Step): void {
  if (off) return
  let sent: { day: string; steps: Step[] } = { day: today(), steps: [] }
  try {
    const saved = JSON.parse(localStorage.getItem(SENT_KEY) ?? 'null') as typeof sent | null
    if (saved?.day === sent.day) sent = saved
    if (sent.steps.includes(step)) return
    sent.steps.push(step)
    localStorage.setItem(SENT_KEY, JSON.stringify(sent))
  } catch {
    // Storage unavailable: sent each time.
  }
  void send('visit', { v: me.id, step, device: device(), lang: lang(), new: me.isNew && step === 'open' }, step === 'signed' ? auth.validToken() : null)
}

let used = 0
let lastTick = Date.now()
let lastSent = Date.now()
let started = false

function counting(): boolean {
  return document.visibilityState === 'visible' && auth.status === 'signedIn'
}

function tick() {
  const now = Date.now()
  if (counting()) used += Math.min(now - lastTick, MAX_TICK_MS)
  lastTick = now
}

/** Sends the time used since the last ping (`force`: even none, to say the account is here). */
function flush(force = false) {
  tick()
  const token = auth.validToken()
  if (!token || (!force && used < 1000)) return
  const s = Math.round(used / 1000)
  used -= s * 1000
  lastSent = Date.now()
  void send('ping', { s, v: me.id, fv: me.first, device: device(), version: __APP_VERSION__, lang: lang() }, token).then((ok) => {
    // Not received (offline…): counted in the next ping.
    if (!ok) used += s * 1000
  })
}

/** Starts the statistics: the visit, and the time of the account once signed in. */
export function startStats(): void {
  if (off || started) return
  started = true
  trackStep('open')
  let signedIn = false
  const onAuth = () => {
    if (auth.status === 'signedIn' && !signedIn) {
      signedIn = true
      trackStep('signed')
      flush(true)
    } else if (auth.status !== 'signedIn') signedIn = false
  }
  auth.subscribe(onAuth)
  onAuth()
  setInterval(() => {
    tick()
    if (Date.now() - lastSent >= SEND_EVERY_MS) flush()
  }, TICK_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
    else lastTick = Date.now()
  })
  window.addEventListener('pagehide', () => flush())
}
