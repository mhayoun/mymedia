// First sign-in: MyMedia prepares its folder in Drive by itself, without asking anything.

import { rootReady } from '../session'
import { app } from '../store'
import { createRoot, locateRoot } from './engine'
import { findSharedLibraries } from './library'

let running: Promise<'ready' | 'choose'> | null = null

/**
 * Creates the user's MyMedia, unless one is there already. 'choose': another account shares its
 * MyMedia with this one, the user says which to open (not asked again with `own`).
 */
export function prepareLibrary(own = false): Promise<'ready' | 'choose'> {
  // One at a time: two runs together would create two folders.
  running ??= prepare(own).finally(() => (running = null))
  return running
}

async function prepare(own: boolean): Promise<'ready' | 'choose'> {
  // MyMedia Free does not see others' files (Google's rule).
  if (!own && app().door !== 'free') {
    const others = await findSharedLibraries().catch((e) => {
      console.warn('[MyMedia] shared libraries', e)
      return []
    })
    if (others.length) return 'choose'
  }
  // Looked for again: a first try may have been cut after the folder was created.
  if ((await locateRoot()) !== 'found') await createRoot(app().settings.rootName)
  await rootReady()
  return 'ready'
}
