import { describe, expect, it } from 'vitest'
import { planChanges } from './changes'
import { audioMime, canPlayVideo, dateFromFileName, detectOrigin, mediaTypeOf, parseExifDate, sizedThumbnailLink } from './media'
import { emptyMetaFile, isMassRemoval, mergeMetaFiles, parseMetaFile, type MediaMeta } from './metadata'
import { placementOf, subtreeIds, type FolderNode } from './tree'
import { speedLevel, toMbps } from './speed'

const FOLDER = 'application/vnd.google-apps.folder'

describe('media', () => {
  it('detects supported types', () => {
    expect(mediaTypeOf('image/jpeg', 'a.jpg')).toBe('photo')
    expect(mediaTypeOf('application/octet-stream', 'a.HEIC')).toBe('photo')
    expect(mediaTypeOf('video/quicktime', 'a.mov')).toBe('video')
    expect(mediaTypeOf('application/pdf', 'a.pdf')).toBe('document')
    expect(mediaTypeOf('application/octet-stream', 'scan.DOCX')).toBe('document')
    expect(mediaTypeOf('application/json', 'mymedia.json')).toBeNull()
    expect(mediaTypeOf('text/plain', 'notes.txt')).toBeNull()
  })

  it('sounds are audio, whatever type is reported', () => {
    expect(mediaTypeOf('audio/mpeg', 'grandpa.mp3')).toBe('audio')
    expect(mediaTypeOf('application/octet-stream', 'PTT-20260105-WA0001.opus')).toBe('audio')
    expect(mediaTypeOf('video/mp4', 'Recording.m4a')).toBe('audio')
    expect(mediaTypeOf('audio/x-m4a', 'no extension')).toBe('audio')
    expect(mediaTypeOf('audio/mp4', 'film.mp4')).toBe('video')
    expect(mediaTypeOf('audio/midi', 'song.mid')).toBeNull()
    expect(audioMime('application/octet-stream', 'a.OPUS')).toBe('audio/ogg')
    expect(audioMime('audio/x-m4a', 'no extension')).toBe('audio/x-m4a')
  })

  it('AVI is a video the browser does not play', () => {
    expect(mediaTypeOf('video/x-msvideo', 'a.avi')).toBe('video')
    expect(mediaTypeOf('application/octet-stream', 'a.AVI')).toBe('video')
    expect(canPlayVideo('video/x-msvideo', 'a.avi')).toBe(false)
    expect(canPlayVideo('application/octet-stream', 'clip.AVI')).toBe(false)
    expect(canPlayVideo('video/mp4', 'a.mp4')).toBe(true)
  })

  it('3GP (old phones) is a video the browser does not play', () => {
    expect(mediaTypeOf('', 'Video0000.3gp')).toBe('video')
    expect(mediaTypeOf('video/3gpp', 'a.3GP')).toBe('video')
    expect(mediaTypeOf('application/octet-stream', 'a.3g2')).toBe('video')
    // A phone's sound alone saved as .3gp is filed as a video too (Drive reports audio/3gpp).
    expect(mediaTypeOf('audio/3gpp', 'clip.3gp')).toBe('video')
    expect(canPlayVideo('video/3gpp', 'Video0000.3gp')).toBe(false)
    expect(canPlayVideo('application/octet-stream', 'clip.3G2')).toBe(false)
  })

  it('parses EXIF and file-name dates', () => {
    expect(parseExifDate('2026:01:05 14:30:22')).toBe('2026-01-05T14:30:22')
    expect(parseExifDate('0000:00:00 00:00:00')).toBeUndefined()
    expect(dateFromFileName('IMG-20260105-WA0001.jpg')).toBe('2026-01-05T12:00:00')
    expect(dateFromFileName('20260105_143022.jpg')).toBe('2026-01-05T14:30:22')
    expect(dateFromFileName('PXL_20260105_143022123.jpg')).toBe('2026-01-05T14:30:22')
    expect(dateFromFileName('נחליאלי לבן.jpg')).toBeUndefined()
    expect(dateFromFileName('20261399_143022.jpg')).toBeUndefined()
  })

  it('detects origin', () => {
    expect(detectOrigin({ name: 'IMG-20260105-WA0001.jpg', type: 'photo', cameraMake: 'x' })).toBe('whatsapp')
    expect(detectOrigin({ name: 'x.jpg', type: 'photo', folderPath: 'WhatsApp Images' })).toBe('whatsapp')
    expect(detectOrigin({ name: 'bird.jpg', type: 'photo', cameraMake: 'Canon' })).toBe('camera')
    expect(detectOrigin({ name: 'PXL_20260105_143022123.mp4', type: 'video' })).toBe('camera')
    expect(detectOrigin({ name: 'Screenshot_20260105-143022.png', type: 'photo' })).toBe('unknown')
    expect(detectOrigin({ name: 'bird-wallpaper.webp', type: 'photo' })).toBe('web')
    expect(detectOrigin({ name: 'clip.mp4', type: 'video' })).toBe('unknown')
  })

  it('resizes thumbnail links', () => {
    expect(sizedThumbnailLink('https://lh3.x/abc=s220', 400)).toBe('https://lh3.x/abc=s400')
    expect(sizedThumbnailLink('https://lh3.x/abc', 400)).toBe('https://lh3.x/abc=s400')
  })
})

describe('metadata', () => {
  const item = (id: string, updatedAt: number, extra: Partial<MediaMeta> = {}): MediaMeta => ({
    id, name: id, type: 'photo', origin: 'camera', updatedAt, ...extra,
  })

  it('keeps the newest version of each item', () => {
    const a = { ...emptyMetaFile(), items: { x: item('x', 10, { description: 'old' }), y: item('y', 5) } }
    const b = { ...emptyMetaFile(), items: { x: item('x', 20, { description: 'new' }), z: item('z', 1) } }
    const m = mergeMetaFiles(a, b)
    expect(m.items.x.description).toBe('new')
    expect(Object.keys(m.items).sort()).toEqual(['x', 'y', 'z'])
  })

  it('a newer blank copy does not erase what was known', () => {
    const known = item('x', 10, { imported: { from: 'Birds', on: '2026-10-01' }, species: { he: 'שחף' }, group: 'צפרות', people: ['Katia'], description: 'gull' })
    const blank = item('x', 20, { album: 'שחף', suggestions: [] })
    for (const [a, b] of [[known, blank], [blank, known]]) {
      const m = mergeMetaFiles({ ...emptyMetaFile(), items: { x: a } }, { ...emptyMetaFile(), items: { x: b } })
      expect(m.items.x).toMatchObject({ updatedAt: 20, album: 'שחף', imported: { from: 'Birds' }, species: { he: 'שחף' }, group: 'צפרות', people: ['Katia'], description: 'gull' })
    }
  })

  it('a value removed on purpose (null) stays removed', () => {
    const a = { ...emptyMetaFile(), items: { x: item('x', 10, { description: 'old', people: ['Katia'] }) } }
    const b = { ...emptyMetaFile(), items: { x: item('x', 20, { description: null, people: null }) } }
    const m = mergeMetaFiles(a, b)
    expect(m.items.x.description).toBeNull()
    expect(m.items.x.people).toBeNull()
  })

  it('many media gone at once is suspicious, a few is not', () => {
    expect(isMassRemoval(5177, 5177)).toBe(true)
    expect(isMassRemoval(600, 5000)).toBe(true)
    expect(isMassRemoval(30, 5000)).toBe(false)
    expect(isMassRemoval(10, 12)).toBe(false)
  })

  it('drops old tombstones only', () => {
    const now = 200 * 24 * 3600 * 1000
    const a = { ...emptyMetaFile(), items: { old: item('old', 1, { deleted: true }), recent: item('recent', now - 1000, { deleted: true }) } }
    const m = mergeMetaFiles(a, emptyMetaFile(), now)
    expect(Object.keys(m.items)).toEqual(['recent'])
  })

  it('rejects unknown files', () => {
    expect(() => parseMetaFile('{"photos": []}')).toThrow()
    expect(parseMetaFile(JSON.stringify(emptyMetaFile())).items).toEqual({})
  })
})

describe('tree', () => {
  const folders = new Map<string, FolderNode>([
    ['birds', { id: 'birds', name: 'Birds', parentId: 'root' }],
    ['wag', { id: 'wag', name: 'נחליאלי לבן', parentId: 'birds' }],
    ['young', { id: 'young', name: 'young', parentId: 'wag' }],
  ])
  it('derives category and album', () => {
    expect(placementOf('root', folders, 'root')).toMatchObject({ category: null, album: null })
    expect(placementOf('birds', folders, 'root')).toMatchObject({ category: 'Birds', album: null })
    expect(placementOf('young', folders, 'root')).toMatchObject({ category: 'Birds', album: 'נחליאלי לבן / young', albumId: 'young' })
    expect(placementOf('elsewhere', folders, 'root').category).toBeNull()
  })
  it('lists subtrees', () => {
    expect([...subtreeIds('birds', folders.values())].sort()).toEqual(['birds', 'wag', 'young'])
  })
})

describe('changes', () => {
  const known = new Set(['root', 'birds'])
  const media = new Set(['m1', 'm2'])

  it('adds new folders even when children arrive first', () => {
    const plan = planChanges(
      [
        { fileId: 'sub', file: { id: 'sub', name: 'sub', mimeType: FOLDER, parents: ['new'] } },
        { fileId: 'new', file: { id: 'new', name: 'New', mimeType: FOLDER, parents: ['root'] } },
        { fileId: 'p', file: { id: 'p', name: 'p.jpg', mimeType: 'image/jpeg', parents: ['sub'] } },
      ],
      'root', known, media,
    )
    expect(plan.upsertFolders.map((f) => f.id)).toEqual(['new', 'sub'])
    expect(plan.scanFolders).toEqual(['new', 'sub'])
    expect(plan.upsertMedia.map((f) => f.id)).toEqual(['p'])
  })

  it('removes trashed, deleted and moved-out items', () => {
    const plan = planChanges(
      [
        { fileId: 'm1', removed: true },
        { fileId: 'm2', file: { id: 'm2', name: 'a.jpg', mimeType: 'image/jpeg', parents: ['outside'] } },
        { fileId: 'birds', file: { id: 'birds', name: 'Birds', mimeType: FOLDER, parents: ['root'], trashed: true } },
        { fileId: 'other', file: { id: 'other', name: 'a.json', mimeType: 'application/json', parents: ['root'] } },
      ],
      'root', known, media,
    )
    expect(plan.removeMedia.sort()).toEqual(['m1', 'm2'])
    expect(plan.removeFolders).toEqual(['birds'])
    expect(plan.upsertMedia).toEqual([])
  })

  it('flags a removed root', () => {
    expect(planChanges([{ fileId: 'root', removed: true }], 'root', known, media).rootRemoved).toBe(true)
  })
})

describe('search', async () => {
  const { matchesQuery, searchText, compressionState } = await import('./search')
  const meta = { id: 'x', name: 'x', type: 'photo' as const, origin: 'camera' as const, updatedAt: 1, description: 'Anniversaire de Noa', people: ['Noa', 'Eli'], species: { he: 'נחליאלי לבן', la: 'Motacilla alba' } }
  const text = searchText('IMG_1.jpg', meta, 'Birds', 'נַחְלִיאֵלִי לבן')
  it('finds by description, person, album, species in any language', () => {
    expect(matchesQuery(text, 'anniversaire')).toBe(true)
    expect(matchesQuery(text, 'noa eli')).toBe(true)
    expect(matchesQuery(text, 'נחליאלי')).toBe(true)
    expect(matchesQuery(text, 'motacilla')).toBe(true)
    expect(matchesQuery(text, 'noa dan')).toBe(false)
  })
  it('knows the compression state', () => {
    expect(compressionState({ mymedia_compressed: '1' }, undefined)).toBe('compressed')
    expect(compressionState(undefined, { ...meta, compression: { status: 'already' } })).toBe('already')
    expect(compressionState(undefined, meta)).toBe('not')
  })
})

describe('export', async () => {
  const { toCsv, EXPORT_COLUMNS } = await import('./exportList')
  const headers = Object.fromEntries(EXPORT_COLUMNS.map((c) => [c, c.toUpperCase()])) as never
  const row = { name: 'a.jpg', date: '05/10/2026', category: 'ציפורים', album: 'נחליאלי לבן', description: 'Il a dit "bonjour"; puis…', people: 'Noa, Eli', species: '', origin: 'Camera', size: '1,5 Mo', link: 'https://x' }
  it('writes UTF-8 CSV with BOM, quoting when needed', () => {
    const csv = toCsv(headers, [row], ';')
    expect(csv.startsWith('﻿NAME;DATE;')).toBe(true)
    expect(csv).toContain('ציפורים;נחליאלי לבן;"Il a dit ""bonjour""; puis…";Noa, Eli;')
    expect(toCsv(headers, [row], ',')).toContain(',"Noa, Eli",')
  })
})

describe('speed', () => {
  it('turns bytes and time into Mbit/s', () => {
    expect(toMbps(2_000_000, 1000)).toBe(16)
    expect(toMbps(1, 0)).toBe(0)
  })
  it('gives the level shown by the Wi-Fi icon', () => {
    expect(speedLevel(50, false)).toBe('offline')
    expect(speedLevel(null)).toBe('unknown')
    expect(speedLevel(1.5)).toBe('slow')
    expect(speedLevel(2)).toBe('medium')
    expect(speedLevel(10)).toBe('good')
  })
})
