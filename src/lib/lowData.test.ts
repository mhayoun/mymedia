import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const settings: { lowData?: 'auto' | 'on' | 'off' } = {}
vi.mock('../store', () => ({ app: () => ({ settings }), useApp: { subscribe: () => () => undefined } }))
let test: number | null = null
vi.mock('../sync/speed', () => ({ freshTest: () => test, subscribeSpeed: () => () => undefined }))
const { lowData, slowInfo } = await import('./lowData')

const net = (c: object) => vi.stubGlobal('navigator', { connection: c })
beforeEach(() => {
  settings.lowData = 'auto'
  test = null
})
afterEach(() => vi.unstubAllGlobals())

describe('slow connection mode', () => {
  it('is on for a weak network or the data saver', () => {
    net({ effectiveType: '3g', downlink: 1.2 })
    expect(slowInfo()).toEqual({ reason: 'network', testable: true })
    net({ effectiveType: '4g', downlink: 0.5 })
    expect(lowData()).toBe(true)
    net({ effectiveType: '4g', downlink: 10, saveData: true })
    expect(slowInfo().reason).toBe('saveData')
  })
  it('is off for a fast line that only answers slowly (Chrome calls it 3G)', () => {
    net({ effectiveType: '3g', downlink: 8 })
    expect(lowData()).toBe(false)
  })
  it('believes a recent speed test more than the browser, except on mobile data', () => {
    test = 134
    net({ effectiveType: '3g', downlink: 0.6 })
    expect(lowData()).toBe(false)
    net({ effectiveType: '3g', downlink: 0.6, type: 'cellular' })
    expect(slowInfo()).toEqual({ reason: 'network', testable: false })
  })
  it('follows the setting', () => {
    test = 134
    net({ effectiveType: '4g', downlink: 10 })
    settings.lowData = 'on'
    expect(slowInfo().reason).toBe('setting')
    settings.lowData = 'off'
    net({ effectiveType: '2g', downlink: 0.1 })
    expect(lowData()).toBe(false)
  })
})
