import { describe, expect, it } from 'vitest'
import { BlobParts } from './blobParts'

const bytes = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())]

describe('BlobParts', () => {
  it('appends, patches earlier bytes and fills gaps', async () => {
    const f = new BlobParts()
    f.write(0, new Uint8Array([1, 2, 3, 4]))
    f.write(4, new Uint8Array([5, 6]))
    f.write(1, new Uint8Array([9, 9])) // patch inside the first part
    f.write(3, new Uint8Array([7, 7])) // across two parts
    f.write(8, new Uint8Array([8])) // after a gap
    expect(f.size).toBe(9)
    expect(await bytes(f.toBlob('video/mp4'))).toEqual([1, 9, 9, 7, 7, 6, 0, 0, 8])
  })
})
