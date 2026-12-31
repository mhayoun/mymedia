import type { FFmpeg } from '@ffmpeg/ffmpeg'

/** ffmpeg in its own worker (about 30 MB, served by MyMedia itself, kept by the browser). `terminate()` stops it and frees its memory. */
export async function newFfmpeg(): Promise<FFmpeg> {
  const { FFmpeg } = await import('@ffmpeg/ffmpeg')
  const ffmpeg = new FFmpeg()
  const abs = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, location.href).href
  await ffmpeg.load({ coreURL: abs('ffmpeg/ffmpeg-core.js'), wasmURL: abs('ffmpeg/ffmpeg-core.wasm') })
  return ffmpeg
}
