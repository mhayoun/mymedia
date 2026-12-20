// "Clean the disk" (before an import): the photos of a folder of the computer, by day, with the copies, the
// shots that look alike (bursts) and the blurred ones, to put aside before anything is sent to MyMedia.
// Pure, tested: the pictures are measured by the window (src/ui/DiskCleanDialog.tsx).

/** The folder the photos put aside go to, inside the folder chosen (a web page cannot reach the one above). */
export const TRASH_DIR = 'MyMedia - à effacer'

/** A file below the trash folder (left out of the imports and of the folder read). */
export function inTrash(path: string): boolean {
  return path.split('/').includes(TRASH_DIR)
}

/** Below this sharpness a photo is offered as blurred (same scale as "Blurry photos": 256 px, see ml.worker). */
export const BLUR_LEVEL = 80
/** Two shots this close in time (ms) may be one burst. */
export const BURST_GAP_MS = 10_000
/** Bits of the 64 of the picture's print that may differ for two shots to look alike. */
export const ALIKE_BITS = 8

/**
 * The picture's print ("difference hash"): from a grey copy of it 9 × 8, each bit says whether a pixel is
 * brighter than the one on its right. Two shots of the same scene have prints a few bits apart.
 */
export function printOf(grey9x8: ArrayLike<number>): bigint {
  let print = 0n
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) print = (print << 1n) | (grey9x8[y * 9 + x] > grey9x8[y * 9 + x + 1] ? 1n : 0n)
  return print
}

export function bitsApart(a: bigint, b: bigint): number {
  let x = a ^ b
  let n = 0
  while (x) {
    n += Number(x & 1n)
    x >>= 1n
  }
  return n
}

export interface Measured {
  key: string
  /** Date on the disk (ms): for a camera, the moment of the shot. */
  time: number
  print: bigint
  sharpness: number
}

/**
 * The bursts: shots following each other within BURST_GAP_MS whose prints are close to the one before.
 * Each group (2 or more) has its sharpest shot first: the one kept.
 */
export function burstGroups<M extends Measured>(photos: M[], gap = BURST_GAP_MS, bits = ALIKE_BITS): M[][] {
  const sorted = [...photos].sort((a, b) => a.time - b.time || a.key.localeCompare(b.key))
  const groups: M[][] = []
  let cur: M[] = []
  for (const p of sorted) {
    const last = cur[cur.length - 1]
    if (last && p.time - last.time <= gap && bitsApart(p.print, last.print) <= bits) cur.push(p)
    else {
      if (cur.length > 1) groups.push(cur)
      cur = [p]
    }
  }
  if (cur.length > 1) groups.push(cur)
  return groups.map((g) => [...g].sort((a, b) => b.sharpness - a.sharpness))
}

/** The blurred photos, most blurred first. */
export function blurred<M extends Measured>(photos: M[], level = BLUR_LEVEL): M[] {
  return photos.filter((p) => p.sharpness < level).sort((a, b) => a.sharpness - b.sharpness)
}

/** Same content: the groups of 2 or more files with the same hash, the first (by name) kept. */
export function copyGroups<F extends { key: string; hash: string }>(files: F[]): F[][] {
  const by = new Map<string, F[]>()
  for (const f of files) (by.get(f.hash) ?? by.set(f.hash, []).get(f.hash)!).push(f)
  return [...by.values()].filter((g) => g.length > 1).map((g) => [...g].sort((a, b) => a.key.localeCompare(b.key)))
}

/** What is ticked at first: every copy but the first, every shot of a burst but the sharpest, the blurred ones. */
export function firstTicks(copies: { key: string }[][], bursts: { key: string }[][], blurry: { key: string }[]): Set<string> {
  const ticks = new Set<string>()
  for (const g of copies) for (const f of g.slice(1)) ticks.add(f.key)
  for (const g of bursts) for (const f of g.slice(1)) ticks.add(f.key)
  for (const f of blurry) ticks.add(f.key)
  // A group never loses all its files: its first one stays.
  for (const g of [...copies, ...bursts]) ticks.delete(g[0].key)
  return ticks
}
