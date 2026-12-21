// Classification rules, in order:
//   1. location (the folder) — media already in an album are classified;
//   2. a file name that is, or contains, the name of an album;
//   3. the learned model (nearest examples): auto-move when confident,
//      otherwise a suggestion; below the medium threshold it is "To check".
//      A media that resembles no album enough is never moved: it is marked
//      "New?" (e.g. a bird species that has no album yet).
//      Nor when only one album was possible: with nothing to compare it to, its
//      confidence is always 100 %, whatever the photo. It is proposed only.
// User decisions always win (keepHere, manual moves, corrections, albums where
// nothing is to be put automatically).

import { db, type MediaRecord } from '../db/db'
import { albumInName, meaningfulName, nameKey } from '../lib/filename'
import type { MediaMeta } from '../lib/metadata'
import { placementOf } from '../lib/tree'
import { SAME_PHOTO, type Calibration } from '../lib/classifier'
import { calibrate, predictMany } from '../ml/ml'
import type { PackedSet } from '../ml/protocol'
import { ensureAlbum, fileHashes, referenceExamples } from '../models/references'
import { app, withStep } from '../store'
import { markMetaDirty } from '../sync/metaStore'
import { queueMove } from '../sync/moveQueue'
import { albumsNotReady, albumsUnder, allowedFor, autoAllowed, isCandidate, labeledSet, loadData, type ClassifyData } from './data'

let running: Promise<void> | null = null

async function calibrationFor(set: PackedSet): Promise<Calibration> {
  const d = db()
  const cached = await d.getKv<Calibration & { n: number }>('tau')
  if (cached && 'novelty' in cached && Math.abs(cached.n - set.ids.length) <= Math.max(5, set.ids.length * 0.05)) return cached
  const cal = await calibrate(set)
  await d.setKv('tau', { ...cal, n: set.ids.length })
  return cal
}

/**
 * Moves a media to another folder in Drive and records how it was classified.
 * `model`: the bought model that chose this album (recorded in viaModel, so it is not resold).
 */
export async function moveMedia(rec: MediaRecord, to: string, patch: Partial<MediaMeta>, model?: string): Promise<void> {
  const rootId = app().rootId!
  // An album of a model not created yet: created now, for its first photo.
  const toFolderId = await ensureAlbum(to)
  // Here at once; Drive in the background.
  if (toFolderId !== rec.folderId) await queueMove(rec.id, toFolderId, rec.folderId)
  const d = db()
  const folders = new Map((await d.folders.toArray()).map((f) => [f.id, f]))
  const place = placementOf(toFolderId, folders, rootId)
  await d.media.update(rec.id, { folderId: toFolderId })
  const cur = await d.meta.get(rec.id)
  if (cur) {
    await d.meta.put({
      ...cur,
      category: place.category,
      album: place.album,
      suggestions: undefined,
      toCheck: false,
      novel: undefined,
      keepHere: undefined,
      ...patch,
      ...(model ? { viaModel: { model, folderId: toFolderId } } : {}),
      updatedAt: Date.now(),
    })
  }
  await markMetaDirty()
}

async function patchMeta(id: string, patch: Partial<MediaMeta>) {
  const d = db()
  const cur = await d.meta.get(id)
  if (cur) await d.meta.put({ ...cur, ...patch, updatedAt: Date.now() })
}

function sameSuggestions(a: MediaMeta['suggestions'], b: MediaMeta['suggestions']): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

async function run(): Promise<void> {
  const rootId = app().rootId
  if (!rootId) return
  const settings = app().settings
  const data = await loadData(rootId)
  const refs = await referenceExamples(data).catch(() => undefined)
  data.pending = refs?.pending
  const candidates = data.media.filter((r) => isCandidate(r, data))
  if (!candidates.length) return
  let changed = false

  // 2. File names that are, or contain, the name of an album.
  const remaining: MediaRecord[] = []
  for (const rec of candidates) {
    // The very file of an example of a model (e.g. the same photos imported on another account): its album.
    const known = fileHashes(rec).map((h) => refs?.files.get(h)).find((f): f is string => !!f)
    const allowed = known ? allowedFor(rec, data) : null
    if (known && autoAllowed(known, data) && !data.meta.get(rec.id)?.keepHere && (!allowed || allowed.includes(known))) {
      await moveMedia(rec, known, { source: 'model', confidence: 1, auto: true }, refs?.albumModel.get(known))
      continue
    }
    const text = meaningfulName(rec.name)
    const meta = data.meta.get(rec.id)
    const pool = (rec.folderId === rootId ? [...data.folders.values()] : albumsUnder(rec.folderId, data)).filter((f) => f.id !== rootId)
    const key = text ? nameKey(text) : null
    const match = (key && pool.find((f) => nameKey(f.name) === key)) || albumInName(rec.name, pool)
    if (match && autoAllowed(match.id, data) && !meta?.keepHere) {
      await moveMedia(rec, match.id, { source: 'filename', confidence: 1, auto: false })
      continue
    }
    if (text) {
      if (meta && !meta.description) {
        await patchMeta(rec.id, { description: text })
        changed = true
      }
    }
    remaining.push(rec)
  }

  // 3. Learned model.
  const { set, counts } = labeledSet(data, refs)
  // Not while albums it could go to are still being analysed: done again at the end.
  const notReady = albumsNotReady(data)
  const ready = (r: MediaRecord) => {
    const allowed = allowedFor(r, data)
    return allowed ? !allowed.some((a) => notReady.has(a)) : notReady.size === 0
  }
  const queries = remaining.filter((r) => data.vecs.has(r.id) && ready(r))
  if (queries.length && counts.size >= 2) {
    const { tau, novelty } = await calibrationFor(set)
    const preds = await predictMany(
      set,
      queries.map((r) => ({ id: r.id, vec: data.vecs.get(r.id)!, allowed: allowedFor(r, data) })),
      tau,
    )
    // Only one album possible (e.g. the only one of its category): "100 %" compares it to nothing.
    // Its confidence is then the one it has among all the albums.
    const alone = queries.flatMap((r, i) => (preds[i].length === 1 && (preds[i][0].closest ?? 0) < SAME_PHOTO ? [{ r, i }] : []))
    const onlyChoice = new Set(alone.map(({ i }) => i))
    if (alone.length) {
      const among = await predictMany(set, alone.map(({ r }) => ({ id: r.id, vec: data.vecs.get(r.id)!, allowed: null })), tau)
      alone.forEach(({ i }, k) => {
        const [p] = preds[i]
        preds[i] = [{ ...p, confidence: among[k].find((x) => x.label === p.label)?.confidence ?? 0 }]
      })
    }
    for (let i = 0; i < queries.length; i++) {
      const rec = queries[i]
      const top = preds[i][0]
      if (!top) continue
      const examples = counts.get(top.label) ?? 0
      const novel = novelty != null && top.similarity < novelty && (top.closest ?? 0) < SAME_PHOTO
      // The same photo as an example: sure, even for an album with only one or two examples.
      const samePhoto = (top.closest ?? 0) >= SAME_PHOTO
      if (!novel && settings.classifyAuto && !onlyChoice.has(i) && autoAllowed(top.label, data) && top.confidence >= settings.thresholdHigh && (examples >= 3 || samePhoto)) {
        await moveMedia(rec, top.label, { source: 'model', confidence: top.confidence, auto: true }, refs?.albumModel.get(top.label))
        continue
      }
      const suggestions = preds[i].map((p) => {
        const model = refs?.albumModel.get(p.label)
        return { folderId: p.label, confidence: Math.round(p.confidence * 1000) / 1000, ...(model ? { model } : {}) }
      })
      const toCheck = novel || top.confidence < settings.thresholdMedium
      const meta = data.meta.get(rec.id)
      if (meta && (!sameSuggestions(meta.suggestions, suggestions) || !!meta.toCheck !== toCheck || !!meta.novel !== novel)) {
        await patchMeta(rec.id, { suggestions, toCheck, novel: novel || undefined, confidence: top.confidence })
        changed = true
      }
    }
  }
  if (changed) await markMetaDirty()
}

/** Classifies the media waiting at the root or in a category. Concurrent calls share one run. */
export function classifyPending(): Promise<void> {
  running ??= withStep('classify.sorting', run)
    .catch((e) => console.error('[MyMedia] classification failed', e))
    .finally(() => {
      running = null
    })
  return running
}

// ---- User decisions ---------------------------------------------------------

async function record(id: string): Promise<MediaRecord> {
  const rec = await db().media.get(id)
  if (!rec) throw new Error('media not found')
  return rec
}

/** The user picks a destination (one of the suggestions or any album). */
export async function chooseFolder(id: string, folderId: string): Promise<void> {
  const meta = await db().meta.get(id)
  const top = meta?.suggestions?.[0]
  const fromModel = top?.folderId === folderId
  await moveMedia(
    await record(id),
    folderId,
    {
      source: fromModel ? 'model' : 'manual',
      confidence: fromModel ? top!.confidence : null,
      auto: false,
    },
    fromModel ? top!.model : undefined,
  )
}

/** The media stays where it is: no more suggestions for it. */
export async function keepHere(id: string): Promise<void> {
  await patchMeta(id, { keepHere: true, suggestions: undefined, toCheck: false, novel: undefined, source: 'manual' })
  await markMetaDirty()
}

/** An automatic move was right. */
export async function confirmAuto(ids: string[]): Promise<void> {
  for (const id of ids) await patchMeta(id, { auto: false })
  await markMetaDirty()
}

/** Accepts every first suggestion at or above the medium threshold. */
export async function acceptConfident(ids: string[]): Promise<number> {
  const d = db()
  const min = app().settings.thresholdMedium
  let n = 0
  for (const id of ids) {
    const top = (await d.meta.get(id))?.suggestions?.[0]
    if (top && top.confidence >= min) {
      await chooseFolder(id, top.folderId)
      n++
    }
  }
  return n
}

export type { ClassifyData }
