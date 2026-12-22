// What a phone needs for long work (compressing a video).

export function isPhone(): boolean {
  const ua = navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  return ua.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

/** Keeps the phone's screen on while the task runs (a phone asleep stops the page's work). */
export async function withScreenOn<T>(task: () => Promise<T>): Promise<T> {
  if (!isPhone() || !('wakeLock' in navigator)) return task()
  const lock: { now: WakeLockSentinel | null } = { now: null }
  let over = false
  // The browser drops it each time the page is hidden: asked again when it is shown.
  const keep = async () => {
    if (over || document.visibilityState !== 'visible') return
    const l = await navigator.wakeLock.request('screen').catch(() => null)
    if (over) void l?.release()
    else lock.now = l
  }
  const shown = () => void keep()
  document.addEventListener('visibilitychange', shown)
  void keep()
  try {
    return await task()
  } finally {
    over = true
    document.removeEventListener('visibilitychange', shown)
    void lock.now?.release().catch(() => undefined)
  }
}
