// App start-up and sign-in flow.

import { auth, saveDoor, savedDoor, saveProject } from './auth/google'
import { isConfigured, loadConfig } from './config'
import { about, NetworkError } from './drive/api'
import { loadUser, locateRoot, openCachedUser, syncNow } from './sync/engine'
import { app } from './store'
import { usesFullDoor } from './models/pro'
import { chosenLibrary, openLibrary, takeLibraryLost } from './sync/library'
import { keepStreamTokenFresh } from './sync/stream'
import { startStats } from './stats/track'

let sessionStarted = false

export type BootResult = 'ok' | 'notConfigured'

export async function boot(): Promise<BootResult> {
  const cfg = await loadConfig()
  if (!isConfigured(cfg)) return 'notConfigured'

  // Show the last account's saved gallery immediately (also works offline).
  const hint = auth.loginHint
  const cached = hint ? await openCachedUser(hint).catch(() => false) : false
  if (cached) app().set({ phase: 'app' })

  try {
    await auth.init(cfg.googleClientId, cfg.googleFreeClientId ?? '', cfg.googleProClientId ?? '')
  } catch (e) {
    // Offline: Google's script cannot load. Cached browsing still works.
    console.warn('[MyMedia]', e)
  }

  startStats()
  void keepLocalData()
  auth.subscribe(() => {
    if (auth.status !== 'signedIn') return
    if (!sessionStarted) void startSession()
    else void checkAccount()
  })
  keepStreamTokenFresh()

  if (cached) {
    // Requests wait for a valid token; if it has expired, the Reconnect banner shows.
    void startSession()
  } else if (auth.status === 'signedIn') {
    void startSession()
  } else {
    app().set({ phase: 'signedOut' })
  }
  return 'ok'
}

/**
 * Asks the browser to keep MyMedia's data on the device. Without it, Chrome on Android may clear
 * it when the phone is short of space: the whole library is then read again from Drive, which
 * takes long on a phone connection. Chrome answers by itself (no question to the user).
 */
async function keepLocalData() {
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return
    const kept = await navigator.storage.persist()
    console.info('[MyMedia] local data kept by the browser:', kept)
  } catch (e) {
    console.warn('[MyMedia] storage.persist', e)
  }
}

export async function startSession(): Promise<void> {
  if (sessionStarted) return
  sessionStarted = true
  try {
    const previous = app().user?.email
    await loadUser()
    const email = app().user!.email
    if (auth.door === 'free') {
      // Before anything touches the library: an account that used the full door must not open it by the free one
      // (its folder and older files are invisible there; MyMedia would think them removed).
      const full = await usesFullDoor(email)
      // Server unreachable: an account already known here as free goes on; a new one waits (it may be a full one).
      if (full === null && savedDoor(email) !== 'free') throw new Error(DOOR_UNKNOWN)
      if (full) {
        // The full door's screen needs a click (FullAccess).
        app().set({ phase: 'fullAccess', door: 'free' })
        return
      }
      // Others' libraries need the full door.
      if (chosenLibrary(email)) return openLibrary(email, null)
    }
    saveDoor(email, auth.door)
    if (auth.door === 'full') saveProject(email, auth.project)
    app().set({ door: auth.door })
    // The shared MyMedia that was open is no longer shared: the user's own is open, say why.
    if (takeLibraryLost()) app().set({ toast: { key: 'library.lost' } })
    if (previous && previous !== app().user?.email) {
      app().set({ rootId: null, filters: { categoryId: null, albumId: null, type: 'all' } })
    }
    const root = await locateRoot()
    if (root === 'missing') {
      app().set({ phase: 'setup' })
      return
    }
    if (root === 'removed') {
      app().set({ phase: 'rootMissing' })
      return
    }
    app().set({ phase: 'app' })
    await syncNow()
  } catch (e) {
    console.error('[MyMedia] session start failed', e)
    app().set({ error: 'errors.syncFailed' })
    sessionStarted = false
    // The server or Drive out of reach: tried again by itself.
    if (e instanceof NetworkError || (e instanceof Error && e.message === DOOR_UNKNOWN)) retryLater()
  }
}

const DOOR_UNKNOWN = 'door unknown'
const RETRY_MS = 30_000

let retryTimer: ReturnType<typeof setTimeout> | null = null
/** Starts the session again when the network is back, else a little later. */
function retryLater() {
  const again = () => {
    window.removeEventListener('online', again)
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = null
    if (auth.loginHint) void startSession()
  }
  if (retryTimer) return
  window.addEventListener('online', again)
  retryTimer = setTimeout(again, RETRY_MS)
}

let checkedSerial = -1

/**
 * A new token may belong to another account (another one picked in Google's
 * window on Reconnect): the open account's library must not go on with it.
 */
async function checkAccount() {
  if (auth.serial === checkedSerial) return
  checkedSerial = auth.serial
  const open = app().user?.email
  if (!open) return
  const now = await about().catch(() => null)
  if (now && now.email.toLowerCase() !== open.toLowerCase()) {
    auth.loginHint = null
    location.reload()
  }
}

/** After the root folder was created or restored. */
export async function rootReady(): Promise<void> {
  const root = await locateRoot()
  if (root !== 'found') return
  app().set({ phase: 'app' })
  await syncNow({ full: true })
}

export function signOut() {
  auth.signOut()
  sessionStarted = false
  app().set({ phase: 'signedOut', user: null, rootId: null, viewerId: null, settingsOpen: false })
}
