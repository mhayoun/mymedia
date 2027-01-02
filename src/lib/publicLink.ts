// A MyMedia shared by a link: its address carries the shared folders (?view=<id>[,<id>…]): the whole
// library (its root folder), one album, or several albums chosen together.

const ID = /^[\w-]{10,100}$/
/** An address stays short enough for any messenger. */
export const MAX_LINK_FOLDERS = 40

/** The address that shows these folders without signing in (ui/PublicLibrary). */
export const publicLink = (ids: string | string[], origin = location.origin) =>
  `${origin}/?view=${[ids].flat().map(encodeURIComponent).join(',')}`

/** The folders this page shows by a link, or null (the app as usual). */
export function publicLibraryIds(search = location.search): string[] | null {
  const ids = (new URLSearchParams(search).get('view') ?? '').split(',').filter(Boolean)
  return ids.length && ids.length <= MAX_LINK_FOLDERS && ids.every((id) => ID.test(id)) ? [...new Set(ids)] : null
}

/** The address that shows one person's confirmed photos (the list file shared by ui/LinkShare's PersonLinkDialog). */
export const personShareLink = (listFileId: string, origin = location.origin) => `${origin}/?person=${encodeURIComponent(listFileId)}`

/** The address that shows photos chosen in a selection (the list file shared by share/personLink's shareSelection). */
export const selectionShareLink = (listFileId: string, origin = location.origin) => `${origin}/?photos=${encodeURIComponent(listFileId)}`

/** The list (a person's, or a selection's) this page shows by a link, or null. */
export function publicPersonId(search = location.search): string | null {
  const q = new URLSearchParams(search)
  const id = q.get('person') ?? q.get('photos') ?? ''
  return ID.test(id) ? id : null
}

/** The address that shows one photo, video or audio file, and nothing else (the "Share" of an open photo on a shared page). */
export const mediaShareLink = (fileId: string, origin = location.origin) => `${origin}/?media=${encodeURIComponent(fileId)}`

/** The one file this page shows by a link, or null. */
export function publicMediaId(search = location.search): string | null {
  const id = new URLSearchParams(search).get('media') ?? ''
  return ID.test(id) ? id : null
}

/** The address that opens the user's own MyMedia on one person's photos (a new tab; not a share: `?person=` is). */
export const ownPersonLink = (personId: string, origin = location.origin) => `${origin}/?who=${encodeURIComponent(personId)}`

/** The person this tab was opened on (ownPersonLink), or null. */
export function ownPersonId(search = typeof location === 'undefined' ? '' : location.search): string | null {
  const id = new URLSearchParams(search).get('who') ?? ''
  return /^[\w-]{1,100}$/.test(id) ? id : null
}
