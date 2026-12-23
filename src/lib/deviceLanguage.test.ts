import { expect, it } from 'vitest'
import { deviceLanguage } from './deviceLanguage'

it('opens in the language of the device', () => {
  expect(deviceLanguage(['fr-FR', 'en-US'])).toBe('fr')
  expect(deviceLanguage(['he-IL'])).toBe('he')
  expect(deviceLanguage(['iw-IL'])).toBe('he')
  expect(deviceLanguage(['en-GB', 'fr'])).toBe('en')
})

it('takes the next language of the device, then English', () => {
  expect(deviceLanguage(['de-DE', 'fr-CH'])).toBe('fr')
  expect(deviceLanguage(['de-DE'])).toBe('en')
  expect(deviceLanguage([])).toBe('en')
})
