import { describe, expect, it } from 'vitest'
import { filesByDay, isBigPick, knownNames, localDay } from '../src/lib/importDays'

const at = (day: string, h = 10) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`).getTime()
const file = (name: string, size: number, day: string, h?: number) => ({ name, size, lastModified: at(day, h) })

describe('big folder by day', () => {
  it('is big from 1000 files or 5 GB', () => {
    expect(isBigPick(Array.from({ length: 1000 }, () => ({ size: 1 })))).toBe(false)
    expect(isBigPick(Array.from({ length: 1001 }, () => ({ size: 1 })))).toBe(true)
    expect(isBigPick([{ size: 6 * 1024 ** 3 }])).toBe(true)
  })

  it('groups by local day, oldest first, with sizes', () => {
    const days = filesByDay([file('b.jpg', 5, '2026-09-23', 23), file('a.jpg', 3, '2026-09-15', 0), file('c.jpg', 2, '2026-09-23', 1)], new Set())
    expect(days.map((d) => [d.day, d.files.length, d.bytes])).toEqual([
      ['2026-09-15', 1, 3],
      ['2026-09-23', 2, 7],
    ])
    expect(localDay(at('2026-09-23', 23))).toBe('2026-09-23')
  })

  it('counts files already in MyMedia by name and size, compressed copies by their original size', () => {
    const known = knownNames([
      { name: 'DSC_0001.JPG', size: 100 },
      { name: 'dsc_0002.jpg', size: 40, appProperties: { mymedia_original_size: '200' } },
    ])
    const [d] = filesByDay([file('DSC_0001.JPG', 100, '2026-09-15'), file('DSC_0002.JPG', 200, '2026-09-15'), file('DSC_0003.JPG', 100, '2026-09-15')], known)
    expect(d.inMyMedia).toBe(2)
  })
})
