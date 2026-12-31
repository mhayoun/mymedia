// Grouping faces into people, naming, merging, splitting, and keeping the
// "people" of each media in mymedia.json up to date.

import { db, type FaceRecord, type MediaRecord, type PersonRecord } from '../db/db'
import { doubtfulFaces, faceSimilarity, facesToFollow, NAME_SURE, personScores, placeFace, refusedFor, SAME_PERSON, suggestFor, type KnownFace, type RefusedFace } from '../lib/faces'
import type { FoundFace } from '../ml/faceModel'
import { cleanName, hasName, personKey, renamed, withoutName } from '../lib/byHand'
import { markMetaDirty } from '../sync/metaStore'
import { app } from '../store'
import { learnFromAnswers, learntAllows, type Discriminant } from '../lib/faceLearn'
import { markFacesDirty } from './store'

/** Two faces found in different frames of one video are the same person above this. */
const SAME_IN_VIDEO = 0.55

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

async function knownFaces(): Promise<KnownFace[]> {
  const persons = new Map((await db().persons.toArray()).map((p) => [p.id, p]))
  return (await db().faces.toArray())
    .filter((f) => f.personId && !persons.get(f.personId)?.mergedInto)
    .map((f) => ({ id: f.id, personId: f.personId!, emb: f.emb, rejected: f.rejected, manual: f.by === 'manual' }))
}

/** The person a merged one went into. */
function resolver(persons: Map<string, PersonRecord>): (id: string) => string {
  return (id) => {
    let p = persons.get(id)
    for (let guard = 0; p?.mergedInto && guard < 20; guard++) p = persons.get(p.mergedInto)
    return p?.id ?? id
  }
}

/** The faces the user took out of people or said "No" about, with those people (merged ones followed). */
function refusedFaces(faces: FaceRecord[], persons: Map<string, PersonRecord>): RefusedFace[] {
  const to = resolver(persons)
  return faces.filter((f) => f.rejected?.length).map((f) => ({ emb: f.emb, rejected: [...new Set(f.rejected!.map(to))] }))
}

let learnt: { key: string; tests: Map<string, Discriminant> } | null = null

/**
 * What MyMedia learnt from the user's answers (see faceLearn.ts), made again only when the answers
 * changed. `key` changes with them.
 */
function learntTests(faces: FaceRecord[], persons: Map<string, PersonRecord>): { key: string; tests: Map<string, Discriminant> } {
  const to = resolver(persons)
  const isNamed = (id: string) => !!persons.get(id)?.name && !persons.get(id)?.mergedInto
  const answers = faces.filter((f) => f.by === 'manual' || f.rejected?.length)
  let latest = 0
  for (const f of answers) latest = Math.max(latest, f.updatedAt ?? 0)
  const key = `${answers.length}:${latest}:${[...persons.values()].filter((p) => isNamed(p.id)).length}`
  if (learnt?.key === key) return learnt
  const tests = learnFromAnswers(
    answers.map((f) => ({ emb: f.emb, personId: f.personId ? to(f.personId) : null, manual: f.by === 'manual', rejected: (f.rejected ?? []).map(to) })),
    isNamed,
  )
  learnt = { key, tests }
  return learnt
}

/** Video frames often show the same face several times: keep the best one per person. */
function dedupe(frames: FoundFace[][]): FoundFace[] {
  const kept: FoundFace[] = []
  for (const f of frames.flat().sort((a, b) => b.score - a.score)) {
    if (!kept.some((k) => faceSimilarity(k.emb, f.emb) >= SAME_IN_VIDEO)) kept.push(f)
  }
  return kept
}

/** Stores the faces found in a media and puts each one in a group. */
export async function addFaces(rec: MediaRecord, version: string, frames: FoundFace[][]): Promise<void> {
  const d = db()
  const found = dedupe(frames)
  const known = await knownFaces()
  const persons = new Map((await d.persons.toArray()).map((p) => [p.id, p]))
  const allFaces = await d.faces.toArray()
  const refused = refusedFaces(allFaces, persons)
  const { tests } = learntTests(allFaces, persons)
  const now = Date.now()
  const old = await d.faces.where('mediaId').equals(rec.id).primaryKeys()
  const faces: FaceRecord[] = []
  const crops: { id: string; blob: Blob }[] = []
  const newPersons: PersonRecord[] = []
  for (const [n, f] of found.entries()) {
    const id = `${rec.id}#${n}`
    const place = placeFace(f.emb, f.box[2], known, (p) => !!persons.get(p)?.name, refused, (p) => learntAllows(tests, p, f.emb))
    const suggested = place.suggested
    let personId = place.personId
    if (!personId) {
      personId = newId()
      newPersons.push({ id: personId, updatedAt: now })
    }
    const face: FaceRecord = { id, mediaId: rec.id, version, box: f.box, score: f.score, emb: f.emb, personId, by: 'auto', suggested, updatedAt: now }
    faces.push(face)
    crops.push({ id, blob: f.crop })
    known.push({ id, personId, emb: f.emb })
  }
  await d.transaction('rw', [d.faces, d.faceCrops, d.faceScans, d.persons], async () => {
    await d.faces.bulkDelete(old)
    await d.faceCrops.bulkDelete(old)
    await d.persons.bulkPut(newPersons)
    await d.faces.bulkPut(faces)
    await d.faceCrops.bulkPut(crops)
    await d.faceScans.put({ id: rec.id, version })
  })
  await updatePeople([rec.id])
  await markFacesDirty()
}

/** Recomputes the "people" (names) of these media in mymedia.json. */
export async function updatePeople(mediaIds: string[]): Promise<void> {
  const d = db()
  const persons = new Map((await d.persons.toArray()).map((p) => [p.id, p]))
  const resolve = (id: string | null): PersonRecord | undefined => {
    let p = id ? persons.get(id) : undefined
    for (let guard = 0; p?.mergedInto && guard < 20; guard++) p = persons.get(p.mergedInto)
    return p
  }
  let changed = false
  for (const mediaId of new Set(mediaIds)) {
    const names = [
      ...new Set(
        (await d.faces.where('mediaId').equals(mediaId).toArray())
          .map((f) => resolve(f.personId)?.name)
          .filter((n): n is string => !!n),
      ),
    ].sort()
    const meta = await d.meta.get(mediaId)
    if (meta?.peopleManual) names.push(...meta.peopleManual.filter((n) => !hasName(names, n)))
    names.sort()
    if (meta && JSON.stringify(meta.people ?? []) !== JSON.stringify(names)) {
      await d.meta.put({ ...meta, people: names.length ? names : null, updatedAt: Date.now() })
      changed = true
    }
  }
  if (changed) await markMetaDirty()
}

/** The person of this name; made when there is none yet (a person can have no face at all). */
export async function personNamed(name: string): Promise<PersonRecord> {
  const d = db()
  const clean = cleanName(name)
  const same = (await d.persons.toArray()).filter((p) => !p.mergedInto && p.name && personKey(p.name) === personKey(clean))
  if (same.length < 2 && same[0]) return same[0]
  // Two of the same name (made on two devices): the one that has faces.
  for (const p of same) if (await d.faces.where('personId').equals(p.id).count()) return p
  if (same[0]) return same[0]
  const made: PersonRecord = { id: newId(), name: clean, updatedAt: Date.now() }
  await d.persons.put(made)
  await markFacesDirty()
  return made
}

/** Changes the names given by hand (`change` returns the same list when there is nothing to do). Returns the media changed. */
async function editByHand(ids: string[] | null, change: (names: string[]) => string[]): Promise<string[]> {
  const d = db()
  const changed: string[] = []
  await d.transaction('rw', d.meta, async () => {
    const metas = ids ? await d.meta.bulkGet(ids) : await d.meta.filter((m) => !!m.peopleManual?.length).toArray()
    for (const m of metas) {
      if (!m || m.deleted) continue
      const before = m.peopleManual ?? []
      const after = change(before)
      if (JSON.stringify(after) === JSON.stringify(before)) continue
      // An empty list, not a missing one: another device then knows that the name was removed.
      await d.meta.put({ ...m, peopleManual: after, updatedAt: Date.now() })
      changed.push(m.id)
    }
  })
  if (changed.length) await markMetaDirty()
  return changed
}

/** Adds a person by hand to media (their face is not visible, or was not found). */
export async function addPersonByHand(ids: string[], name: string): Promise<void> {
  if (!cleanName(name)) return
  const person = await personNamed(name)
  const changed = await editByHand(ids, (names) => (hasName(names, person.name!) ? names : [...names, person.name!]))
  await updatePeople(changed)
  // The person's link follows (after the faces are saved).
  await markFacesDirty()
}

/** Takes back a name added by hand. */
export async function removePersonByHand(ids: string[], name: string): Promise<void> {
  await updatePeople(await editByHand(ids, (names) => withoutName(names, name)))
  await markFacesDirty()
}

/** "Unknown, no name": the person leaves all their photos, those named by hand too. */
export async function forgetPerson(faceIds: string[], name?: string): Promise<void> {
  if (name) await updatePeople(await editByHand(null, (names) => withoutName(names, name)))
  await removeFaces(faceIds)
}

async function mediaOfPersons(personIds: string[]): Promise<string[]> {
  return (await db().faces.where('personId').anyOf(personIds).toArray()).map((f) => f.mediaId)
}

/**
 * Names a group. If another group already has this name, both are merged:
 * they are the same person.
 */
export async function namePerson(personId: string, name: string): Promise<void> {
  const d = db()
  const clean = name.trim().replace(/\s+/g, ' ')
  const same = (await d.persons.toArray()).find(
    (p) => p.id !== personId && !p.mergedInto && p.name?.localeCompare(clean, undefined, { sensitivity: 'base' }) === 0,
  )
  if (same) return mergePersons(same.id, [personId])
  const old = (await d.persons.get(personId))?.name
  await d.persons.update(personId, { name: clean, updatedAt: Date.now() })
  // The photos named by hand keep their person.
  const byHand = old && old !== clean ? await editByHand(null, (names) => renamed(names, [old], clean)) : []
  // Faces that were "maybe this person" are now asked about by name.
  await updatePeople([...(await mediaOfPersons([personId])), ...byHand])
  await markFacesDirty()
  refreshSoon()
}

/** The face that shows this person. */
export async function setCover(personId: string, faceId: string): Promise<void> {
  await db().persons.update(personId, { cover: faceId, updatedAt: Date.now() })
  await markFacesDirty()
}

/** Moves every face of `sources` into `target`. */
export async function mergePersons(targetId: string, sourceIds: string[]): Promise<void> {
  const d = db()
  const now = Date.now()
  const sources = sourceIds.filter((s) => s !== targetId)
  const target = await d.persons.get(targetId)
  const sourceNames = (await d.persons.bulkGet(sources)).map((p) => p?.name).filter((n): n is string => !!n)
  const firstName = target?.name ?? sourceNames[0]
  const media = await mediaOfPersons(sources)
  await d.transaction('rw', [d.faces, d.persons], async () => {
    await d.faces.where('personId').anyOf(sources).modify({ personId: targetId, by: 'manual', updatedAt: now })
    for (const s of sources) await d.persons.update(s, { mergedInto: targetId, updatedAt: now })
    await d.persons.update(targetId, { name: firstName, updatedAt: now })
  })
  const byHand = firstName && sourceNames.length ? await editByHand(null, (names) => renamed(names, sourceNames, firstName)) : []
  await updatePeople([...media, ...byHand])
  await markFacesDirty()
  refreshSoon()
}

/**
 * The user put faces into `targetId`: the other photos of that person that do
 * not have a name yet are named too (named photos are left as they are).
 */
async function fixOthers(targetId: string): Promise<number> {
  const d = db()
  const persons = await d.persons.toArray()
  const unnamed = new Set(persons.filter((p) => !p.name && !p.mergedInto && p.id !== targetId).map((p) => p.id))
  if (!unnamed.size) return 0
  const merged = new Set(persons.filter((p) => p.mergedInto).map((p) => p.id))
  const all = (await d.faces.toArray()).filter((f) => !f.personId || !merged.has(f.personId))
  const named = !!persons.find((p) => p.id === targetId)?.name
  const moved = facesToFollow(
    all.map((f) => ({ ...f, width: f.box[2] })),
    targetId,
    unnamed,
    named ? NAME_SURE : SAME_PERSON,
  )
  if (!moved.size) return 0
  const now = Date.now()
  const changed = all.filter((f) => moved.has(f.id)).map((f) => ({ ...f, personId: targetId, by: 'auto' as const, suggested: undefined, updatedAt: now }))
  await d.faces.bulkPut(changed)
  await updatePeople(changed.map((f) => f.mediaId))
  app().set({ toast: { key: 'faces.fixedOthers', count: changed.length } })
  return changed.length
}

/**
 * "Check the names again": the faces named automatically that do not look
 * like their person enough lose the name and are asked about ("Is this X?").
 * `apply` false: only counts them.
 */
export async function recheckNames(apply: boolean): Promise<number> {
  const d = db()
  const persons = await d.persons.toArray()
  const named = new Set(persons.filter((p) => p.name && !p.mergedInto).map((p) => p.id))
  const faces = (await d.faces.toArray()).filter((f) => f.personId && named.has(f.personId))
  const ids = new Set(doubtfulFaces(faces.map((f) => ({ ...f, width: f.box[2] }))))
  if (!apply || !ids.size) return ids.size
  const now = Date.now()
  const changed = faces
    .filter((f) => ids.has(f.id))
    .map((f) => ({ ...f, personId: null, suggested: f.personId!, by: 'auto' as const, updatedAt: now }))
  await d.faces.bulkPut(changed)
  await updatePeople(changed.map((f) => f.mediaId))
  await markFacesDirty()
  return changed.length
}

/** These faces are another person: they form a new group. */
export async function splitFaces(faceIds: string[]): Promise<string> {
  const d = db()
  const now = Date.now()
  const id = newId()
  const faces = (await d.faces.bulkGet(faceIds)).filter((f): f is FaceRecord => !!f)
  await d.transaction('rw', [d.faces, d.persons], async () => {
    await d.persons.put({ id, updatedAt: now })
    for (const f of faces) {
      const rejected = f.personId ? [...new Set([...(f.rejected ?? []), f.personId])] : f.rejected
      await d.faces.put({ ...f, personId: id, by: 'manual', rejected, suggested: undefined, updatedAt: now })
    }
  })
  await updatePeople(faces.map((f) => f.mediaId))
  await fixOthers(id)
  await markFacesDirty()
  refreshSoon()
  return id
}

/** "Not this person": the faces leave their group (and won't be put back in it). */
export async function removeFaces(faceIds: string[]): Promise<void> {
  const d = db()
  const now = Date.now()
  const faces = (await d.faces.bulkGet(faceIds)).filter((f): f is FaceRecord => !!f)
  for (const f of faces) {
    const rejected = f.personId ? [...new Set([...(f.rejected ?? []), f.personId])] : f.rejected
    await d.faces.put({ ...f, personId: null, by: 'manual', rejected, suggested: undefined, updatedAt: now })
  }
  await updatePeople(faces.map((f) => f.mediaId))
  await markFacesDirty()
  refreshSoon()
}

/** Puts faces into a person's group (confirmation of "Is this X?" or a manual choice). */
export async function assignFaces(faceIds: string[], personId: string): Promise<void> {
  const d = db()
  const now = Date.now()
  const faces = (await d.faces.bulkGet(faceIds)).filter((f): f is FaceRecord => !!f)
  for (const f of faces) {
    await d.faces.put({ ...f, personId, by: 'manual', suggested: undefined, rejected: f.rejected?.filter((r) => r !== personId), updatedAt: now })
  }
  await updatePeople(faces.map((f) => f.mediaId))
  await fixOthers(personId)
  await markFacesDirty()
  refreshSoon()
}

/** "No, it's not X": the suggestion is dropped. */
/** "No" for several faces at once. */
export async function rejectSuggestions(faceIds: string[]): Promise<void> {
  const d = db()
  const now = Date.now()
  const faces = (await d.faces.bulkGet(faceIds)).filter((f): f is FaceRecord => !!f?.suggested)
  await d.faces.bulkPut(faces.map((f) => ({ ...f, rejected: [...new Set([...(f.rejected ?? []), f.suggested!])], suggested: undefined, updatedAt: now })))
  await markFacesDirty()
  refreshSoon()
}

export async function rejectSuggestion(faceId: string): Promise<void> {
  const d = db()
  const f = await d.faces.get(faceId)
  if (!f?.suggested) return
  await d.faces.put({ ...f, rejected: [...new Set([...(f.rejected ?? []), f.suggested])], suggested: undefined, updatedAt: Date.now() })
  await markFacesDirty()
  refreshSoon()
}

const SUGGESTIONS_KEY = 'faces.suggestRules'
/** Goes up when the rules of "Is this X?" change: the questions already asked are made again once. */
const SUGGESTIONS_RULES = 4

/**
 * The "Is this X?" questions waiting, made again with today's rules (0.55, ahead of the next person, the
 * "No" answers, what was learnt from the answers): when the rules or the answers changed since the last
 * time. Returns how many questions were dropped.
 */
export async function refreshSuggestions(): Promise<number> {
  const d = db()
  const persons = new Map((await d.persons.toArray()).map((p) => [p.id, p]))
  const all = await d.faces.toArray()
  const { key, tests } = learntTests(all, persons)
  const done = `${SUGGESTIONS_RULES}|${key}`
  if ((await d.getKv<string | number>(SUGGESTIONS_KEY)) === done) return 0
  const known = await knownFaces()
  const refused = refusedFaces(all, persons)
  const to = resolver(persons)
  const isNamed = (id: string) => !!persons.get(id)?.name && !persons.get(id)?.mergedInto
  const now = Date.now()
  const changed: FaceRecord[] = []
  let dropped = 0
  for (const [i, f] of all.entries()) {
    if (!f.suggested) continue
    const others = known.filter((k) => k.id !== f.id)
    const no = refusedFor(f.emb, refused)
    for (const r of f.rejected ?? []) no.add(to(r))
    const next = suggestFor(personScores(f.emb, others), isNamed, no, (p) => learntAllows(tests, p, f.emb))
    if (next !== to(f.suggested)) {
      changed.push({ ...f, suggested: next, updatedAt: now })
      if (!next) dropped++
    }
    // The page stays responsive with many faces.
    if (i % 200 === 199) await new Promise((go) => setTimeout(go, 0))
  }
  if (changed.length) {
    await d.faces.bulkPut(changed)
    await markFacesDirty()
  }
  await d.setKv(SUGGESTIONS_KEY, done)
  if (changed.length) console.info(`[MyMedia] "Is this X?" made again: ${dropped} dropped, ${changed.length - dropped} changed`)
  return dropped
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null
/** After the user's answers: the questions waiting are made again with what was just learnt (a few seconds later). */
function refreshSoon() {
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    refreshTimer = null
    refreshSuggestions().catch((e) => console.warn('[MyMedia] face questions not made again', e))
  }, 3000)
}

/** The picture of a face; made again from Drive's thumbnail if this device has none. */
export async function faceCrop(face: FaceRecord): Promise<Blob | null> {
  const d = db()
  const hit = await d.faceCrops.get(face.id)
  if (hit) return hit.blob
  const rec = await d.media.get(face.mediaId)
  // Video faces come from frames this device does not have: no picture.
  if (!rec || rec.type !== 'photo') return null
  const { driveThumbnail, isPhone, localPhotoPreview } = await import('../sync/thumbs')
  // Google's previews cannot be read any more: on a computer, made from the original (kept once made).
  const image = (await driveThumbnail(rec, 1024)) ?? (isPhone() ? null : await localPhotoPreview(rec, 1024))
  if (!image) return null
  const bitmap = await createImageBitmap(image)
  const [x, y, w, h] = face.box
  const side = Math.max(w * bitmap.width, h * bitmap.height) * 1.5
  const cx = (x + w / 2) * bitmap.width
  const cy = (y + h / 2) * bitmap.height
  const canvas = new OffscreenCanvas(128, 128)
  canvas.getContext('2d')!.drawImage(bitmap, cx - side / 2, cy - side / 2, side, side, 0, 0, 128, 128)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  await d.faceCrops.put({ id: face.id, blob })
  return blob
}

export { SAME_PERSON }
