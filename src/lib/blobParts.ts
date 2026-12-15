// A file written by pieces at given positions (a video being made), kept as Blob parts: the browser can
// keep big Blobs on disk, where one growing ArrayBuffer had to stay in memory.

interface Part {
  pos: number
  blob: Blob
}

export class BlobParts {
  private parts: Part[] = []
  private end = 0

  write(pos: number, data: Uint8Array) {
    const blob = new Blob([data as Uint8Array<ArrayBuffer>])
    // The usual case: the next bytes of the file.
    if (pos === this.end) {
      this.parts.push({ pos, blob })
      this.end += data.byteLength
      return
    }
    // A write over bytes already written (a size patched at the start…), or after a gap.
    const stop = pos + data.byteLength
    const kept: Part[] = []
    for (const p of this.parts) {
      const pEnd = p.pos + p.blob.size
      if (pEnd <= pos || p.pos >= stop) {
        kept.push(p)
        continue
      }
      if (p.pos < pos) kept.push({ pos: p.pos, blob: p.blob.slice(0, pos - p.pos) })
      if (pEnd > stop) kept.push({ pos: stop, blob: p.blob.slice(stop - p.pos) })
    }
    if (pos > this.end) kept.push({ pos: this.end, blob: new Blob([new Uint8Array(pos - this.end)]) })
    kept.push({ pos, blob })
    kept.sort((a, b) => a.pos - b.pos)
    this.parts = kept
    this.end = Math.max(this.end, stop)
  }

  get size(): number {
    return this.end
  }

  toBlob(type: string): Blob {
    return new Blob(
      this.parts.map((p) => p.blob),
      { type },
    )
  }
}
