import { beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory Vercel Blob store (with the folded listing of the statistics).
const store = new Map<string, string>()
vi.mock('@vercel/blob', () => ({
  put: async (pathname: string, body: string) => void store.set(pathname, body),
  get: async (pathname: string) =>
    store.has(pathname) ? { statusCode: 200, stream: new Response(store.get(pathname)).body } : null,
  del: async (paths: string[]) => paths.forEach((p) => store.delete(p)),
  list: async ({ prefix, mode }: { prefix: string; mode?: string }) => {
    const keys = [...store.keys()].filter((k) => k.startsWith(prefix))
    if (mode === 'folded') {
      const folders = new Set<string>()
      for (const k of keys) {
        const rest = k.slice(prefix.length)
        if (rest.includes('/')) folders.add(prefix + rest.split('/')[0] + '/')
      }
      return { blobs: [], folders: [...folders], hasMore: false }
    }
    return { blobs: keys.map((pathname) => ({ pathname })), hasMore: false }
  },
}))

vi.stubEnv('MYMEDIA_ADMINS', 'boss@gmail.com')
const FREE = '94880969749-8nu1dudc5hufa138k1hhviakr2fv0emb.apps.googleusercontent.com'
// Token "<name>.x" → <name>@gmail.com through MyMedia Free.
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('https://oauth2.googleapis.com/tokeninfo'))
    return Response.json({ aud: FREE, scope: 'https://www.googleapis.com/auth/drive.file', expires_in: '3000' })
  const token = String((init?.headers as Record<string, string>).Authorization).split(' ')[1]
  return Response.json({ user: { emailAddress: `${token.split('.')[0]}@gmail.com` } })
})

const { GET, POST } = await import('../api/models')

const post = (action: string, body: unknown, token?: string) =>
  POST(
    new Request(`https://x/api/models?action=${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  )
const stats = async (token: string, days = 7) => GET(new Request(`https://x/api/models?action=stats&days=${days}`, { headers: { Authorization: `Bearer ${token}` } }))

const V1 = 'a'.repeat(32)
const V2 = 'b'.repeat(32)
const V3 = 'c'.repeat(32)

describe('statistics', () => {
  beforeEach(() => {
    store.clear()
    vi.useRealTimers()
  })

  it('counts the time of each account and the visitors who did not continue', async () => {
    // Three visitors: one signs in, one refuses at Google, one only opens the site.
    for (const step of ['open', 'click', 'signed']) expect((await post('visit', { v: V1, step, device: 'computer', lang: 'fr', new: step === 'open' }, step === 'signed' ? 'alice.x' : undefined)).status).toBe(200)
    for (const step of ['open', 'click', 'refused']) await post('visit', { v: V2, step, device: 'iphone', lang: 'he' })
    await post('visit', { v: V3, step: 'open', device: 'android', lang: 'he', new: true })

    // Alice: a first ping (0 s), then 10 minutes.
    await post('ping', { s: 0, v: V1, fv: Date.now() - 60_000, device: 'computer', version: '1.0.168', lang: 'fr' }, 'alice.x')
    await post('ping', { s: 600, v: V1, device: 'computer', version: '1.0.168', lang: 'fr' }, 'alice.x')
    // Bob: 30 minutes on his phone.
    await post('ping', { s: 1800, device: 'android', version: '1.0.168', lang: 'he' }, 'bob.x')

    const r = await stats('boss.x')
    expect(r.status).toBe(200)
    const s = (await r.json()) as {
      accounts: { email: string; seconds: number; sessions: number; daysActive: number; pro: string; firstVisit: string | null; devices: string[] }[]
      funnel: Record<string, number>
      byDevice: Record<string, Record<string, number>>
      daily: { visitors: number; notContinued: number; accounts: number; seconds: number }[]
    }
    expect(s.accounts.map((a) => [a.email, a.seconds, a.sessions, a.daysActive, a.pro])).toEqual([
      ['bob@gmail.com', 1800, 1, 1, 'free'],
      ['alice@gmail.com', 600, 1, 1, 'free'],
    ])
    expect(s.accounts[1].firstVisit).not.toBeNull()
    expect(s.funnel).toEqual({ visitors: 3, newVisitors: 2, clicked: 2, refused: 1, signed: 1, notContinued: 2 })
    expect(s.byDevice.iphone).toMatchObject({ visitors: 1, refused: 1, notContinued: 1 })
    expect(s.daily).toHaveLength(1)
    expect(s.daily[0]).toMatchObject({ visitors: 3, notContinued: 2, accounts: 2, seconds: 2400 })
    // The visitor's file holds only a hash of the account, never its address.
    expect([...store.keys()].filter((k) => k.startsWith('stats/v/')).join(' ')).not.toContain('alice')
  })

  it('starts a new session after 15 minutes without use', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-19T08:00:00Z'))
    await post('ping', { s: 0 }, 'alice.x')
    vi.setSystemTime(new Date('2026-12-19T08:10:00Z'))
    await post('ping', { s: 600 }, 'alice.x')
    // An hour later, 5 minutes used: 55 minutes without use before them.
    vi.setSystemTime(new Date('2026-12-19T09:10:00Z'))
    await post('ping', { s: 300 }, 'alice.x')
    const s = (await (await stats('boss.x', 1)).json()) as { accounts: { seconds: number; sessions: number }[] }
    expect(s.accounts[0]).toMatchObject({ seconds: 900, sessions: 2 })
  })

  it('is only for the admins, and refuses bad visits', async () => {
    expect((await stats('alice.x')).status).toBe(403)
    expect((await post('visit', { v: 'not-a-visitor', step: 'open' })).status).toBe(400)
    expect((await post('visit', { v: V1, step: 'hack' })).status).toBe(400)
    expect((await post('ping', { s: 10 })).status).toBe(401)
  })

  it('deletes what is older than 12 months', async () => {
    store.set('stats/a/2020-01/x.json', '{}')
    store.set('stats/v/2020-01/2020-01-02~' + V1 + '~open~computer~fr', '1')
    await stats('boss.x', 0)
    expect([...store.keys()].some((k) => k.includes('2020-01'))).toBe(false)
  })
})
