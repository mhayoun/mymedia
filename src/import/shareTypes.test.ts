import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { DOC_EXT_MIME, mediaTypeOf } from '../lib/media'

/** MyMedia shows in Android's Share menu only for the types declared: every document it keeps must be there. */
it.each(['vite.config.ts', 'android/app/src/main/AndroidManifest.xml'])('%s declares every document type in the Share menu', (file) => {
  const text = readFileSync(file, 'utf8')
  for (const type of ['image/*', 'video/*', 'audio/*', ...Object.values(DOC_EXT_MIME)]) expect(text).toMatch(new RegExp(`['"]${type.replace(/[.*+/]/g, '\\$&')}['"]`))
})

it('knows a shared document by its type when its name says nothing', () => {
  expect(mediaTypeOf('application/pdf', 'shared')).toBe('document')
})
