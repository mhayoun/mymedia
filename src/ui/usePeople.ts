// People (face groups) for the screens.

import { useMemo } from 'react'
import { personKey } from '../lib/byHand'
import type { LibraryItem } from './useLibrary'
import { useThrottledQuery } from './useThrottledQuery'
import { db, hasDb, type FaceRecord, type PersonRecord } from '../db/db'
import { useApp } from '../store'

export interface PersonInfo {
  id: string
  name?: string
  faces: FaceRecord[]
  mediaIds: Set<string>
  /** Best face, for the avatar; none for a person only named by hand. */
  cover?: FaceRecord
}

export interface People {
  ready: boolean
  /** Named people, by name. */
  named: PersonInfo[]
  /** Unnamed groups with at least 2 faces, biggest first. */
  unnamed: PersonInfo[]
  /** Unnamed groups with a single face. */
  single: PersonInfo[]
  byId: Map<string, PersonInfo>
  /** Faces that are probably a named person (to confirm). */
  toConfirm: FaceRecord[]
  /** Faces of each media. */
  facesOfMedia: Map<string, FaceRecord[]>
}

const EMPTY: People = { ready: false, named: [], unnamed: [], single: [], byId: new Map(), toConfirm: [], facesOfMedia: new Map() }

/** `items`: the library, whose names given by hand put photos and videos in their person too. */
export function usePeople(items: LibraryItem[]): People {
  const user = useApp((s) => s.user)
  const enabled = useApp((s) => s.settings.facesEnabled)
  const data = useThrottledQuery(
    async () => {
      if (!hasDb()) return null
      const [faces, persons] = await Promise.all([db().faces.toArray(), db().persons.toArray()])
      return { faces, persons }
    },
    ['faces', 'persons'],
    [user?.email],
  )
  // As text: the people are made again only when one of these names changes, not at each change of the library.
  const byHand = useMemo(() => JSON.stringify(items.filter((i) => i.meta?.peopleManual?.length).map((i) => [i.rec.id, i.meta!.peopleManual])), [items])
  return useMemo(() => {
    if (!data || !enabled) return EMPTY
    const persons = new Map<string, PersonRecord>(data.persons.map((p) => [p.id, p]))
    const resolve = (id: string | null) => {
      let p = id ? persons.get(id) : undefined
      for (let guard = 0; p?.mergedInto && guard < 20; guard++) p = persons.get(p.mergedInto)
      return p
    }
    const byId = new Map<string, PersonInfo>()
    const facesOfMedia = new Map<string, FaceRecord[]>()
    for (const f of data.faces) {
      const list = facesOfMedia.get(f.mediaId)
      if (list) list.push(f)
      else facesOfMedia.set(f.mediaId, [f])
      const p = resolve(f.personId)
      if (!p) continue
      let info = byId.get(p.id)
      if (!info) {
        info = { id: p.id, name: p.name, faces: [], mediaIds: new Set(), cover: f }
        byId.set(p.id, info)
      }
      info.faces.push(f)
      info.mediaIds.add(f.mediaId)
      if (!info.cover || f.score * f.box[2] > info.cover.score * info.cover.box[2]) info.cover = f
    }
    // Named by hand: found by the name (of two persons of one name, the one with faces).
    const byName = new Map<string, PersonRecord>()
    for (const p of data.persons) {
      if (!p.name || p.mergedInto) continue
      const key = personKey(p.name)
      if (!byName.has(key) || byId.has(p.id)) byName.set(key, p)
    }
    for (const [mediaId, names] of JSON.parse(byHand) as [string, string[]][]) {
      for (const name of names) {
        const p = byName.get(personKey(name))
        if (!p) continue
        let info = byId.get(p.id)
        if (!info) byId.set(p.id, (info = { id: p.id, name: p.name, faces: [], mediaIds: new Set() }))
        info.mediaIds.add(mediaId)
      }
    }
    // The face the user chose, while it is still that person's.
    for (const info of byId.values()) {
      const chosen = persons.get(info.id)?.cover
      const face = chosen ? info.faces.find((f) => f.id === chosen) : undefined
      if (face) info.cover = face
    }
    const all = [...byId.values()]
    const collator = new Intl.Collator(undefined, { sensitivity: 'base' })
    const toConfirm = data.faces.filter((f) => f.suggested && resolve(f.suggested)?.name && resolve(f.personId)?.id !== resolve(f.suggested)?.id && !resolve(f.personId)?.name)
    return {
      ready: true,
      named: all.filter((p) => p.name).sort((a, b) => collator.compare(a.name!, b.name!)),
      unnamed: all.filter((p) => !p.name && p.faces.length > 1).sort((a, b) => b.faces.length - a.faces.length),
      single: all.filter((p) => !p.name && p.faces.length === 1),
      byId,
      toConfirm,
      facesOfMedia,
    }
  }, [data, enabled, byHand])
}
