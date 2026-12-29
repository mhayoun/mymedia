import { describe, expect, it } from 'vitest'
import en from '../i18n/locales/en.json'
import fr from '../i18n/locales/fr.json'
import he from '../i18n/locales/he.json'
import { HELP, menuLine } from './content'

/** The help explains each line of the ☰ menu (ui/Sidebar), under the very words shown there. */
describe.each([['fr', fr], ['en', en], ['he', he]] as const)('menu help (%s)', (language, l) => {
  it('names the lines as the menu does, in its order', () => {
    const lines = [
      l.nav.allMedia, l.classify.toClassify, l.classify.autoView, l.nav.unfiled, l.cleanup.duplicates, l.cleanup.blurry,
      l.nav.categories, l.nav.newCategory, l.faces.allPeople, l.dates.title, l.provenance.groups, l.provenance.imports,
      l.diskClean.menu, l.treeSuggest.menu, l.share.menu, l.transfer.menu, l.share.viewMenu, l.models.inUse, l.models.openPublish,
      l.pro.menu, l.install.menu, l.nav.help, l.speed.menu, l.activity.title, l.storage.title, l.storage.button,
    ]
    expect(HELP[language].menu.items.map((i) => menuLine(i)[0])).toEqual(lines)
  })
})
