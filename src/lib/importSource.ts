// Where the files of an import were on the computer: one line per folder chosen (or per lot of files chosen
// one by one), whose path the user can complete. The browser only gives the folder's name. Pure, tested.

import { albumNameOf } from './cameraFolders'

interface SourceItem {
  file: File
  /** Which choice of the import window brought it: two folders of the same name ("100NIKON") stay apart. */
  pick?: number
}

export interface ImportSource {
  id: string
  /** The folder chosen, as it is named on the computer ('' for files chosen one by one). */
  folder: string
  count: number
}

/** "E:\\myBackup" + ["My Pictures", "Tyoul2015"]: with the separator the path typed uses. */
export function joinPath(root: string, dir: string[]): string {
  const sep = root.includes('\\') ? '\\' : '/'
  return [root.replace(/[\\/]+$/, ''), ...dir].join(sep)
}

const dirsOf = (file: File) => ((file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '').split('/').filter(Boolean).slice(0, -1)

export const sourceId = (item: SourceItem) => `${item.pick ?? 0}/${dirsOf(item.file)[0] ?? ''}`

export function importSources(items: SourceItem[]): ImportSource[] {
  const found = new Map<string, ImportSource>()
  for (const item of items) {
    const id = sourceId(item)
    const s = found.get(id) ?? { id, folder: dirsOf(item.file)[0] ?? '', count: 0 }
    s.count++
    found.set(id, s)
  }
  return [...found.values()]
}

/** What is kept for "Imported from": the folder's name, and the file's own folder (sub-folders included). */
export function fileSource(item: SourceItem, typed = ''): { from: string; path?: string } {
  const [folder = '', ...sub] = dirsOf(item.file)
  const base = typed.trim() || folder
  const path = sub.length ? joinPath(base, sub) : base
  return { from: folder || lastFolder(base), ...(path && path !== folder ? { path } : {}) }
}

export const lastFolder = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? ''

/**
 * The album each folder chosen becomes, by the album's path ("Birds/test01"): its line of the result shows
 * where the folder was. Not there: loose files, camera folders, a folder whose photos go straight into the destination.
 */
export function sourceAlbums(items: (SourceItem & { relDir: string[] })[]): Map<string, ImportSource> {
  const rows = new Map<string, ImportSource>()
  for (const s of importSources(items)) {
    const name = s.folder && albumNameOf(s.folder)
    if (!name) continue
    const dirs = items.filter((i) => sourceId(i) === s.id).map((i) => i.relDir)
    const at = dirs[0].indexOf(name)
    const key = dirs[0].slice(0, at + 1).join('/')
    // Two folders of the same name make one album: only the first is on its line.
    if (at >= 0 && !rows.has(key) && dirs.every((d) => d.slice(0, at + 1).join('/') === key)) rows.set(key, s)
  }
  return rows
}
