import { describe, expect, it } from 'vitest'
import { planDiskSync } from './diskSync'
import type { WalkedFile } from './importPlan'
import type { FolderNode } from './tree'
import { diffGroups, diskAlbums, diskPlaces, planTwoWay, scopedGroups, syncKey, wholeFolder, equivalentDir, type RemovedMedia, type TwoWayMedia } from './twoWaySync'

const R = 'root'
const folders = new Map<string, FolderNode>(
  [
    { id: 'voy', name: 'Voyages', parentId: R },
    { id: 'par', name: 'Paris', parentId: 'voy' },
    { id: 'rom', name: 'Rome', parentId: 'voy' },
    { id: 'day', name: 'Jour 1', parentId: 'rom' },
  ].map((f) => [f.id, f]),
)
const file = (dirs: string[], name: string, size: number, type: WalkedFile['type'] = 'photo'): WalkedFile => ({ dirs, name, size, type })
const media = (id: string, name: string, size: number, extra: Partial<TwoWayMedia> = {}): TwoWayMedia => ({
  id, name, size, folderId: 'par', takenAt: '2020-01-01T00:00:00', imported: true, type: 'photo', ...extra,
})
const plan = (disk: WalkedFile[], m: TwoWayMedia[], seen: string[] = [], removed: RemovedMedia[] = []) =>
  planTwoWay({ disk, media: m, removed, seen: new Set(seen), diskName: 'Photos', diskPath: '' })
const from = 'E:\\Photos\\Paris'

describe('planTwoWay', () => {
  it('new files on each side, a compressed one found again', () => {
    const p = plan([file(['Paris'], 'a.HEIC', 500), file(['Paris'], 'new.jpg', 3)], [media('a', 'a.jpg', 90, { originalSize: 500 }), media('c', 'cam.jpg', 7)])
    expect(p.newOnDisk.map((f) => f.name)).toEqual(['new.jpg'])
    expect(p.newInMedia.map((m) => m.id)).toEqual(['c'])
    expect([p.both, p.erasedInMedia, p.erasedOnDisk]).toEqual([1, [], []])
  })

  it('erased on one side since the last sync: asked, never copied back', () => {
    const p = plan([file(['Paris'], 'a.jpg', 1)], [media('b', 'b.jpg', 2)], [syncKey('a.jpg', 1), syncKey('b.jpg', 2)])
    expect(p.erasedInMedia.map((f) => f.name)).toEqual(['a.jpg'])
    expect(p.erasedOnDisk.map((m) => m.id)).toEqual(['b'])
    expect([p.newOnDisk, p.newInMedia]).toEqual([[], []])
    // Kept by the user: still known next time.
    expect(p.seen.sort()).toEqual([syncKey('a.jpg', 1), syncKey('b.jpg', 2)])
  })

  it('without an earlier sync, the infos kept tell what was erased', () => {
    const p = plan(
      [file(['Paris', 'x'], 'a.jpg', 1), file(['Paris'], 'big.jpg', 9), file(['Rome'], 'a.jpg', 4)],
      [media('b', 'b.jpg', 2, { importedPath: from })],
      [],
      [{ name: 'a.jpg', importedPath: from }, { name: 'big.jpg', importedPath: from, originalSize: 8 }],
    )
    expect(p.erasedInMedia.map((f) => f.dirs[0])).toEqual(['Paris'])
    expect(p.newOnDisk.map((f) => f.name)).toEqual(['big.jpg', 'a.jpg'])
    expect(p.erasedOnDisk.map((m) => m.id)).toEqual(['b'])
  })

  it('a photo turned in MyMedia is not copied again, nor said erased', () => {
    const p = plan([file(['Paris'], 'a.jpg', 100)], [media('a', 'a.jpg', 120, { importedPath: from })])
    expect([p.newOnDisk, p.newInMedia, p.erasedInMedia, p.erasedOnDisk, p.changed]).toEqual([[], [], [], [], 1])
  })

  it('copied to the disk under another name (a number, a refused character): the same file', () => {
    const p = plan([file(['Paris'], 'a (2).jpg', 5), file(['Paris'], 'what_.jpg', 6)], [media('a', 'a.jpg', 5), media('w', 'what?.jpg', 6)], [syncKey('a.jpg', 5)])
    expect([p.both, p.newInMedia, p.newOnDisk, p.erasedOnDisk, p.erasedInMedia]).toEqual([2, [], [], [], []])
  })

  it('a photo and its video (same name) are two files', () => {
    const p = plan([file(['Paris'], 'a.mov', 50, 'video')], [media('a', 'a.jpg', 120, { importedPath: from })])
    expect(p.newOnDisk).toHaveLength(1)
    expect(p.erasedOnDisk).toHaveLength(1)
  })

  it('a file the disk could not read is never said erased', () => {
    const p = plan([file(['Paris'], 'a.jpg', 0)], [media('a', 'a.jpg', 5, { importedPath: from })])
    expect([p.erasedOnDisk, p.newInMedia, p.newOnDisk, p.unreadable]).toEqual([[], [], [], 1])
  })
})

describe('places', () => {
  it('to the album folder of the disk, else category / album', () => {
    const m = [media('p', 'p.jpg', 1), media('r', 'r.jpg', 1, { folderId: 'day' }), media('u', 'u.jpg', 1, { folderId: R })]
    const at = diskPlaces(m, [file(['Old', 'x'], 'z.jpg', 1), file(['paris'], 'z.jpg', 1)], folders, R)
    expect(at.get('p')).toEqual(['paris'])
    expect(at.get('r')).toEqual(['Voyages', 'Rome', 'Jour 1'])
    expect(at.get('u')).toEqual([])
  })

  it('a disk laid out like MyMedia: the category is not taken for an album', () => {
    const disk = [file(['Voyages', 'Paris'], 'p.jpg', 1), file(['Voyages', 'Oslo'], 'o.jpg', 2), file(['Paris 2'], 'q.jpg', 3)]
    const at = diskAlbums(disk, folders, R)
    expect(at(['Voyages', 'Oslo'])).toEqual({ name: 'Oslo', dir: ['Voyages', 'Oslo'], category: 'Voyages' })
    expect(at(['Paris 2'])).toEqual({ name: 'Paris 2', dir: ['Paris 2'] })
    const p = planDiskSync({ disk, media: [media('p', 'p.jpg', 1)], folders, rootId: R, diskName: 'Photos', diskPath: '', categoryOf: () => null, yearFirst: false })
    expect(p.moves).toEqual([])
    expect(p.albums.map((a) => a.albumId)).toEqual(['par'])
  })
})

describe('diffGroups', () => {
  it('puts each folder of the disk beside its album, only with what differs', () => {
    const disk = [file(['Paris'], 'same.jpg', 1), file(['Paris'], 'b.jpg', 2), file(['Oslo'], 'o.jpg', 3), file([], 'x.jpg', 4)]
    const m = [media('s', 'same.jpg', 1), media('d', 'd.jpg', 5), media('r', 'r.jpg', 6, { folderId: 'rom' })]
    const g = diffGroups(plan(disk, m, [syncKey('d.jpg', 5)]), disk, folders, R)
    expect(g.map((x) => [x.dir.join('/'), x.onDisk, x.folderId, x.album?.name ?? null, x.items.map((i) => `${i.side}:${i.name}${i.erased ? '!' : ''}`)])).toEqual([
      ['', true, null, null, ['disk:x.jpg']],
      ['Oslo', true, null, 'Oslo', ['disk:o.jpg']],
      ['Paris', true, 'par', 'Paris', ['disk:b.jpg', 'media:d.jpg!']],
      ['Voyages/Rome', false, 'rom', null, ['media:r.jpg']],
    ])
  })
})

describe('one album or category only', () => {
  const disk = [file(['Paris'], 'b.jpg', 2), file(['Oslo'], 'o.jpg', 3), file(['Rome', 'Jour 1'], 'j.jpg', 4), file(['Rome'], 'k.jpg', 5)]
  const m = [media('d', 'd.jpg', 5), media('r', 'r.jpg', 6, { folderId: 'rom' })]
  const names = (scope: string, category: string | null = null) =>
    scopedGroups(diffGroups(plan(disk, m), disk, folders, R), scope, folders, R, () => category).flatMap((g) => g.items.map((i) => i.name)).sort()

  it('its own folder of the disk', () => {
    expect(names('par')).toEqual(['b.jpg', 'd.jpg'])
    expect(names('rom')).toEqual(['j.jpg', 'k.jpg', 'r.jpg'])
    expect(names('day')).toEqual(['j.jpg'])
  })

  it('a category: its albums, and the new ones it would get', () => {
    expect(names('voy')).toEqual(['b.jpg', 'd.jpg', 'j.jpg', 'k.jpg', 'r.jpg'])
    expect(names('voy', 'Voyages')).toContain('o.jpg')
  })

  it('the folder of the album chosen itself on the disk', () => {
    const whole = wholeFolder('par', 'paris', folders, R)
    expect(whole).toEqual({ album: { name: 'Paris', dir: [], category: 'Voyages', folderId: 'par' } })
    const own = [file([], 'b.jpg', 2), file(['x'], 'y.jpg', 3)]
    const g = scopedGroups(diffGroups(plan(own, m), own, folders, R, whole), 'par', folders, R, () => null)
    expect(g.map((x) => [x.dir.join('/'), x.folderId, x.items.map((i) => i.name)])).toEqual([['', 'par', ['b.jpg', 'd.jpg']], ['x', 'par', ['y.jpg']]])
  })
})

it('a media renamed in MyMedia is still the same file of the disk', () => {
  const p = plan([file(['Paris'], 'DSC_1.jpg', 9)], [media('a', 'Huppe.jpg', 4, { originalName: 'DSC_1.jpg', originalSize: 9 })])
  expect([p.both, p.newOnDisk, p.newInMedia, p.erasedInMedia, p.erasedOnDisk]).toEqual([1, [], [], [], []])
})

describe('where the album or category shown is on the disk', () => {
  const at = (scope: string, dirs: string[][], name = 'Photos') => equivalentDir(scope, dirs, folders, R, wholeFolder(scope, name, folders, R))

  it('found, or nowhere', () => {
    expect(at('par', [['Oslo'], ['Old', 'x'], ['paris']])).toEqual(['paris'])
    expect(at('par', [['Voyages'], ['Voyages', 'Paris']])).toEqual(['Voyages', 'Paris'])
    expect(at('day', [['Rome'], ['Rome', 'Jour 1']])).toEqual(['Rome', 'Jour 1'])
    expect(at('voy', [['Voyages'], ['Voyages', 'Oslo']])).toEqual(['Voyages'])
    expect(at('voy', [['Oslo'], ['Rome']])).toEqual([])
    expect(at('par', [['Oslo'], ['Rome']])).toBeNull()
    expect(at('voy', [['PSA docs']], 'PSA')).toBeNull()
    expect(at('par', [], 'Paris')).toEqual([])
  })

  it("the category's own folder chosen: its name is not repeated", () => {
    const whole = wholeFolder('voy', 'Voyages', folders, R)
    const own = [file([], 'z.jpg', 1), file(['Paris'], 'b.jpg', 2), file(['Oslo'], 'o.jpg', 3)]
    const g = scopedGroups(diffGroups(plan(own, [media('r', 'r.jpg', 6, { folderId: 'rom' }), media('v', 'v.jpg', 7, { folderId: 'voy' })]), own, folders, R, whole), 'voy', folders, R, (a) => a.category ?? null)
    expect(g.map((x) => [x.dir.join('/'), x.folderId, x.items.map((i) => i.name)])).toEqual([
      ['', 'voy', ['v.jpg', 'z.jpg']],
      ['Oslo', null, ['o.jpg']],
      ['Paris', 'par', ['b.jpg']],
      ['Rome', 'rom', ['r.jpg']],
    ])
  })
})
