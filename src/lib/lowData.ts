// Slow connection mode. On a weak phone network (2G/3G, data saver, or the user's choice in the
// settings), MyMedia only loads what is asked for on screen: the thumbnails shown, the photo opened,
// the search, the photos sent. The background work that downloads a lot (analysis of the photos,
// compression, thumbnails prepared in advance) waits until the connection is good again.
// Chrome on Android tells the connection's speed; Safari on iPhone does not: there, the setting.

import { app, useApp } from '../store'
import { freshTest, subscribeSpeed } from '../sync/speed'

export type LowDataSetting = 'auto' | 'on' | 'off'

type ConnectionInfo = EventTarget & { saveData?: boolean; type?: string; effectiveType?: string; downlink?: number }
const connection = () => (navigator as Navigator & { connection?: ConnectionInfo }).connection

/** Below this many megabits per second, the connection counts as slow. */
const SLOW_MBPS = 1
/** From this many on, it does not, even when Chrome calls it "3G": it does so for a fast line that answers slowly. */
const ENOUGH_MBPS = 2

export type SlowReason = 'setting' | 'saveData' | 'network'

/** Whether the network is weak. A recent speed test is believed first, except on mobile data (it may date from the Wi-Fi). */
function weakNetwork(c: ConnectionInfo): boolean {
  const tested = c.type === 'cellular' ? null : freshTest()
  if (tested !== null) return tested < SLOW_MBPS
  const mbps = typeof c.downlink === 'number' && c.downlink > 0 ? c.downlink : null
  if (mbps !== null && mbps < SLOW_MBPS) return true
  return /2g|3g/.test(c.effectiveType ?? '') && (mbps === null || mbps < ENOUGH_MBPS)
}

function connectionReason(): 'saveData' | 'network' | null {
  const c = connection()
  if (!c) return null
  return c.saveData ? 'saveData' : weakNetwork(c) ? 'network' : null
}

/** What is known of the connection: data saver, or a weak network. */
export function slowConnection(): boolean {
  return connectionReason() !== null
}

/** Why the mode is on (null: it is off). `testable`: a good speed test would turn it off. */
export function slowInfo(): { reason: SlowReason | null; testable: boolean } {
  const s = app().settings.lowData ?? 'auto'
  const reason = s === 'on' ? 'setting' : s === 'off' ? null : connectionReason()
  return { reason, testable: reason === 'network' && connection()?.type !== 'cellular' }
}

/** True when MyMedia loads only what is on screen (the setting, or a slow connection in automatic). */
export function lowData(): boolean {
  return slowInfo().reason !== null
}

/** Calls `fn` each time the mode may have changed (connection, speed test or setting). Returns the unsubscribe. */
export function watchLowData(fn: () => void): () => void {
  const c = connection()
  c?.addEventListener('change', fn)
  window.addEventListener('online', fn)
  const unspeed = subscribeSpeed(fn)
  const unsub = useApp.subscribe((s, prev) => {
    if (s.settings.lowData !== prev.settings.lowData) fn()
  })
  return () => {
    c?.removeEventListener('change', fn)
    window.removeEventListener('online', fn)
    unspeed()
    unsub()
  }
}

/** Once the mode ends (better connection, or the setting changed), calls `fn` once. */
let waiting: (() => void)[] = []
let stop: (() => void) | null = null
export function whenNotLowData(fn: () => void): void {
  waiting.push(fn)
  stop ??= watchLowData(() => {
    if (lowData()) return
    const list = waiting
    waiting = []
    stop?.()
    stop = null
    for (const f of list) f()
  })
}
