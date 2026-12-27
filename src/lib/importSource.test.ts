import { describe, expect, it } from 'vitest'
import { fileSource, importSources, sourceAlbums } from './importSource'

const at = (path: string, pick = 0) => ({ pick, file: Object.defineProperty(new File([], path.split('/').pop()!), 'webkitRelativePath', { value: path.includes('/') ? path : '' }) })

describe('where imported files were', () => {
  it('one line per folder chosen, two of the same name apart, and one for loose files', () => {
    const list = importSources([at('100NIKON/a.jpg'), at('100NIKON/x/b.jpg'), at('100NIKON/a.jpg', 1), at('c.jpg', 2)])
    expect(list.map((s) => [s.folder, s.count])).toEqual([['100NIKON', 2], ['100NIKON', 1], ['', 1]])
    expect(new Set(list.map((s) => s.id)).size).toBe(3)
  })
  it('each file keeps its own folder below the path typed', () => {
    expect(fileSource(at('test02/a.jpg'))).toEqual({ from: 'test02' })
    expect(fileSource(at('test02/day 1/a.jpg'), 'E:\\Photos\\test02\\')).toEqual({ from: 'test02', path: 'E:\\Photos\\test02\\day 1' })
    expect(fileSource(at('test02/a.jpg'), ' /home/me/test02 ')).toEqual({ from: 'test02', path: '/home/me/test02' })
  })
  it('the album line each folder is shown on', () => {
    const placed = (path: string, relDir: string[], pick = 0) => ({ ...at(path, pick), relDir })
    const rows = sourceAlbums([
      placed('test01/a.jpg', ['Birds', 'test01']),
      placed('test01/x/b.jpg', ['Birds', 'test01', 'x']),
      placed('test02/c.jpg', ['test02']),
      placed('test02/c.jpg', ['test02'], 1),
      placed('130NIKON/d.jpg', []),
      placed('direct/e.jpg', []),
      placed('f.jpg', []),
    ])
    expect([...rows].map(([k, s]) => [k, s.id, s.count])).toEqual([['Birds/test01', '0/test01', 2], ['test02', '0/test02', 1]])
  })
  it('loose files: the folder typed is where they come from', () => {
    expect(fileSource(at('a.jpg'), 'E:\\Photos\\Paris')).toEqual({ from: 'Paris', path: 'E:\\Photos\\Paris' })
    expect(fileSource(at('a.jpg'))).toEqual({ from: '' })
  })
})
