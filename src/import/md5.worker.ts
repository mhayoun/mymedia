// MD5 of a file chosen for import, off the main thread: several files are read at the same time.

import SparkMD5 from 'spark-md5'

const CHUNK = 8 * 1024 * 1024

self.onmessage = async (e: MessageEvent<{ id: number; file: Blob }>) => {
  const { id, file } = e.data
  try {
    const spark = new SparkMD5.ArrayBuffer()
    for (let pos = 0; pos < file.size; pos += CHUNK) spark.append(await file.slice(pos, pos + CHUNK).arrayBuffer())
    self.postMessage({ id, md5: spark.end() })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
