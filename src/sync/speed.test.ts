import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('a speed test counts only on the kind of network it was made on, and for half an hour', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'cellular', downlink: 0.6 })
  vi.stubGlobal('navigator', { connection })
  const saved = { down: 12, at: Date.now(), type: 'cellular' }
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(saved) })
  const { freshTest, currentMbps } = await import('./speed')
  expect(freshTest()).toBe(12)
  connection.type = 'wifi'
  expect(freshTest()).toBeNull()
  expect(currentMbps()).toBe(0.6)
  connection.type = 'cellular'
  vi.spyOn(Date, 'now').mockReturnValue(saved.at + 31 * 60_000)
  expect(freshTest()).toBeNull()
  vi.restoreAllMocks()
})
