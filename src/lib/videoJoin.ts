// What ffmpeg is asked to do to make one MP4 of one or several videos of any kind (AVI, 3GP, MP4…).
// Pure: unit-tested. The work itself is in compress/makeVideo.ts.

/** Oldest first; of the same moment, by name (MVI_9 before MVI_10). A date may be local or in Google's form (UTC): compared as moments. */
export function oldestFirst<T extends { takenAt: string; name: string }>(videos: T[]): T[] {
  const at = (v: T) => new Date(v.takenAt).getTime() || 0
  return [...videos].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))
}

/** One video, as ffprobe describes it. */
export interface VideoInfo {
  /** Seconds. */
  duration: number
  /** As shown: turned if the file says so, pixels square. */
  width: number
  height: number
  fps: number
  hasAudio: boolean
  /** Same text for two videos: they can be put one after the other as they are, without encoding. */
  copyKey: string
  videoCodec: string
}

interface ProbeStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  sample_aspect_ratio?: string
  duration?: string
  extradata_hash?: string
  pix_fmt?: string
  time_base?: string
  sample_rate?: string
  channels?: number
  disposition?: { attached_pic?: number }
  tags?: { rotate?: string }
  side_data_list?: { rotation?: number }[]
}

export const PROBE_ARGS = ['-v', 'error', '-show_streams', '-show_format', '-show_data_hash', 'md5', '-of', 'json']

const ratio = (text: string | undefined, sep: string): number => {
  const [a, b] = (text ?? '').split(sep).map(Number)
  return a > 0 && b > 0 ? a / b : 0
}
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** Reads ffprobe's answer; null when there is no picture in the file. */
export function parseProbe(json: string): VideoInfo | null {
  const p = JSON.parse(json) as { streams?: ProbeStream[]; format?: { duration?: string } }
  const v = p.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  if (!v?.width || !v.height) return null
  const a = p.streams?.find((s) => s.codec_type === 'audio')
  const turn = Math.round(Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0))
  const w = v.width * (ratio(v.sample_aspect_ratio, ':') || 1)
  const [width, height] = Math.abs(turn) % 180 === 90 ? [v.height, w] : [w, v.height]
  const fps = [ratio(v.avg_frame_rate, '/'), ratio(v.r_frame_rate, '/')].find((n) => n >= 1 && n <= 240) ?? 25
  return {
    duration: Number(p.format?.duration ?? v.duration) || 0,
    width: even(width),
    height: even(height),
    fps,
    hasAudio: !!a,
    videoCodec: v.codec_name ?? '',
    copyKey: [
      v.codec_name, v.width, v.height, v.pix_fmt, v.time_base, v.r_frame_rate, v.sample_aspect_ratio, turn, v.extradata_hash,
      a ? [a.codec_name, a.sample_rate, a.channels, a.extradata_hash].join() : 'silent',
    ].join('|'),
  }
}

/** Videos of one phone or camera, already in the format of an MP4: joined as they are, at once and with nothing lost. */
export function canJoinAsIs(videos: VideoInfo[]): boolean {
  return videos.length > 1 && ['h264', 'hevc'].includes(videos[0].videoCodec) && videos.every((v) => v.copyKey === videos[0].copyKey)
}

/** Longest side made: beyond it, ffmpeg in the browser would take hours. */
const MAX_SIDE = 1920
const MAX_FPS = 30

/** The size and rate of the result: those of the biggest video (the others are centred on black). */
export function joinedFormat(videos: VideoInfo[]): { width: number; height: number; fps: number } {
  const big = videos.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a))
  const scale = Math.min(1, MAX_SIDE / Math.max(big.width, big.height))
  return { width: even(big.width * scale), height: even(big.height * scale), fps: Math.min(MAX_FPS, Math.round(Math.max(...videos.map((v) => v.fps)) * 100) / 100) }
}

/** Above this many points a second (640 × 480 at 30), the quick setting: a bigger file, but 3 times faster. */
const SMALL_VIDEO = 640 * 480 * 30

function encoding(pointsPerSecond: number): string[] {
  return [
    '-c:v', 'libx264', '-preset', pointsPerSecond <= SMALL_VIDEO ? 'veryfast' : 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y',
  ]
}

/** The arguments that make `out` from the videos, encoded again. */
export function encodeArgs(inputs: string[], videos: VideoInfo[], out: string): string[] {
  const f = joinedFormat(videos)
  const n = videos.length
  // One video keeps its own rhythm; several get the same one.
  const rate = n > 1 ? `,fps=${f.fps}` : videos[0].fps > MAX_FPS * 1.05 ? `,fps=${MAX_FPS}` : ''
  const sound = videos.some((v) => v.hasAudio)
  const chains = videos.flatMap((v, i) => [
    // Interlaced pictures (camcorders) are put right, points made square, then the common size.
    `[${i}:v:0]yadif=deint=interlaced,scale=iw*sar:ih,setsar=1,scale=${f.width}:${f.height}:force_original_aspect_ratio=decrease:out_range=tv,` +
      `pad=${f.width}:${f.height}:(ow-iw)/2:(oh-ih)/2${rate},format=yuv420p[v${i}]`,
    ...(!sound ? [] : [
      v.hasAudio
        ? `[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=0:${v.duration.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`,
    ]),
  ])
  const pads = videos.map((_, i) => `[v${i}]${sound ? `[a${i}]` : ''}`).join('')
  const graph = n > 1 ? [...chains, `${pads}concat=n=${n}:v=1:a=${sound ? 1 : 0}[v]${sound ? '[a]' : ''}`] : chains
  const names = n > 1 ? ['[v]', '[a]'] : ['[v0]', '[a0]']
  return [
    ...inputs.flatMap((i) => ['-i', i]), '-filter_complex', graph.join(';'), '-map', names[0], ...(sound ? ['-map', names[1]] : []),
    ...encoding(f.width * f.height * Math.min(f.fps, MAX_FPS)), out,
  ]
}

/** The arguments that put the videos of the list file one after the other as they are. */
export function copyArgs(list: string, videos: VideoInfo[], out: string): string[] {
  return ['-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', ...(videos[0].videoCodec === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-movflags', '+faststart', '-y', out]
}
