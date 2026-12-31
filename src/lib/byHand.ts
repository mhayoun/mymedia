// People named by hand on a photo or a video (their face is not visible, or was not found): the names
// are kept in the media's metadata (peopleManual) and tie to a person by the name.

import { nameKey } from './filename'

export const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Two names of one person: capitals, accents and extra spaces do not count. */
export const personKey = (name: string) => nameKey(name) || cleanName(name).toLowerCase()

export const hasName = (names: string[] | null | undefined, name: string) => !!names?.some((n) => personKey(n) === personKey(name))

export const withoutName = (names: string[], name: string) => names.filter((n) => personKey(n) !== personKey(name))

/** The names with those of `from` changed into `to`, each person once. */
export function renamed(names: string[], from: string[], to: string): string[] {
  const old = new Set(from.map(personKey))
  const out: string[] = []
  for (const n of names) {
    const next = old.has(personKey(n)) ? to : n
    if (!hasName(out, next)) out.push(next)
  }
  return out
}
