import { describe, expect, it } from 'vitest'
import { canJoinAsIs, copyArgs, encodeArgs, joinedFormat, oldestFirst, parseProbe, type VideoInfo } from './videoJoin'

const canon = JSON.stringify({
  streams: [
    { codec_type: 'video', codec_name: 'mjpeg', width: 320, height: 240, avg_frame_rate: '500000/33333', r_frame_rate: '500000/33333' },
    { codec_type: 'audio', codec_name: 'pcm_u8', sample_rate: '11024', channels: 1 },
  ],
  format: { duration: '16.133172' },
})
const phone = (over: object = {}) => ({
  codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30/1', r_frame_rate: '30/1', extradata_hash: 'MD5:1',
  side_data_list: [{ rotation: -90 }], ...over,
})
const probe = (v: object) => parseProbe(JSON.stringify({ streams: [v], format: { duration: '5' } }))!
const filter = (args: string[]) => args[args.indexOf('-filter_complex') + 1]

describe('videos made into one MP4', () => {
  it('puts the oldest first, whatever the form of its date, then by name', () => {
    const v = (name: string, takenAt: string) => ({ name, takenAt })
    const early = new Date('2014-01-22T06:18:12').toISOString()
    const list = [v('MVI_10', '2014-01-22T07:00:00'), v('late', '2015-01-01T00:00:00'), v('MVI_9', '2014-01-22T07:00:00'), v('early', early)]
    expect(oldestFirst(list).map((x) => x.name)).toEqual(['early', 'MVI_9', 'MVI_10', 'late'])
    expect(list[0].name).toBe('MVI_10')
  })

  it('reads an old camera video', () => {
    const v = parseProbe(canon)!
    expect(v).toMatchObject({ width: 320, height: 240, hasAudio: true, videoCodec: 'mjpeg' })
    expect(v.fps).toBeCloseTo(15, 1)
    expect(v.duration).toBeCloseTo(16.13, 2)
  })

  it('reads a turned phone video, wide points, a cover picture and a file without picture', () => {
    expect(probe(phone())).toMatchObject({ width: 1080, height: 1920, hasAudio: false })
    expect(probe({ codec_type: 'video', width: 720, height: 576, sample_aspect_ratio: '64:45', avg_frame_rate: '0/0', r_frame_rate: '90000/1' })).toMatchObject({ width: 1024, height: 576, fps: 25 })
    expect(parseProbe(JSON.stringify({ streams: [{ codec_type: 'audio' }] }))).toBeNull()
    expect(parseProbe(JSON.stringify({ streams: [{ codec_type: 'video', width: 500, height: 500, disposition: { attached_pic: 1 } }] }))).toBeNull()
  })

  it('joins as they are only videos of exactly the same format', () => {
    expect(canJoinAsIs([probe(phone()), probe(phone())])).toBe(true)
    expect(canJoinAsIs([probe(phone()), probe(phone({ side_data_list: [] }))])).toBe(false)
    expect(canJoinAsIs([probe(phone()), probe(phone({ extradata_hash: 'MD5:2' }))])).toBe(false)
    // An AVI is always encoded: browsers do not read its pictures.
    expect(canJoinAsIs([parseProbe(canon)!, parseProbe(canon)!])).toBe(false)
    expect(copyArgs('l', [probe(phone({ codec_name: 'hevc' }))], 'o')).toContain('hvc1')
  })

  it('takes the format of the biggest video, 1920 at most', () => {
    expect(joinedFormat([parseProbe(canon)!, probe(phone({ width: 3840, height: 2160, avg_frame_rate: '60/1' }))])).toEqual({ width: 1080, height: 1920, fps: 30 })
  })

  it('gives silence to a video without sound, and no sound when none has any', () => {
    const withSound = parseProbe(canon)!
    const silent: VideoInfo = { ...withSound, hasAudio: false }
    const args = encodeArgs(['a', 'b'], [withSound, silent], 'o')
    expect(filter(args)).toContain('anullsrc=r=48000:cl=stereo,atrim=0:16.133')
    expect(filter(args)).toContain('concat=n=2:v=1:a=1')
    expect(filter(encodeArgs(['a', 'b'], [silent, silent], 'o'))).not.toMatch(/anullsrc|\[a\]/)
    // One video: its own rhythm.
    expect(filter(encodeArgs(['a'], [withSound], 'o'))).not.toContain('fps=')
  })
})
