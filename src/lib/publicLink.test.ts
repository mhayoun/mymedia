import { describe, expect, it } from 'vitest'
import { mediaShareLink, ownPersonId, ownPersonLink, personShareLink, publicLibraryIds, publicMediaId, publicPersonId, selectionShareLink } from './publicLink'

describe('person link', () => {
  it('round-trips the list file id', () => {
    const link = personShareLink('1AbCdEfGhIjKlMnOp_q-r', 'https://www.media-keep.com')
    expect(link).toBe('https://www.media-keep.com/?person=1AbCdEfGhIjKlMnOp_q-r')
    expect(publicPersonId(new URL(link).search)).toBe('1AbCdEfGhIjKlMnOp_q-r')
  })
  it('refuses a bad id, and is not a library link', () => {
    expect(publicPersonId('?person=../x')).toBeNull()
    expect(publicPersonId('')).toBeNull()
    expect(publicLibraryIds('?person=1AbCdEfGhIjKlMnOp')).toBeNull()
  })
})

describe('selection link', () => {
  it('opens its list as a person link does', () => {
    const link = selectionShareLink('1AbCdEfGhIjKlMnOp_q-r', 'https://www.media-keep.com')
    expect(link).toBe('https://www.media-keep.com/?photos=1AbCdEfGhIjKlMnOp_q-r')
    expect(publicPersonId(new URL(link).search)).toBe('1AbCdEfGhIjKlMnOp_q-r')
    expect(publicPersonId('?photos=../x')).toBeNull()
  })
})

describe('own person link', () => {
  it('opens the person, and is not a share', () => {
    const { search } = new URL(ownPersonLink('pm1abc2xyz', 'https://www.media-keep.com'))
    expect(ownPersonId(search)).toBe('pm1abc2xyz')
    expect(publicPersonId(search)).toBeNull()
    expect(publicLibraryIds(search)).toBeNull()
  })
  it('refuses a bad id, and a shared person', () => {
    expect(ownPersonId('?who=../x')).toBeNull()
    expect(ownPersonId('?person=1AbCdEfGhIjKlMnOp')).toBeNull()
    expect(ownPersonId('')).toBeNull()
  })
})

describe('link to one file', () => {
  it('names the file only: nothing of the album it comes from', () => {
    const link = mediaShareLink('1AbCdEfGhIjKlMnOp_q-r', 'https://www.media-keep.com')
    expect(link).toBe('https://www.media-keep.com/?media=1AbCdEfGhIjKlMnOp_q-r')
    const { search } = new URL(link)
    expect(publicMediaId(search)).toBe('1AbCdEfGhIjKlMnOp_q-r')
    expect(publicLibraryIds(search)).toBeNull()
    expect(publicPersonId(search)).toBeNull()
  })
  it('refuses a bad id, and leaves the links sent before as they were', () => {
    expect(publicMediaId('?media=../x')).toBeNull()
    const before = '?view=1AbCdEfGhIjKlMnOp&photo=1BbCdEfGhIjKlMnOp&in=1CbCdEfGhIjKlMnOp'
    expect(publicMediaId(before)).toBeNull()
    expect(publicLibraryIds(before)).toEqual(['1AbCdEfGhIjKlMnOp'])
  })
})
