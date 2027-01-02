import { describe, expect, it } from 'vitest'
import { foldersAbove, linkSources } from '../src/share/stillShared'

const parents: Record<string, string> = { sub: 'album', album: 'cat', cat: 'root' }
const parentOf = (id: string) => parents[id]
const perms = (p: Record<string, boolean>) => async (id: string) => (id in p ? { inherited: p[id] } : null)

describe('an album still visible through a link higher up', () => {
  it('lists the folders that hold it, up to the library', () => {
    expect(foldersAbove('sub', parentOf, 'root')).toEqual(['album', 'cat', 'root'])
    expect(foldersAbove('cat', parentOf, 'root')).toEqual(['root'])
    expect(foldersAbove('root', parentOf, 'root')).toEqual([])
  })
  it('names the category when only the category is shared', async () => {
    expect(await linkSources(['cat', 'root'], perms({ cat: false }), true)).toEqual(['cat'])
  })
  it('names the library, not the category that inherits from it', async () => {
    expect(await linkSources(['cat', 'root'], perms({ cat: true, root: false }), true)).toEqual(['root'])
  })
  it('names both when both have their own link', async () => {
    expect(await linkSources(['cat', 'root'], perms({ cat: false, root: false }), true)).toEqual(['cat', 'root'])
  })
  it('keeps the highest one when Google does not tell which are inherited', async () => {
    expect(await linkSources(['cat', 'root'], perms({ cat: false, root: false }), false)).toEqual(['root'])
  })
  it('skips a folder that cannot be read', async () => {
    const read = async (id: string) => {
      if (id === 'cat') throw new Error('404')
      return { inherited: false }
    }
    expect(await linkSources(['cat', 'root'], read, true)).toEqual(['root'])
  })
})
