import { afterEach, describe, expect, it, vi } from 'vitest'

// The store reads localStorage at load: a small stand-in in the node test environment.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })

const { lowData, slowConnection } = await import('../src/lib/lowData')
const { app } = await import('../src/store')

function connection(c: Record<string, unknown> | undefined) {
  vi.stubGlobal('navigator', { connection: c && Object.assign(new EventTarget(), c), userAgent: 'Android' })
}

describe('slow connection mode', () => {
  afterEach(() => app().updateSettings({ lowData: 'auto' }))

  it('is slow on 2G/3G, data saver or below 1 Mb/s', () => {
    connection({ effectiveType: '3g' })
    expect(slowConnection()).toBe(true)
    connection({ effectiveType: '4g', saveData: true })
    expect(slowConnection()).toBe(true)
    connection({ effectiveType: '4g', downlink: 0.6 })
    expect(slowConnection()).toBe(true)
    connection({ effectiveType: '4g', downlink: 8 })
    expect(slowConnection()).toBe(false)
  })

  it('without the information (iPhone), only the setting decides', () => {
    connection(undefined)
    expect(lowData()).toBe(false)
    app().updateSettings({ lowData: 'on' })
    expect(lowData()).toBe(true)
  })

  it('"never" wins over a slow connection', () => {
    connection({ effectiveType: '2g' })
    expect(lowData()).toBe(true)
    app().updateSettings({ lowData: 'off' })
    expect(lowData()).toBe(false)
  })
})
