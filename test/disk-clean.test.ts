import { describe, expect, it } from 'vitest'
import { bitsApart, blurred, burstGroups, copyGroups, firstTicks, inTrash, printOf, TRASH_DIR } from '../src/lib/diskClean'

const shot = (key: string, time: number, print: bigint, sharpness: number) => ({ key, time, print, sharpness })

describe('clean the disk', () => {
  it('prints a picture from brightness steps', () => {
    const rising = Array.from({ length: 72 }, (_, i) => i % 9)
    const falling = rising.map((v) => 8 - v)
    expect(printOf(rising)).toBe(0n)
    expect(printOf(falling)).toBe((1n << 64n) - 1n)
    expect(bitsApart(0b1011n, 0b0001n)).toBe(2)
  })

  it('groups a burst, sharpest first, and leaves apart shots far in time or unlike', () => {
    const groups = burstGroups([
      shot('a', 0, 0b1111n, 50),
      shot('b', 1000, 0b1110n, 200),
      shot('c', 2000, 0b1100n, 90),
      shot('d', 60_000, 0b1100n, 90), // a minute later
      shot('e', 61_000, (1n << 64n) - 1n, 90), // another scene
    ])
    expect(groups.map((g) => g.map((p) => p.key))).toEqual([['b', 'c', 'a']])
  })

  it('lists the blurred ones, most blurred first', () => {
    expect(blurred([shot('a', 0, 0n, 70), shot('b', 0, 0n, 20), shot('c', 0, 0n, 300)]).map((p) => p.key)).toEqual(['b', 'a'])
  })

  it('finds copies and ticks all but one of each group', () => {
    const copies = copyGroups([
      { key: 'x/1.jpg', hash: 'h1' },
      { key: 'a/1 (1).jpg', hash: 'h1' },
      { key: 'b.jpg', hash: 'h2' },
    ])
    expect(copies.map((g) => g.map((f) => f.key))).toEqual([['a/1 (1).jpg', 'x/1.jpg']])
    const bursts = [[{ key: 's' }, { key: 't' }]]
    // "s" is the sharpest of its burst but blurred: still kept, a burst never loses all its shots.
    expect([...firstTicks(copies, bursts, [{ key: 's' }, { key: 'z' }])].sort()).toEqual(['t', 'x/1.jpg', 'z'])
  })

  it('knows the trash folder', () => {
    expect(inTrash(`birds/${TRASH_DIR}/a.jpg`)).toBe(true)
    expect(inTrash('birds/a.jpg')).toBe(false)
  })
})
