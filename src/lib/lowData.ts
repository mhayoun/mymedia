// Slow connection mode. On a weak phone network (2G/3G, data saver, or the user's choice in the
// settings), MyMedia only loads what is asked for on screen: the thumbnails shown, the photo opened,
// the search, the photos sent. The background work that downloads a lot (analysis of the photos,
// compression, thumbnails prepared in advance) waits until the connection is good again.
// Chrome on Android tells the connection's speed; Safari on iPhone does not: there, the setting.

import { app, useApp } from '../store'

export type LowDataSetting = 'auto' | 'on' | 'off'

type ConnectionInfo = EventTarget & { saveData?: boolean; type?: string; effectiveType?: string; downlink?: number }
const connection = () => (navigator as Navigator & { connection?: ConnectionInfo }).connection

/** Below this many megabits per second (Chrome's estimate), the connection counts as slow. */
const SLOW_MBPS = 1

/** What the browser says of the connection: data saver, 2G/3G, or a very low speed. */
export function slowConnection(): boolean {
  const c = connection()
  if (!c) return false
  if (c.saveData) return true
  if (/2g|3g/.test(c.effectiveType ?? '')) return true
  return typeof c.downlink === 'number' && c.downlink > 0 && c.downlink < SLOW_MBPS
}

/** True when MyMedia loads only what is on screen (the setting, or a slow connection in automatic). */
export function lowData(): boolean {
  const s = app().settings.lowData ?? 'auto'
  return s === 'on' || (s === 'auto' && slowConnection())
}

/** Calls `fn` each time the mode may have changed (connection or setting). Returns the unsubscribe. */
export function watchLowData(fn: () => void): () => void {
  const c = connection()
  c?.addEventListener('change', fn)
  window.addEventListener('online', fn)
  const unsub = useApp.subscribe((s, prev) => {
    if (s.settings.lowData !== prev.settings.lowData) fn()
  })
  return () => {
    c?.removeEventListener('change', fn)
    window.removeEventListener('online', fn)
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
