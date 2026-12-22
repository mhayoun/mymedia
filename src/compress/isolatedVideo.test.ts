import { describe, expect, it } from 'vitest'
import { frameOrigin } from './isolatedVideo'

describe('frameOrigin', () => {
  it('loads the video frame from another site than the page', () => {
    expect(frameOrigin('https://www.media-keep.com')).toBe('https://media-keep.vercel.app')
    expect(frameOrigin('https://media-keep.com')).toBe('https://media-keep.vercel.app')
    expect(frameOrigin('https://media-keep.vercel.app')).toBe('https://www.media-keep.com')
    expect(frameOrigin('http://localhost:5173')).toBe('http://127.0.0.1:5173')
    expect(frameOrigin('http://127.0.0.1:5173')).toBe('http://localhost:5173')
  })
  it('the two addresses of MyMedia are the frame of each other (the frame only answers its own page)', () => {
    for (const site of ['https://www.media-keep.com', 'https://media-keep.vercel.app']) expect(frameOrigin(frameOrigin(site)!)).toBe(site)
  })
  it('has no frame elsewhere (preview deployments, the Android app…): compressed in the page', () => {
    expect(frameOrigin('https://mymedia-abc123-media-plan1.vercel.app')).toBeNull()
    expect(frameOrigin('https://localhost')).toBeNull()
  })
})
