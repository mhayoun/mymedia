// MyMedia's only server: the shop of classification models, and MyMedia Pro.
//
// Payment: the buyer pays MyMedia's PayPal account; MyMedia keeps its
// commission (MYMEDIA_FEE %) and pays the rest to the seller's PayPal account
// by hand, from the list of sales owed (admins: MYMEDIA_ADMINS).
//
// A seller publishes the fingerprints of the photos of one category (album
// names + vectors, never the photos). A buyer gets a licence bound to their
// Google account, then downloads the model into their own Drive. Their
// MyMedia asks here whether the licence is valid before using it, so a model
// copied to another account is refused.
//
// Store (Vercel Blob, private):
//   models/<id>/info.json      what the shop shows (+ the seller's account)
//   models/<id>/data.json      album names, labels, vectors
//   licences/<id>/<hash>.json  one per buyer account
//   orders/<paypal order>.json PayPal orders started, until paid
//   sales/<seller hash>/<paypal order>.json  one per sale: price, commission, seller's share, paid out
//   pro/<hash>.json            one per Pro account: until when, the purchases
//   full/<hash>.json           one per account that gave the full Drive access (the Pro door), with its Google project
//   stats/…                    usage statistics (see "Statistics" below)
//
//   GET    /api/models                      shop
//   POST   /api/models                      publish (body: PublishBody)
//   DELETE /api/models?id=                  withdraw (seller only)
//   POST   /api/models?action=buy&id=       get a licence: free, or a PayPal order to approve
//   POST   /api/models?action=capture&id=&order=  after PayPal: take the payment, give the licence
//   GET    /api/models?action=data&id=      the model (seller or licence)
//   GET    /api/models?action=licence&id=   is this account's licence valid
//   GET    /api/models?action=sales         the seller's sales: owed and paid out
//   GET    /api/models?action=payouts       admins: what is owed to each seller
//   POST   /api/models?action=payout        admins: these sales are paid out (body: { orders })
//   GET    /api/models?action=pro           this account's Pro, the plans, and whether it uses the full Drive access
//   POST   /api/models?action=buyPro&plan=  a PayPal order for Pro (year or life) to approve
//   POST   /api/models?action=capturePro&order=  after PayPal: take the payment, give Pro
//   POST   /api/models?action=ping / visit, GET ?action=stats  usage statistics (see "Statistics" below)

import { del, get, list, put } from '@vercel/blob'
import { createHash, randomUUID } from 'node:crypto'

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? '246067015646-63ga5nqjgihi3sd8mmb3ch0urb0i1q5m.apps.googleusercontent.com'
// The Android app's tokens come from its own Google client (comma-separated if several).
const ANDROID_CLIENT_IDS = process.env.GOOGLE_ANDROID_CLIENT_ID ?? '246067015646-hcjsb25dpcm6d0ukdlts48f0irfq5ivb.apps.googleusercontent.com'
// MyMedia has two doors (two Google projects): the full Drive access (CLIENT_ID and Android, 100 accounts
// until Google's review) and MyMedia Free (only the files MyMedia made, no limit).
const FREE_CLIENT_ID = process.env.GOOGLE_FREE_CLIENT_ID ?? '94880969749-8nu1dudc5hufa138k1hhviakr2fv0emb.apps.googleusercontent.com'
// MyMedia Pro: a third Google project with the full Drive access, for the accounts that move from Free to Pro
// (a fresh 100 accounts until Google's review). Unset: everybody keeps the "MyMedia" project, as before.
const PRO_CLIENT_ID = (process.env.GOOGLE_PRO_CLIENT_ID ?? '').trim()
const MYMEDIA_CLIENT_IDS = [CLIENT_ID, ...ANDROID_CLIENT_IDS.split(',').map((s) => s.trim())].filter(Boolean)
const FULL_CLIENT_IDS = [...MYMEDIA_CLIENT_IDS, PRO_CLIENT_ID].filter(Boolean)
/** Accounts sent from the "MyMedia" project to MyMedia Pro (they reconnect once; never back). */
const MOVE_TO_PRO = (process.env.MYMEDIA_MOVE_TO_PRO ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
/** Accounts that always keep the "MyMedia" project (never MyMedia Pro, even moved there before: brought back). */
const KEEP_MYMEDIA = (process.env.MYMEDIA_KEEP_MYMEDIA ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
const CLIENT_IDS = [...FULL_CLIENT_IDS, FREE_CLIENT_ID].filter(Boolean)
const FULL_SCOPE = 'https://www.googleapis.com/auth/drive'
/**
 * Accounts that used the full access before the free door existed (hash of the address, see `hashOf`):
 * their files were made by the full door's project, the free door would not see them.
 */
const FULL_BEFORE_FREE = new Set([
  'b83441b9aa774193b35dfdee0509ba72',
  'a4b4f6e414f4ad2b7cb482fb22de9e79',
  '5a3df48d3345730111b291684eaf0f59',
  '6336b4d1c79543cbd7cb83982f05a358',
  'e3fa4c707988d1b6ec2ac1f49afa2cd1',
  '9422ae081e5d1e2672f3ce02e073268a',
  'edd3e8d98e95b194e69a334cca27df17',
  '2f220f2cc94e727fea0f4bc409ef3408',
  '2c0f38be9e2f7edee52cfc87362f02ae',
  '2ae8fb235566b2691b577ea2bcfd8724',
  '383f29a68b7b63900b55b30cd91972c1',
  '0f35163502b4d9e574987cbafb38d392',
  'bf861f81973e523dd18c95e8428af524',
  '1dadc0f84964c71c8a9e58f0a4e6fafd',
  '979fdd71ae06019bed3a747653190de2',
  '0e605d66d272edb4c2f5bead29f8bb07',
  'aa0b4a2e9d64ece966b410ddd7e9c3c6',
  'e68b47dc93956135b3b3dfa18dfb6fde',
  'aaf6defaeae2ed6e78bd222dd2d5ba7c',
])
/** The Android app's page is served from this address inside the phone. */
const APP_ORIGIN = 'https://localhost'
// Without PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET, every model is free (test).
const PAYPAL_ID = (process.env.PAYPAL_CLIENT_ID ?? '').trim()
const PAYPAL_SECRET = (process.env.PAYPAL_CLIENT_SECRET ?? '').trim()
// Keys from developer.paypal.com's Sandbox tab, unless PAYPAL_ENV=live (Live tab).
const PAYPAL_API = process.env.PAYPAL_ENV?.trim() === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com'
const paymentsLive = () => !!(PAYPAL_ID && PAYPAL_SECRET)
/** Paid with test money: no PayPal (everything free) or PayPal's sandbox. */
const testMoney = () => !paymentsLive() || PAYPAL_API.includes('sandbox')
/** MyMedia's commission, in % of the price. */
const FEE = Math.min(Math.max(Number(process.env.MYMEDIA_FEE ?? 15) || 0, 0), 100)
const ADMINS = (process.env.MYMEDIA_ADMINS ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
/** Accounts given Pro without paying. */
const PRO_ACCOUNTS = (process.env.MYMEDIA_PRO ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
// Vercel takes 4.5 MB a request or a response: fingerprints are sent as bytes
// (see `pack`), 5,400 of them ≈ 4.35 MB with the album names, labels and file hashes.
const MAX_EXAMPLES = 5400
const DIM = 768

interface ModelInfo {
  id: string
  name: string
  description: string
  category: string
  seller: string
  sellerEmail: string
  /** The PayPal account the seller's share is sent to. */
  sellerPaypal?: string
  price: number
  currency: string
  albums: number
  examples: number
  model: string
  createdAt: string
}

interface ModelData {
  model: string
  dim: number
  /** Album names, under the category. */
  albums: string[]
  /** For each vector, its index in `albums`. */
  labels: number[]
  /** Int8 vectors, `dim` bytes each, base64. */
  vecs: string
  /** For each vector, the start (12 hex) of the md5s of its photo's file. Missing in older models. */
  hashes?: string[][]
}

interface PublishBody extends ModelData {
  name: string
  description?: string
  category: string
  seller: string
  paypal?: string
  price: number
  currency?: string
}

interface Order {
  model: string
  email: string
  amount: string
  currency: string
}

interface Sale {
  order: string
  model: string
  modelName: string
  seller: string
  sellerEmail: string
  sellerPaypal: string
  at: string
  price: number
  currency: string
  /** MyMedia's commission. */
  fee: number
  /** What the seller is owed. */
  share: number
  /** When MyMedia sent the share to the seller. */
  paidOut: string | null
  /** Paid in PayPal's sandbox (test money). Missing in older sales. */
  test?: boolean
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Binary body (application/octet-stream): 4 bytes (big-endian length of the
 * JSON), the JSON, then the fingerprints as raw bytes (base64 would take a
 * third more).
 */
function pack(head: unknown, bytes: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(head))
  const out = new Uint8Array(4 + text.length + bytes.length)
  new DataView(out.buffer).setUint32(0, text.length)
  out.set(text, 4)
  out.set(bytes, 4 + text.length)
  return out
}

function unpack<T>(buf: Uint8Array): { head: T; bytes: Uint8Array } {
  if (buf.length < 4) throw new HttpError(400, 'bad data')
  const n = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(0)
  if (4 + n > buf.length) throw new HttpError(400, 'bad data')
  return { head: JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n))) as T, bytes: buf.subarray(4 + n) }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

// ---- Who is asking -----------------------------------------------------------

/** The Google project that gives the full Drive access: the first one ("MyMedia") or MyMedia Pro. */
type FullProject = 'mymedia' | 'pro'

interface Caller {
  email: string
  /** The token came through the full door with the whole Drive. */
  fullToken: boolean
  /** The Google project of a full token. */
  project: FullProject | null
  until: number
}

const known = new Map<string, Caller>()

/** The Google account of the request: a MyMedia access token, checked with Google. */
async function account(req: Request): Promise<string> {
  return (await caller(req)).email
}

async function caller(req: Request): Promise<Caller> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) throw new HttpError(401, 'sign in')
  const hit = known.get(token)
  if (hit && hit.until > Date.now()) return hit
  // In the body, not the address: a token in a URL can end up in logs.
  const info = await fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'POST', body: new URLSearchParams({ access_token: token }) })
  if (!info.ok) throw new HttpError(401, 'invalid token')
  const t = (await info.json()) as { aud?: string; azp?: string; expires_in?: string; scope?: string }
  if (!CLIENT_IDS.includes(t.aud ?? '') && !CLIENT_IDS.includes(t.azp ?? '')) throw new HttpError(401, 'token of another app')
  const fullToken = (FULL_CLIENT_IDS.includes(t.aud ?? '') || FULL_CLIENT_IDS.includes(t.azp ?? '')) && (t.scope ?? '').split(' ').includes(FULL_SCOPE)
  const project: FullProject | null = !fullToken ? null : PRO_CLIENT_ID && (t.aud === PRO_CLIENT_ID || t.azp === PRO_CLIENT_ID) ? 'pro' : 'mymedia'
  const about = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!about.ok) throw new HttpError(401, 'account unknown')
  const email = ((await about.json()) as { user?: { emailAddress?: string } }).user?.emailAddress?.toLowerCase()
  if (!email) throw new HttpError(401, 'account unknown')
  const c = { email, fullToken, project, until: Date.now() + Math.min(Number(t.expires_in ?? 600), 600) * 1000 }
  // Tokens past their time are forgotten (the function's memory stays small).
  for (const [k, v] of known) if (v.until <= Date.now()) known.delete(k)
  known.set(token, c)
  return c
}

async function optionalAccount(req: Request): Promise<string | null> {
  try {
    return await account(req)
  } catch {
    return null
  }
}

// ---- Store -------------------------------------------------------------------

async function readJson<T>(pathname: string): Promise<T | null> {
  const r = await get(pathname, { access: 'private', useCache: false })
  if (!r || r.statusCode !== 200) return null
  return (await new Response(r.stream).json()) as T
}

function writeJson(pathname: string, body: unknown) {
  return put(pathname, JSON.stringify(body), { access: 'private', contentType: 'application/json', allowOverwrite: true, addRandomSuffix: false })
}

const hashOf = (email: string) => createHash('sha256').update(email).digest('hex').slice(0, 32)
const licencePath = (id: string, email: string) => `licences/${id}/${hashOf(email)}.json`
const cents = (n: number) => Math.round(n * 100) / 100
const validId = (id: string | null): string => {
  if (!id || !/^[a-z0-9-]{8,64}$/.test(id)) throw new HttpError(400, 'bad id')
  return id
}

async function info(id: string): Promise<ModelInfo> {
  const i = await readJson<ModelInfo>(`models/${id}/info.json`)
  if (!i) throw new HttpError(404, 'model not found')
  return i
}

async function hasLicence(i: ModelInfo, email: string): Promise<boolean> {
  return i.sellerEmail === email || !!(await readJson(licencePath(i.id, email)))
}

/** What the shop shows of a model (the seller's account stays private). */
function shown(i: ModelInfo, email: string | null, owned: boolean) {
  const { sellerEmail, sellerPaypal: _, ...rest } = i
  return { ...rest, mine: sellerEmail === email, owned, paymentsLive: paymentsLive() }
}

function giveLicence(i: ModelInfo, email: string, paid: number, order?: string) {
  return writeJson(licencePath(i.id, email), { model: i.id, email, at: new Date().toISOString(), price: i.price, currency: i.currency, paid, order, test: testMoney() })
}

// ---- PayPal ------------------------------------------------------------------

let paypalToken: { token: string; until: number } | null = null

async function paypal<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  if (!paypalToken || paypalToken.until < Date.now()) {
    const r = await fetch(`${PAYPAL_API}/v1/oauth2/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${PAYPAL_ID}:${PAYPAL_SECRET}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    })
    if (!r.ok) {
      console.error(`PayPal sign-in ${r.status} at ${PAYPAL_API}: check PAYPAL_CLIENT_ID/SECRET and PAYPAL_ENV`)
      throw new HttpError(502, 'payment unavailable (PayPal refused the shop\'s keys)')
    }
    const t = (await r.json()) as { access_token: string; expires_in: number }
    paypalToken = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 }
  }
  const r = await fetch(`${PAYPAL_API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${paypalToken.token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: r.status, body: (await r.json().catch(() => ({}))) as T }
}

interface PaypalOrder {
  id?: string
  status?: string
  links?: { rel: string; href: string }[]
  purchase_units?: {
    reference_id?: string
    payments?: { captures?: { status?: string; amount?: { value?: string; currency_code?: string } }[] }
  }[]
}

const amountOf = (price: number) => price.toFixed(2)

// ---- Actions -----------------------------------------------------------------

async function shop(req: Request) {
  const email = await optionalAccount(req)
  const out = []
  let cursor: string | undefined
  do {
    const page = await list({ prefix: 'models/', cursor })
    for (const b of page.blobs) {
      if (!b.pathname.endsWith('/info.json')) continue
      const i = await readJson<ModelInfo>(b.pathname)
      if (i) out.push(shown(i, email, email ? await hasLicence(i, email) : false))
    }
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return json({ models: out, paymentsLive: paymentsLive(), fee: FEE, admin: !!email && ADMINS.includes(email) })
}

async function publish(req: Request) {
  const email = await account(req)
  let b: PublishBody
  let bytes: Buffer
  if (req.headers.get('Content-Type')?.startsWith('application/octet-stream')) {
    const { head, bytes: raw } = unpack<PublishBody>(new Uint8Array(await req.arrayBuffer()))
    b = head
    bytes = Buffer.from(raw)
  } else {
    // Older MyMedia: JSON, fingerprints in base64.
    b = (await req.json()) as PublishBody
    bytes = Buffer.from(typeof b.vecs === 'string' ? b.vecs : '', 'base64')
  }
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const name = text(b.name, 80)
  const category = text(b.category, 80)
  const seller = text(b.seller, 80)
  if (!name || !category || !seller) throw new HttpError(400, 'name, category and seller are required')
  const price = Number(b.price)
  if (!Number.isFinite(price) || price < 0 || price > 10000) throw new HttpError(400, 'bad price')
  const sellerPaypal = text(b.paypal, 120).toLowerCase()
  if (sellerPaypal && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sellerPaypal)) throw new HttpError(400, 'bad paypal')
  if (price > 0 && !sellerPaypal) throw new HttpError(400, 'paypal required')
  if (b.dim !== DIM || typeof b.model !== 'string') throw new HttpError(400, 'bad model')
  const albums = Array.isArray(b.albums) ? b.albums.map((a) => text(a, 120)) : []
  const labels = Array.isArray(b.labels) ? b.labels : []
  if (!albums.length || !labels.length || labels.length > MAX_EXAMPLES || bytes.length !== labels.length * DIM) throw new HttpError(400, 'bad data')
  if (labels.some((l) => !Number.isInteger(l) || l < 0 || l >= albums.length)) throw new HttpError(400, 'bad labels')

  const id = randomUUID()
  const hashes =
    Array.isArray(b.hashes) && b.hashes.length === labels.length
      ? b.hashes.map((h) => (Array.isArray(h) ? h.filter((x): x is string => typeof x === 'string' && /^[0-9a-f]{12}$/.test(x)).slice(0, 2) : []))
      : undefined
  const data: ModelData = { model: b.model, dim: DIM, albums, labels, vecs: bytes.toString('base64'), hashes }
  const i: ModelInfo = {
    id,
    name,
    description: text(b.description, 4000),
    category,
    seller,
    sellerEmail: email,
    sellerPaypal: sellerPaypal || undefined,
    price: Math.round(price * 100) / 100,
    currency: text(b.currency, 3).toUpperCase() || 'ILS',
    albums: new Set(labels).size,
    examples: labels.length,
    model: b.model,
    createdAt: new Date().toISOString(),
  }
  await writeJson(`models/${id}/data.json`, data)
  await writeJson(`models/${id}/info.json`, i)
  return json({ model: shown(i, email, true) })
}

async function withdraw(req: Request, id: string) {
  const email = await account(req)
  const i = await info(id)
  if (i.sellerEmail !== email) throw new HttpError(403, 'not your model')
  // Buyers keep what they downloaded; nobody new can get it.
  await del([`models/${id}/info.json`, `models/${id}/data.json`])
  return json({ ok: true })
}

async function buy(req: Request, id: string) {
  const email = await account(req)
  const i = await info(id)
  if (await hasLicence(i, email)) return json({ ok: true })
  if (!paymentsLive() || i.price <= 0) {
    await giveLicence(i, email, 0)
    return json({ ok: true })
  }
  if (!i.sellerPaypal) throw new HttpError(409, 'seller has no paypal')
  // Paid to MyMedia (the PayPal app's account). The buyer approves on PayPal's page, which sends them back to MyMedia.
  const back = `${new URL(req.url).origin}/?paypal=1&model=${id}`
  const amount = amountOf(i.price)
  const r = await paypal<PaypalOrder>('POST', '/v2/checkout/orders', {
    intent: 'CAPTURE',
    purchase_units: [
      {
        reference_id: id,
        description: `MyMedia: ${i.name}`.slice(0, 127),
        amount: { currency_code: i.currency, value: amount },
      },
    ],
    payment_source: {
      paypal: {
        experience_context: { brand_name: 'MyMedia', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', return_url: back, cancel_url: `${back}&cancel=1` },
      },
    },
  })
  const approve = r.body.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href
  if (r.status >= 300 || !r.body.id || !approve) {
    console.error('[paypal] order', r.status, JSON.stringify(r.body))
    throw new HttpError(502, 'paypal refused the order')
  }
  const order: Order = { model: id, email, amount, currency: i.currency }
  await writeJson(`orders/${r.body.id}.json`, order)
  return json({ ok: false, approve, order: r.body.id })
}

async function capture(req: Request, id: string, orderId: string | null) {
  const email = await account(req)
  if (!orderId || !/^[A-Z0-9]{5,40}$/.test(orderId)) throw new HttpError(400, 'bad order')
  const i = await info(id)
  if (await hasLicence(i, email)) return json({ ok: true })
  const order = await readJson<Order>(`orders/${orderId}.json`)
  if (!order || order.model !== id || order.email !== email) throw new HttpError(404, 'order not found')
  let r = await paypal<PaypalOrder & { details?: { issue?: string }[] }>('POST', `/v2/checkout/orders/${orderId}/capture`)
  // Captured already (the page was reloaded): read the order.
  if (r.status === 422 && r.body.details?.some((d) => d.issue === 'ORDER_ALREADY_CAPTURED')) r = await paypal<PaypalOrder>('GET', `/v2/checkout/orders/${orderId}`)
  const unit = r.body.purchase_units?.[0]
  const paid = unit?.payments?.captures?.find((c) => c.status === 'COMPLETED')
  if (r.status >= 300 || r.body.status !== 'COMPLETED' || unit?.reference_id !== id || !paid) {
    console.error('[paypal] capture', r.status, JSON.stringify(r.body))
    throw new HttpError(402, 'not paid')
  }
  if (paid.amount?.value !== order.amount || paid.amount?.currency_code !== order.currency) throw new HttpError(402, 'wrong amount')
  const price = Number(order.amount)
  const fee = cents((price * FEE) / 100)
  const sale: Sale = {
    order: orderId,
    model: id,
    modelName: i.name,
    seller: i.seller,
    sellerEmail: i.sellerEmail,
    sellerPaypal: i.sellerPaypal ?? '',
    at: new Date().toISOString(),
    price,
    currency: order.currency,
    fee,
    share: cents(price - fee),
    paidOut: null,
    test: testMoney(),
  }
  await writeJson(`sales/${hashOf(i.sellerEmail)}/${orderId}.json`, sale)
  await giveLicence(i, email, price, orderId)
  await del([`orders/${orderId}.json`])
  return json({ ok: true })
}

async function download(req: Request, id: string) {
  const email = await account(req)
  const i = await info(id)
  if (!(await hasLicence(i, email))) throw new HttpError(403, 'no licence')
  const data = await readJson<ModelData>(`models/${id}/data.json`)
  if (!data) throw new HttpError(404, 'model not found')
  const { sellerEmail: _, ...pub } = i
  if (new URL(req.url).searchParams.get('format') === 'bin') {
    const { vecs, ...rest } = data
    return new Response(pack({ info: pub, buyer: email, data: rest }, Buffer.from(vecs, 'base64')) as BodyInit, {
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
    })
  }
  return json({ info: pub, buyer: email, data })
}

async function licence(req: Request, id: string) {
  const email = await account(req)
  const i = await readJson<ModelInfo>(`models/${id}/info.json`)
  // A withdrawn model: buyers keep using what they have, if they had a licence.
  const ok = i ? await hasLicence(i, email) : !!(await readJson(licencePath(id, email)))
  return json({ ok, email })
}

async function salesUnder(prefix: string): Promise<{ pathname: string; sale: Sale }[]> {
  const out: { pathname: string; sale: Sale }[] = []
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor })
    for (const b of page.blobs) {
      const sale = await readJson<Sale>(b.pathname)
      if (sale) out.push({ pathname: b.pathname, sale })
    }
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return out
}

/** Sums by currency. */
function totals(sales: Sale[], pick: (s: Sale) => number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of sales) out[s.currency] = cents((out[s.currency] ?? 0) + pick(s))
  return out
}

/** Once payments are real, a sale paid in test money (or older than that mark, all of them tests) owes nothing. */
const countsAsMoney = (s: Sale) => testMoney() || s.test === false

async function sales(req: Request) {
  const email = await account(req)
  const all = (await salesUnder(`sales/${hashOf(email)}/`)).map((x) => x.sale)
  return json({
    count: all.length,
    owed: totals(all.filter((s) => !s.paidOut && countsAsMoney(s)), (s) => s.share),
    paidOut: totals(all.filter((s) => s.paidOut && countsAsMoney(s)), (s) => s.share),
    fee: FEE,
    // Each sale, newest first (never who bought it).
    list: all
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((s) => ({ order: s.order, at: s.at, model: s.modelName, price: s.price, currency: s.currency, fee: s.fee, share: s.share, paidOut: s.paidOut, test: !!s.test })),
  })
}

async function admin(req: Request): Promise<string> {
  const email = await account(req)
  if (!ADMINS.includes(email)) throw new HttpError(403, 'admins only')
  return email
}

async function payouts(req: Request) {
  await admin(req)
  const owed = new Map<string, { seller: string; sellerEmail: string; paypal: string; currency: string; amount: number; fees: number; orders: string[]; oldest: string }>()
  for (const { sale: s } of await salesUnder('sales/')) {
    if (s.paidOut || !countsAsMoney(s)) continue
    const key = `${s.sellerEmail}\n${s.currency}`
    const row = owed.get(key) ?? { seller: s.seller, sellerEmail: s.sellerEmail, paypal: s.sellerPaypal, currency: s.currency, amount: 0, fees: 0, orders: [], oldest: s.at }
    row.amount = cents(row.amount + s.share)
    row.fees = cents(row.fees + s.fee)
    row.orders.push(s.order)
    if (s.at < row.oldest) row.oldest = s.at
    owed.set(key, row)
  }
  return json({ payouts: [...owed.values()].sort((a, b) => b.amount - a.amount) })
}

async function payout(req: Request) {
  await admin(req)
  const b = (await req.json().catch(() => ({}))) as { orders?: unknown }
  const orders = new Set(Array.isArray(b.orders) ? b.orders.filter((o): o is string => typeof o === 'string') : [])
  if (!orders.size) throw new HttpError(400, 'no orders')
  const at = new Date().toISOString()
  let marked = 0
  for (const { pathname, sale } of await salesUnder('sales/')) {
    if (sale.paidOut || !orders.has(sale.order)) continue
    await writeJson(pathname, { ...sale, paidOut: at })
    marked++
  }
  return json({ ok: true, marked })
}

// ---- MyMedia Pro -------------------------------------------------------------
// Bought on the web site only (an Android app must sell through Google Play).

const PRO_CURRENCY = 'ILS'
const PRO_PLANS = { year: { price: 60, days: 365 }, life: { price: 120, days: 0 } } as const
type ProPlan = keyof typeof PRO_PLANS

interface ProRecord {
  email: string
  life: boolean
  /** End of the paid years (ISO), if any. */
  until: string | null
  purchases: { order: string; plan: ProPlan; price: number; currency: string; at: string; test: boolean }[]
}

const proPath = (email: string) => `pro/${hashOf(email)}.json`
const proActive = (r: ProRecord | null) => !!r && (r.life || (!!r.until && r.until > new Date().toISOString()))
const validPlan = (plan: string | null): ProPlan => {
  if (plan !== 'year' && plan !== 'life') throw new HttpError(400, 'bad plan')
  return plan
}

function proStatus(r: ProRecord | null, offered = false) {
  return {
    pro: offered || proActive(r),
    life: offered || !!r?.life,
    offered,
    until: r?.until ?? null,
    plans: (Object.keys(PRO_PLANS) as ProPlan[]).map((id) => ({ id, price: PRO_PLANS[id].price, currency: PRO_CURRENCY })),
    paymentsLive: paymentsLive(),
    test: testMoney(),
  }
}

const fullPath = (email: string) => `full/${hashOf(email)}.json`

interface FullRecord {
  since: string
  /** Missing in records written before MyMedia Pro existed: the "MyMedia" project. */
  project?: FullProject
}

/**
 * Whether the account uses the full door, and through which Google project. Once it has, never the free
 * door again: its library may hold files the free door does not see. The first full token of an account
 * is written down; a first token of MyMedia Pro too (a move from "MyMedia" is never undone).
 *
 * The project: "MyMedia" for the accounts that already used it (testers, older records), MyMedia Pro for
 * the others and for those in MYMEDIA_MOVE_TO_PRO; "MyMedia" for all while GOOGLE_PRO_CLIENT_ID is unset.
 */
async function fullDoor(c: Caller): Promise<{ full: boolean; fullProject: FullProject }> {
  let rec = await readJson<FullRecord>(fullPath(c.email))
  const keep = KEEP_MYMEDIA.includes(c.email)
  if (keep && rec?.project === 'pro') {
    // Brought back to "MyMedia" (its next connection goes through it again).
    rec = { since: rec.since, project: 'mymedia' }
    await writeJson(fullPath(c.email), rec)
  } else if (c.fullToken && !keep && (!rec || (c.project === 'pro' && rec.project !== 'pro'))) {
    rec = { since: rec?.since ?? new Date().toISOString(), project: c.project ?? 'mymedia' }
    await writeJson(fullPath(c.email), rec)
  } else if (c.fullToken && keep && !rec) {
    rec = { since: new Date().toISOString(), project: 'mymedia' }
    await writeJson(fullPath(c.email), rec)
  }
  const full = !!rec || FULL_BEFORE_FREE.has(hashOf(c.email))
  let fullProject: FullProject = 'pro'
  if (!PRO_CLIENT_ID || keep) fullProject = 'mymedia'
  else if (rec?.project === 'pro' || MOVE_TO_PRO.includes(c.email)) fullProject = 'pro'
  else if (full) fullProject = 'mymedia'
  return { full, fullProject }
}

async function pro(req: Request) {
  const c = await caller(req)
  const email = c.email
  const [r, door] = await Promise.all([readJson<ProRecord>(proPath(email)), fullDoor(c)])
  return json({ ...proStatus(r, PRO_ACCOUNTS.includes(email)), ...door })
}

/** `price`: what was paid (an order opened before a change of price keeps its own). */
async function givePro(email: string, plan: ProPlan, order: string, price: number = PRO_PLANS[plan].price) {
  const r = (await readJson<ProRecord>(proPath(email))) ?? { email, life: false, until: null, purchases: [] }
  if (r.purchases.some((p) => p.order === order)) return r
  if (plan === 'life') r.life = true
  else {
    // A year more, from the end of the current one if it is still running.
    const now = new Date().toISOString()
    const from = new Date(r.until && r.until > now ? r.until : now)
    r.until = new Date(from.getTime() + PRO_PLANS.year.days * 86400_000).toISOString()
  }
  r.purchases.push({ order, plan, price, currency: PRO_CURRENCY, at: new Date().toISOString(), test: testMoney() })
  await writeJson(proPath(email), r)
  return r
}

async function buyPro(req: Request, plan: ProPlan) {
  if (req.headers.get('origin') === APP_ORIGIN) throw new HttpError(403, 'not in the android app')
  const c = await caller(req)
  const email = c.email
  // With the door, as ?action=pro: the app must not lose which project gives this account the full access.
  const [r, door] = await Promise.all([readJson<ProRecord>(proPath(email)), fullDoor(c)])
  if (PRO_ACCOUNTS.includes(email)) return json({ ok: true, ...proStatus(r, true), ...door })
  if (r?.life) return json({ ok: true, ...proStatus(r), ...door })
  if (!paymentsLive()) return json({ ok: true, ...proStatus(await givePro(email, plan, `free-${randomUUID()}`)), ...door })
  const back = `${new URL(req.url).origin}/?paypal=1&pro=${plan}`
  const amount = amountOf(PRO_PLANS[plan].price)
  const o = await paypal<PaypalOrder>('POST', '/v2/checkout/orders', {
    intent: 'CAPTURE',
    purchase_units: [{ reference_id: `pro-${plan}`, description: plan === 'life' ? 'MyMedia Pro (for life)' : 'MyMedia Pro (1 year)', amount: { currency_code: PRO_CURRENCY, value: amount } }],
    payment_source: {
      paypal: {
        experience_context: { brand_name: 'MyMedia', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', return_url: back, cancel_url: `${back}&cancel=1` },
      },
    },
  })
  const approve = o.body.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href
  if (o.status >= 300 || !o.body.id || !approve) {
    console.error('[paypal] pro order', o.status, JSON.stringify(o.body))
    throw new HttpError(502, 'paypal refused the order')
  }
  const order: Order = { model: `pro:${plan}`, email, amount, currency: PRO_CURRENCY }
  await writeJson(`orders/${o.body.id}.json`, order)
  return json({ ok: false, approve, order: o.body.id })
}

async function capturePro(req: Request, orderId: string | null) {
  const c = await caller(req)
  const email = c.email
  if (!orderId || !/^[A-Z0-9]{5,40}$/.test(orderId)) throw new HttpError(400, 'bad order')
  const [done, door] = await Promise.all([readJson<ProRecord>(proPath(email)), fullDoor(c)])
  if (done?.purchases.some((p) => p.order === orderId)) return json({ ok: true, ...proStatus(done), ...door })
  const order = await readJson<Order>(`orders/${orderId}.json`)
  if (!order || !order.model.startsWith('pro:') || order.email !== email) throw new HttpError(404, 'order not found')
  const plan = validPlan(order.model.slice(4))
  let r = await paypal<PaypalOrder & { details?: { issue?: string }[] }>('POST', `/v2/checkout/orders/${orderId}/capture`)
  if (r.status === 422 && r.body.details?.some((d) => d.issue === 'ORDER_ALREADY_CAPTURED')) r = await paypal<PaypalOrder>('GET', `/v2/checkout/orders/${orderId}`)
  const unit = r.body.purchase_units?.[0]
  const paid = unit?.payments?.captures?.find((c) => c.status === 'COMPLETED')
  if (r.status >= 300 || r.body.status !== 'COMPLETED' || unit?.reference_id !== `pro-${plan}` || !paid) {
    console.error('[paypal] pro capture', r.status, JSON.stringify(r.body))
    throw new HttpError(402, 'not paid')
  }
  if (paid.amount?.value !== order.amount || paid.amount?.currency_code !== order.currency) throw new HttpError(402, 'wrong amount')
  const rec = await givePro(email, plan, orderId, Number(order.amount))
  await del([`orders/${orderId}.json`])
  return json({ ok: true, ...proStatus(rec), ...door })
}

// ---- Statistics (admins) ----------------------------------------------------
//
// Who uses MyMedia and how long (Google accounts), and the visitors who opened it without signing in.
//
//   stats/u/<hash>.json                  an account's first time in MyMedia (written once)
//   stats/a/<month>/<hash>.json          an account's time, day by day, in that month
//   stats/v/<month>/<day>~<visitor>~<step>~<device>~<lang>[~new][~<account hash>]
//                                        an anonymous visitor reached a step that day (an empty file:
//                                        everything is in its name, so the page only lists them)
// Kept 12 months.
//
//   POST /api/models?action=ping    signed in: { s: seconds used since the last ping, v, fv, device, version, lang }
//   POST /api/models?action=visit   anyone: { v, step, device, lang, new }
//   GET  /api/models?action=stats&days=1|7|30|0   admins: the figures (0: everything kept)

/** The days of the statistics are Israel's. */
const statsDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
/** More than this without any use between two pings: a new session. */
const SESSION_GAP_MS = 15 * 60 * 1000
const STATS_MONTHS = 12
const DEVICES = ['computer', 'android', 'iphone', 'app'] as const
type Device = (typeof DEVICES)[number]
const STEPS = ['open', 'click', 'refused', 'signed'] as const
type Step = (typeof STEPS)[number]

const validVisitor = (v: unknown): string | null => (typeof v === 'string' && /^[a-f0-9]{32}$/.test(v) ? v : null)
const validDevice = (d: unknown): Device => (DEVICES.includes(d as Device) ? (d as Device) : 'computer')
const validLang = (l: unknown): string => (typeof l === 'string' && /^[a-z]{2}$/.test(l) ? l : 'xx')

interface StatsDayUse {
  /** Seconds used. */
  s: number
  /** Sessions. */
  n: number
  first: string
  last: string
  devices: Device[]
}

interface AccountMonth {
  email: string
  /** First time in MyMedia (ISO). */
  since: string
  /** First visit of the site, before signing in (ISO), when known. */
  firstVisit?: string
  days: Record<string, StatsDayUse>
  version: string
  lang: string
  door: 'free' | FullProject
}

interface AccountFirst {
  email: string
  since: string
  firstVisit?: string
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const b = (await req.json().catch(() => null)) as unknown
  return b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
}

async function ping(req: Request) {
  const c = await caller(req)
  const b = await readBody(req)
  const s = Math.min(Math.max(Math.round(Number(b.s) || 0), 0), 30 * 60)
  const now = new Date()
  const iso = now.toISOString()
  const day = statsDay(now)
  const hash = hashOf(c.email)
  const path = `stats/a/${day.slice(0, 7)}/${hash}.json`
  let rec = await readJson<AccountMonth>(path)
  if (!rec) {
    // First ping of the month: the account's first time, from its own file (written on its very first ping).
    let first = await readJson<AccountFirst>(`stats/u/${hash}.json`)
    if (!first) {
      const fv = Number(b.fv)
      first = { email: c.email, since: iso, ...(fv > Date.parse('2026-01-01') && fv <= now.getTime() ? { firstVisit: new Date(fv).toISOString() } : {}) }
      await writeJson(`stats/u/${hash}.json`, first)
    }
    rec = { email: c.email, since: first.since, ...(first.firstVisit ? { firstVisit: first.firstVisit } : {}), days: {}, version: '', lang: '', door: 'free' }
  }
  const device = validDevice(b.device)
  const d = rec.days[day]
  if (!d) rec.days[day] = { s, n: 1, first: iso, last: iso, devices: [device] }
  else {
    // The time before this ping's use, since the last ping: long enough, it was a new session.
    if (now.getTime() - s * 1000 - Date.parse(d.last) > SESSION_GAP_MS) d.n++
    d.s += s
    d.last = iso
    if (!d.devices.includes(device)) d.devices.push(device)
  }
  rec.version = typeof b.version === 'string' ? b.version.slice(0, 20) : rec.version
  rec.lang = validLang(b.lang)
  rec.door = c.fullToken ? (c.project ?? 'mymedia') : 'free'
  await writeJson(path, rec)
  return json({ ok: true })
}

async function visit(req: Request) {
  const b = await readBody(req)
  const v = validVisitor(b.v)
  const step = b.step as Step
  if (!v || !STEPS.includes(step)) throw new HttpError(400, 'bad visit')
  // Signed in: the visitor is tied to the account (never its address, only its hash).
  const email = step === 'signed' ? await optionalAccount(req) : null
  const day = statsDay(new Date())
  const name = [day, v, step, validDevice(b.device), validLang(b.lang), ...(b.new === true ? ['new'] : []), ...(email ? [hashOf(email)] : [])].join('~')
  await put(`stats/v/${day.slice(0, 7)}/${name}`, '1', { access: 'private', contentType: 'text/plain', allowOverwrite: true, addRandomSuffix: false })
  return json({ ok: true })
}

async function listAll(prefix: string): Promise<string[]> {
  const out: string[] = []
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    for (const b of page.blobs) out.push(b.pathname)
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return out
}

/** The months kept under `prefix` ("2026-12"); older than 12 months are deleted. */
async function statsMonths(prefix: string, oldest: string): Promise<string[]> {
  const page = await list({ prefix, mode: 'folded' })
  const months = page.folders.map((f) => f.slice(prefix.length).replace(/\/$/, '')).filter((m) => /^\d{4}-\d{2}$/.test(m))
  for (const m of months.filter((m) => m < oldest)) {
    const old = await listAll(`${prefix}${m}/`)
    for (let i = 0; i < old.length; i += 500) await del(old.slice(i, i + 500))
  }
  return months.filter((m) => m >= oldest).sort()
}

async function inParallel<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i])
      }
    }),
  )
  return out
}

type ProKind = 'free' | 'year' | 'life' | 'offered'

interface StepCounts {
  visitors: number
  newVisitors: number
  clicked: number
  refused: number
  signed: number
  notContinued: number
}

const noSteps = (): StepCounts => ({ visitors: 0, newVisitors: 0, clicked: 0, refused: 0, signed: 0, notContinued: 0 })

async function stats(req: Request, days: number) {
  await admin(req)
  const now = new Date()
  const today = statsDay(now)
  const from = days > 0 ? statsDay(new Date(now.getTime() - (days - 1) * 86_400_000)) : '0000-00-00'
  const oldestKept = statsDay(new Date(now.getFullYear(), now.getMonth() - (STATS_MONTHS - 1), 15)).slice(0, 7)
  const inRange = (m: string) => m >= from.slice(0, 7) && m <= today.slice(0, 7)
  const [accountMonths, visitorMonths] = await Promise.all([statsMonths('stats/a/', oldestKept), statsMonths('stats/v/', oldestKept)])

  // Accounts: their months in the period, read, then only the days in the period.
  const accountPaths = (await Promise.all(accountMonths.filter(inRange).map((m) => listAll(`stats/a/${m}/`)))).flat()
  const months = await inParallel(accountPaths, 16, (p) => readJson<AccountMonth>(p))
  const byAccount = new Map<string, { email: string; since: string; firstVisit?: string; version: string; lang: string; door: string; latest: string; days: Record<string, StatsDayUse> }>()
  for (const [i, m] of months.entries()) {
    if (!m) continue
    const month = accountPaths[i].split('/')[2]
    const a = byAccount.get(m.email) ?? { email: m.email, since: m.since, firstVisit: m.firstVisit, version: m.version, lang: m.lang, door: m.door, latest: '', days: {} }
    if (month >= a.latest) Object.assign(a, { version: m.version, lang: m.lang, door: m.door, latest: month })
    for (const [day, d] of Object.entries(m.days)) if (day >= from && day <= today) a.days[day] = d
    byAccount.set(m.email, a)
  }
  const used = [...byAccount.values()].filter((a) => Object.keys(a.days).length)
  const pros = await inParallel(used, 16, (a) => readJson<ProRecord>(proPath(a.email)))
  const accounts = used.map((a, i) => {
    const r = pros[i]
    const pro: ProKind = PRO_ACCOUNTS.includes(a.email) ? 'offered' : !proActive(r) ? 'free' : r!.life ? 'life' : 'year'
    const list = Object.entries(a.days)
      .map(([day, d]) => ({ day, ...d }))
      .sort((x, y) => y.day.localeCompare(x.day))
    return {
      email: a.email,
      since: a.since,
      firstVisit: a.firstVisit ?? null,
      last: list.reduce((l, d) => (d.last > l ? d.last : l), ''),
      daysActive: list.length,
      seconds: list.reduce((s, d) => s + d.s, 0),
      sessions: list.reduce((s, d) => s + d.n, 0),
      devices: [...new Set(list.flatMap((d) => d.devices))],
      version: a.version,
      lang: a.lang,
      door: a.door,
      pro,
      proUntil: pro === 'year' ? (r?.until ?? null) : null,
      days: list,
    }
  })
  accounts.sort((x, y) => y.seconds - x.seconds)

  // Visitors: everything is in the names of their files.
  const visitorNames = (await Promise.all(visitorMonths.filter(inRange).map((m) => listAll(`stats/v/${m}/`)))).flat()
  const visitors = new Map<string, { device: Device; steps: Set<Step>; isNew: boolean; days: Set<string> }>()
  for (const p of visitorNames) {
    const [day, v, step, device, , ...rest] = p.split('/').pop()!.split('~')
    if (!day || day < from || day > today || !STEPS.includes(step as Step)) continue
    const x = visitors.get(v) ?? { device: validDevice(device), steps: new Set<Step>(), isNew: false, days: new Set<string>() }
    x.steps.add(step as Step)
    x.days.add(day)
    if (rest.includes('new')) x.isNew = true
    visitors.set(v, x)
  }
  const funnel = noSteps()
  const byDevice: Record<string, StepCounts> = {}
  for (const x of visitors.values()) {
    for (const c of [funnel, (byDevice[x.device] ??= noSteps())]) {
      c.visitors++
      if (x.isNew) c.newVisitors++
      if (x.steps.has('click')) c.clicked++
      if (x.steps.has('refused')) c.refused++
      if (x.steps.has('signed')) c.signed++
      else c.notContinued++
    }
  }

  // Day by day: visitors, who did not continue, accounts that used MyMedia and their time.
  const daily = new Map<string, { day: string; visitors: number; notContinued: number; accounts: number; seconds: number }>()
  const dayRow = (day: string) => daily.get(day) ?? daily.set(day, { day, visitors: 0, notContinued: 0, accounts: 0, seconds: 0 }).get(day)!
  for (const x of visitors.values())
    for (const day of x.days) {
      const r = dayRow(day)
      r.visitors++
      if (!x.steps.has('signed')) r.notContinued++
    }
  for (const a of accounts)
    for (const d of a.days) {
      const r = dayRow(d.day)
      r.accounts++
      r.seconds += d.s
    }

  return json({
    from: days > 0 ? from : (accountMonths[0] ?? visitorMonths[0] ?? today.slice(0, 7)) + '-01',
    to: today,
    accounts,
    funnel,
    byDevice,
    daily: [...daily.values()].sort((x, y) => y.day.localeCompare(x.day)),
  })
}

async function handle(req: Request): Promise<Response> {
  const res = await answer(req)
  // The Android app asks from its own address.
  if (req.headers.get('origin') === APP_ORIGIN) {
    res.headers.set('Access-Control-Allow-Origin', APP_ORIGIN)
    res.headers.append('Vary', 'Origin')
  }
  return res
}

async function answer(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url)
    const action = url.searchParams.get('action')
    const id = url.searchParams.get('id')
    if (req.method === 'GET' && !action) return await shop(req)
    if (req.method === 'POST' && !action) return await publish(req)
    if (req.method === 'DELETE') return await withdraw(req, validId(id))
    if (req.method === 'POST' && action === 'buy') return await buy(req, validId(id))
    if (req.method === 'POST' && action === 'capture') return await capture(req, validId(id), url.searchParams.get('order'))
    if (req.method === 'GET' && action === 'data') return await download(req, validId(id))
    if (req.method === 'GET' && action === 'licence') return await licence(req, validId(id))
    if (req.method === 'GET' && action === 'sales') return await sales(req)
    if (req.method === 'GET' && action === 'payouts') return await payouts(req)
    if (req.method === 'POST' && action === 'payout') return await payout(req)
    if (req.method === 'GET' && action === 'pro') return await pro(req)
    if (req.method === 'POST' && action === 'buyPro') return await buyPro(req, validPlan(url.searchParams.get('plan')))
    if (req.method === 'POST' && action === 'capturePro') return await capturePro(req, url.searchParams.get('order'))
    if (req.method === 'POST' && action === 'ping') return await ping(req)
    if (req.method === 'POST' && action === 'visit') return await visit(req)
    if (req.method === 'GET' && action === 'stats') return await stats(req, [1, 7, 30].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 0)
    return json({ error: 'not found' }, 404)
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: 'server error' }, 500)
  }
}

export const GET = handle
export const POST = handle
export const DELETE = handle

/** The Android app's browser asks first whether it may send its requests. */
export function OPTIONS(req: Request): Response {
  if (req.headers.get('origin') !== APP_ORIGIN) return new Response(null, { status: 204 })
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': APP_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  })
}
