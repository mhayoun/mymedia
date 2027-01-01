import { describe, expect, it } from 'vitest'
import type { MediaRecord } from '../db/db'
import { planShare, sendable, shareLimits } from './shareFiles'

const MB = 1024 * 1024
const file = (name: string, mimeType = 'image/jpeg', size = MB) => ({ id: name, name, mimeType, size }) as MediaRecord
const android = shareLimits('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')
const iphone = shareLimits('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1')

describe('sharing files with another app', () => {
  it('sends 10 files at most at a time on Chrome, in the order given', () => {
    const { batches, refused } = planShare(Array.from({ length: 23 }, (_, i) => file(`${i}.jpg`)), android)
    expect(batches.map((b) => b.length)).toEqual([10, 10, 3])
    expect(batches.flat().map((s) => s.name)).toEqual(Array.from({ length: 23 }, (_, i) => `${i}.jpg`))
    expect(refused).toEqual([])
  })

  it('sends 50 MB at most at a time on Chrome, and refuses a file heavier than that', () => {
    const { batches, refused } = planShare([file('a.mp4', 'video/mp4', 30 * MB), file('b.mp4', 'video/mp4', 30 * MB), file('c.mp4', 'video/mp4', 51 * MB)], android)
    expect(batches.map((b) => b.map((s) => s.name))).toEqual([['a.mp4'], ['b.mp4']])
    expect(refused.map((r) => r.name)).toEqual(['c.mp4'])
  })

  it('makes a JPEG of an iPhone photo for Chrome, and leaves it as it is on an iPhone', () => {
    expect(sendable(file('IMG_1.HEIC', 'image/heic'), android)).toMatchObject({ name: 'IMG_1.jpg', type: 'image/jpeg', toJpeg: true })
    expect(sendable(file('IMG_1.HEIC', 'image/heic'), iphone)).toMatchObject({ type: 'image/heic', toJpeg: false })
  })

  it('names a file after its content', () => {
    expect(sendable(file('IMG_1.HEIC', 'image/jpeg'), android)).toMatchObject({ name: 'IMG_1.jpg', toJpeg: false })
    expect(sendable(file('a.JPEG'), android)?.name).toBe('a.JPEG')
    expect(sendable(file('a.JPG'), android)).toMatchObject({ type: 'image/jpeg', toJpeg: false })
  })

  it('gives the sounds the type Chrome expects, and refuses the formats it does not know', () => {
    expect(sendable(file('voix.m4a', 'audio/mp4'), android)?.type).toBe('audio/x-m4a')
    expect(sendable(file('PTT-1.opus', 'audio/ogg'), android)?.type).toBe('audio/ogg')
    for (const f of [file('a.avi', 'video/x-msvideo'), file('a.mov', 'video/quicktime'), file('a.docx', 'application/octet-stream')]) expect(sendable(f, android)).toBeNull()
    expect(sendable(file('a.mov', 'video/quicktime'), iphone)).not.toBeNull()
  })
})
