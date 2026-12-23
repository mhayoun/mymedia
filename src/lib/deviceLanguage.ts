/** The first language of the phone or computer that MyMedia speaks; English if none. */
export function deviceLanguage(wanted: readonly string[] = deviceLanguages()): 'he' | 'fr' | 'en' {
  for (const w of wanted) {
    const l = w.slice(0, 2).toLowerCase()
    // "iw": Hebrew on older Android phones.
    if (l === 'he' || l === 'iw') return 'he'
    if (l === 'fr' || l === 'en') return l
  }
  return 'en'
}

function deviceLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? navigator.languages : [navigator.language || '']
}
