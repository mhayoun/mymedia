/**
 * A big folder (thousands of files, many GB) is imported a few days at a time: the files are grouped
 * by the day of their date on the disk, at once (no file is opened), and the person ticks the days
 * to send now.
 */

/** From this many files, or this many bytes, the days are offered first. */
export const BIG_FILES = 1000
export const BIG_BYTES = 5 * 1024 ** 3

export function isBigPick(files: Pick<File, 'size'>[]): boolean {
  return files.length > BIG_FILES || files.reduce((n, f) => n + f.size, 0) > BIG_BYTES
}

export interface ImportDay<F> {
  /** YYYY-MM-DD, local time. */
  day: string
  files: F[]
  bytes: number
  /** How many of its files MyMedia has already (same name and size). */
  inMyMedia: number
}

/** The local day of a time, YYYY-MM-DD. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Name without its extension, lower case: "DSC_0293.JPG" and a compressed "dsc_0293.jpg" are the same. */
function stem(name: string): string {
  return name.toLowerCase().replace(/\.[^.]+$/, '')
}

/** What tells a file is in MyMedia without reading it: its name and its size (or the original size of a compressed copy). */
export function knownNames(records: { name: string; size: number; appProperties?: Record<string, string> | null }[]): Set<string> {
  const known = new Set<string>()
  for (const r of records) {
    known.add(`${stem(r.name)}|${r.size}`)
    const original = r.appProperties?.mymedia_original_size
    if (original) known.add(`${stem(r.name)}|${original}`)
  }
  return known
}

/** The files by day, oldest first. */
export function filesByDay<F extends Pick<File, 'name' | 'size' | 'lastModified'>>(files: F[], known: Set<string>): ImportDay<F>[] {
  const days = new Map<string, ImportDay<F>>()
  for (const f of files) {
    const day = localDay(f.lastModified)
    let d = days.get(day)
    if (!d) days.set(day, (d = { day, files: [], bytes: 0, inMyMedia: 0 }))
    d.files.push(f)
    d.bytes += f.size
    if (known.has(`${stem(f.name)}|${f.size}`)) d.inMyMedia++
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day))
}
