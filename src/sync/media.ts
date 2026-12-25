// Actions on single media files.

import { db } from '../db/db'
import { renameFile, setAppProperties, trashFile } from '../drive/api'
import { mediaKeys } from '../lib/diskSync'
import { DATE_SET_KEY } from '../lib/media'
import { isSyncing, syncNow } from './engine'
import { markMetaDirty, updateMeta } from './metaStore'

/** Moves the file to Drive's trash (recoverable for 30 days) and removes it from the app. */
export async function trashMedia(id: string): Promise<void> {
  await trashFile(id)
  const d = db()
  const meta = await d.meta.get(id)
  await d.transaction('rw', [d.media, d.thumbs, d.meta], async () => {
    await d.media.delete(id)
    await d.thumbs.delete(id)
    if (meta) await d.meta.put({ ...meta, deleted: true, updatedAt: Date.now() })
  })
  await markMetaDirty()
}

/** Renames the file in Google Drive (`name` with its extension). Its first name is kept, to find it on the disk. */
export async function renameMedia(id: string, name: string): Promise<void> {
  const d = db()
  const rec = await d.media.get(id)
  if (!rec || rec.name === name) return
  // A date read in the name ("IMG_20150612_…") would be lost with it: written on the file first.
  const dated = rec.appProperties?.[DATE_SET_KEY] || rec.appProperties?.mymedia_taken
  if (!dated) await setAppProperties(id, { mymedia_taken: rec.takenAt })
  const appProperties = dated ? rec.appProperties : { ...rec.appProperties, mymedia_taken: rec.takenAt }
  const renamed = await renameFile(id, name)
  const named = () => d.media.update(id, { name: renamed.name, appProperties })
  await named()
  const meta = await d.meta.get(id)
  await updateMeta(id, { name: renamed.name, originalName: meta?.originalName ?? rec.name })
  // A load already running may have read the old name.
  if (isSyncing()) {
    await syncNow()
    await named()
    await updateMeta(id, { name: renamed.name })
  }
}

/** What tells a file of the disk is already in MyMedia (see lib/diskSync). */
export async function libraryKeys(): Promise<Set<string>> {
  const d = db()
  const [media, metas] = await Promise.all([d.media.toArray(), d.meta.toArray()])
  const first = new Map(metas.filter((m) => m.originalName).map((m) => [m.id, m.originalName]))
  return mediaKeys(media.map((r) => ({ name: r.name, originalName: first.get(r.id), size: r.size, originalSize: Number(r.appProperties?.mymedia_original_size) || undefined })))
}

/** Adds a person's name by hand to media (when the face is not visible or not found). */
export async function addPersonByHand(ids: string[], name: string): Promise<void> {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!clean) return
  const d = db()
  for (const id of ids) {
    const meta = await d.meta.get(id)
    if (!meta || meta.peopleManual?.includes(clean)) continue
    await d.meta.put({ ...meta, peopleManual: [...(meta.peopleManual ?? []), clean], updatedAt: Date.now() })
  }
  const { updatePeople } = await import('../faces/engine')
  await updatePeople(ids)
  await markMetaDirty()
}

/** Same description for several media. */
export async function setDescription(ids: string[], description: string): Promise<void> {
  const d = db()
  for (const id of ids) {
    const meta = await d.meta.get(id)
    if (meta) await d.meta.put({ ...meta, description: description.trim() || null, updatedAt: Date.now() })
  }
  await markMetaDirty()
}
