import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  door: 'free',
  rootReady: vi.fn(async () => {}),
  createRoot: vi.fn(async () => {}),
  locateRoot: vi.fn(async () => 'missing'),
  findSharedLibraries: vi.fn(async (): Promise<unknown[]> => []),
}))
vi.mock('../session', () => ({ rootReady: m.rootReady }))
vi.mock('../store', () => ({ app: () => ({ door: m.door, settings: { rootName: 'MyMedia' } }) }))
vi.mock('./engine', () => ({ createRoot: m.createRoot, locateRoot: m.locateRoot }))
vi.mock('./library', () => ({ findSharedLibraries: m.findSharedLibraries }))

import { prepareLibrary } from './firstRun'

beforeEach(() => {
  vi.clearAllMocks()
  m.door = 'free'
  m.locateRoot.mockResolvedValue('missing')
  m.findSharedLibraries.mockResolvedValue([])
})

it('creates the folder once, even when asked twice at the same time', async () => {
  await Promise.all([prepareLibrary(), prepareLibrary()])
  expect(m.createRoot).toHaveBeenCalledTimes(1)
  expect(m.createRoot).toHaveBeenCalledWith('MyMedia')
  expect(m.rootReady).toHaveBeenCalledTimes(1)
})

it('does not create a second folder after a try that was cut', async () => {
  m.createRoot.mockRejectedValueOnce(new Error('network'))
  await expect(prepareLibrary()).rejects.toThrow('network')
  m.locateRoot.mockResolvedValue('found')
  expect(await prepareLibrary()).toBe('ready')
  expect(m.createRoot).toHaveBeenCalledTimes(1)
})

it('asks when a MyMedia is shared with the account, then creates its own if wanted', async () => {
  m.door = 'full'
  m.findSharedLibraries.mockResolvedValue([{ id: 'x' }])
  expect(await prepareLibrary()).toBe('choose')
  expect(m.createRoot).not.toHaveBeenCalled()
  expect(await prepareLibrary(true)).toBe('ready')
  expect(m.createRoot).toHaveBeenCalledTimes(1)
})
