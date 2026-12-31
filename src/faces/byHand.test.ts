import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, openDb } from '../db/db'
import { renamed } from '../lib/byHand'

vi.mock('../store', () => ({ app: () => ({ rootId: null, set() {} }) }))
vi.mock('../sync/metaStore', () => ({ markMetaDirty: vi.fn() }))
vi.mock('./store', () => ({ markFacesDirty: vi.fn() }))
vi.mock('../drive/api', () => ({}))
const { addPersonByHand, forgetPerson, mergePersons, namePerson, personNamed, removePersonByHand } = await import('./engine')
const { confirmedMedia } = await import('../share/personLink')

let n = 0
const meta = async (id: string) => (await db().meta.get(id))!
const linkOf = async (personId: string) => (await confirmedMedia(personId)).items.map((i) => i.id).sort()
const face = (id: string, mediaId: string, personId: string, by: 'auto' | 'manual') => db().faces.put({ id, mediaId, personId, by, box: [0, 0, 1, 1], score: 1, emb: new Int8Array(128), version: 'v', updatedAt: 1 } as never)

beforeEach(async () => {
  openDb(`byhand${n++}@x`)
  for (const [id, type] of [['photo', 'photo'], ['video', 'video'], ['other', 'video'], ['voice', 'audio']]) {
    await db().media.put({ id, name: id, type, mimeType: 'x/y', folderId: 'root', takenAt: '2020', modifiedTime: 'v' } as never)
    await db().meta.put({ id, updatedAt: 1 } as never)
  }
  await db().persons.put({ id: 'noa', name: 'Noa', updatedAt: 1 })
  await face('f1', 'photo', 'noa', 'manual')
})

describe('people named by hand', () => {
  it('puts a video without a face in the person, and in their link', async () => {
    await addPersonByHand(['video'], '  noa ')
    expect(await meta('video')).toMatchObject({ people: ['Noa'], peopleManual: ['Noa'] })
    expect(await db().persons.count()).toBe(1)
    expect(await linkOf('noa')).toEqual(['photo', 'video'])
    // Twice: once only.
    await addPersonByHand(['video'], 'Noa')
    expect((await meta('video')).peopleManual).toEqual(['Noa'])
    // A photo with the face and the name: one name.
    await addPersonByHand(['photo'], 'Noa')
    expect((await meta('photo')).people).toEqual(['Noa'])
  })

  it('makes a person for a new name, without a face; a recording is not in the link', async () => {
    await addPersonByHand(['video', 'voice'], 'Grand-père')
    const p = await personNamed('grand père')
    expect(p.name).toBe('Grand-père')
    expect(await linkOf(p.id)).toEqual(['video'])
  })

  it('takes a name off, told to the other devices by an empty list', async () => {
    await addPersonByHand(['video', 'other'], 'Noa')
    await removePersonByHand(['video'], 'Noa')
    expect(await meta('video')).toMatchObject({ people: null, peopleManual: [] })
    expect(await linkOf('noa')).toEqual(['other', 'photo'])
  })

  it('follows a person renamed, then merged', async () => {
    await addPersonByHand(['video'], 'Noa')
    await namePerson('noa', 'Noa Levi')
    expect(await meta('video')).toMatchObject({ people: ['Noa Levi'], peopleManual: ['Noa Levi'] })
    await db().persons.put({ id: 'nono', name: 'Nono', updatedAt: 1 })
    await mergePersons('nono', ['noa'])
    expect((await meta('video')).peopleManual).toEqual(['Nono'])
    expect(await linkOf('nono')).toEqual(['photo', 'video'])
  })

  it('forgets a person everywhere', async () => {
    await addPersonByHand(['video'], 'Noa')
    await forgetPerson(['f1'], 'Noa')
    expect((await meta('video')).people).toBeNull()
    expect(await linkOf('noa')).toEqual([])
  })

  it('leaves the other names as they are', () => {
    expect(renamed(['Tom', 'noa', 'Lea'], ['Noa'], 'Lea')).toEqual(['Tom', 'Lea'])
  })
})
