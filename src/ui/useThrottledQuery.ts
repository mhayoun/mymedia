// Like Dexie's useLiveQuery, but a burst of changes (a load from Drive, the analysis of
// thousands of photos) runs the query again at most every `wait` ms: on a phone, reading
// every photo again after each change made the app slow to answer while it loaded.

import Dexie, { type ObservabilitySet } from 'dexie'
import { useEffect, useState } from 'react'

export function useThrottledQuery<T>(query: () => Promise<T>, tables: string[], deps: unknown[], wait = 1200): T | undefined {
  const [value, setValue] = useState<T>()
  useEffect(() => {
    let alive = true
    let running = false
    let pending = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let last = 0
    const run = async () => {
      running = true
      last = Date.now()
      try {
        const v = await query()
        if (alive) setValue(() => v)
      } catch (e) {
        console.warn('[MyMedia] query failed', e)
      } finally {
        running = false
        if (pending && alive) {
          pending = false
          schedule()
        }
      }
    }
    // A change after a quiet moment is shown at once; during a burst, once per `wait`.
    const schedule = () => {
      if (running) {
        pending = true
        return
      }
      if (timer) return
      timer = setTimeout(
        () => {
          timer = null
          void run()
        },
        Math.max(0, last + wait - Date.now()),
      )
    }
    const parts = tables.map((t) => `/${t}/`)
    const onChange = (changed: ObservabilitySet) => {
      if (Object.keys(changed).some((k) => parts.some((p) => k.includes(p)))) schedule()
    }
    Dexie.on.storagemutated.subscribe(onChange)
    setValue(undefined)
    void run()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
      Dexie.on.storagemutated.unsubscribe(onChange)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}
