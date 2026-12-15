import { Copy, Download, Loader2, Send, Undo2, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { auth } from '../auth/google'
import { useFormat } from '../i18n/format'
import { buildPeriods } from '../lib/periods'
import { useIsPro } from '../models/pro'
import { useApp } from '../store'
import {
  acceptTransfer,
  findIncoming,
  findOutgoingCopies,
  sendFolder,
  sendYears,
  sendPeople,
  TransferError,
  withdrawCopy,
  type IncomingTransfer,
  type Place,
  type TransferResult,
} from '../transfer/transfer'
import { Modal } from './Dialog'
import { ProGate } from './ProDialog'
import { FolderChecklist } from './FolderChecklist'
import { useAuthStatus } from './hooks'
import { useLibraryContext } from './libraryContext'
import { ReclaimDialog, renewForReclaim } from './ReclaimDialog'
import type { FolderInfo } from './useLibrary'

type Busy = { done: number; total: number } | null

/** Settings → give a category or album to another Google account, or accept one. */
/** Sending and receiving reach another account's files: only the full Drive access (Pro) can. */
export function TransferDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const door = useApp((s) => s.door)
  if (door === 'full') return <Transfer onClose={onClose} />
  return (
    <Modal title={t('transfer.title')} onClose={onClose}>
      <ProGate feature={t('pro.featureTransfer')} needsFull />
      <div className="actions">
        <button className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Modal>
  )
}

function Transfer({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const lib = useLibraryContext()
  const rootId = useApp((s) => s.rootId)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<Busy>(null)
  const [result, setResult] = useState<string | null>(null)
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [incoming, setIncoming] = useState<IncomingTransfer[] | null>(null)
  const [reclaimOpen, setReclaimOpen] = useState<null | 'list' | 'direct'>(null)
  // Copy by default: the sender keeps everything if the other account stops half-way.
  const [copy, setCopy] = useState(true)
  // What is sent: categories and albums, or the photos of some years (wherever they are).
  const [byYears, setByYears] = useState(false)
  const [years, setYears] = useState<Set<string>>(new Set())
  const isPro = useIsPro()
  const [outgoing, setOutgoing] = useState<IncomingTransfer[]>([])
  const authStatus = useAuthStatus()

  // Read again after accepting: a transfer stopped half-way stays, to try again.
  const reloadIncoming = () =>
    findIncoming()
      .then(setIncoming)
      .catch((e) => {
        console.error('[MyMedia] transfers not read', e)
        setIncoming([])
      })

  const reloadOutgoing = () =>
    findOutgoingCopies()
      .then(setOutgoing)
      .catch((e) => console.error('[MyMedia] shared copies not read', e))

  useEffect(() => {
    void reloadIncoming()
    void reloadOutgoing()
  }, [])

  const placeOf = (tr: IncomingTransfer) =>
    tr.manifest.years ? t('transfer.yearsPlace', { years: tr.manifest.years.join(', ') }) : tr.manifest.path.length ? tr.manifest.path.join(' / ') : t('transfer.everything')
  const isCopy = (tr: IncomingTransfer) => tr.manifest.mode === 'copy'

  // What is sent: the ticked folders not inside another ticked one (it takes them along).
  const chosen = useMemo(() => {
    const out: { id: string; name: string; count: number }[] = []
    if (rootId && checked.has(rootId)) return [{ id: rootId, name: t('transfer.everything'), count: lib?.items.length ?? 0 }]
    const walk = (list: FolderInfo[]) => {
      for (const f of list) {
        if (checked.has(f.id)) out.push({ id: f.id, name: f.name, count: f.count })
        else walk(f.children)
      }
    }
    walk(lib?.categories ?? [])
    return out
  }, [checked, lib, rootId, t])
  const everything = chosen[0]?.id === rootId
  const chosenCount = chosen.reduce((n, f) => n + f.count, 0)
  const [current, setCurrent] = useState<{ n: number; total: number; name: string } | null>(null)
  const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
  const allYears = useMemo(() => buildPeriods((lib?.items ?? []).map((i) => i.rec.takenAt)), [lib])
  const yearsChosen = allYears.filter((y) => years.has(y.year))
  const yearsCount = yearsChosen.reduce((n, y) => n + y.count, 0)
  const yearsText = yearsChosen.map((y) => y.year).reverse().join(', ')
  const ready = byYears ? yearsChosen.length > 0 : chosen.length > 0

  /** Several transfers one after the other, their results added up. */
  const runAll = async <T,>(list: T[], name: (x: T) => string, fn: (x: T) => Promise<TransferResult>): Promise<TransferResult> => {
    const sum: TransferResult = { total: 0, failed: 0, skipped: 0, otherOwners: [] }
    for (const [k, x] of list.entries()) {
      setCurrent(list.length > 1 ? { n: k + 1, total: list.length, name: name(x) } : null)
      setBusy({ done: 0, total: 0 })
      const r = await fn(x)
      sum.total += r.total
      sum.failed += r.failed
      sum.reason ??= r.reason
      sum.skipped += r.skipped
      sum.otherOwners = [...new Set([...sum.otherOwners, ...r.otherOwners])]
      for (const p of r.places ?? []) {
        const same = sum.places?.find((q) => q.path.join('/') === p.path.join('/'))
        if (same) same.count += p.count
        else (sum.places ??= []).push({ ...p })
      }
    }
    setCurrent(null)
    return sum
  }

  const run = async (fn: () => Promise<TransferResult>, okKey: string) => {
    setError(null)
    setResult(null)
    setPlaces(null)
    setBusy({ done: 0, total: 0 })
    try {
      const r = await fn()
      const lines = [r.failed ? t('transfer.partly', { failed: r.failed, total: r.total, reason: r.reason ?? '?' }) : t(okKey, { count: r.total, email: email.trim() })]
      if (r.skipped) lines.push(t('transfer.skipped', { count: r.skipped, owners: r.otherOwners.join(', ') || '?' }))
      setResult(lines.join(' '))
      // Received: where the photos are now (categories and albums), so they can be found.
      setPlaces(r.places?.length ? [...r.places].sort((a, b) => b.count - a.count) : null)
    } catch (e) {
      console.error('[MyMedia] transfer failed', e)
      setError(
        e instanceof TransferError
          ? e.step === 'notOwner'
            ? t('transfer.notOwner', { name: e.detail, owner: e.owner ?? '?' })
            : e.step === 'gone'
              ? t('transfer.gone', { name: e.detail })
              : t(`transfer.failed.${e.step}`, { message: e.detail })
          : t('errors.generic', { message: (e as Error).message }),
      )
    } finally {
      setBusy(null)
      setCurrent(null)
    }
  }

  return (
    <Modal wide title={t('transfer.title')} onClose={() => !busy && onClose()}>
      <div className="modal-scroll">
        <h3>
          <Download size={16} /> {t('transfer.receivedTitle')}
        </h3>
        {incoming === null ? (
          <p className="hint">
            <Loader2 size={14} className="spin" /> {t('transfer.searching')}
          </p>
        ) : incoming.length === 0 ? (
          <p className="hint">{t('transfer.noneReceived')}</p>
        ) : (
          <>
            {incoming.length > 1 && (
              <button
                className="btn primary"
                style={{ marginBlockEnd: 8 }}
                disabled={!!busy}
                onClick={() => {
                  const list = incoming
                  // A long copy must not run out of Google's hour: renewed here, at the click.
                  if (list.some(isCopy)) renewForReclaim(Infinity)
                  void run(
                    () => runAll(list, placeOf, (tr) => acceptTransfer(tr, (done, total) => setBusy({ done, total }))),
                    'transfer.accepted',
                  ).then(reloadIncoming)
                }}
              >
                {t('transfer.acceptAll', { count: incoming.length })}
              </button>
            )}
            {incoming.map((tr) => (
              <div key={tr.manifestId} className="row" style={{ marginBlockEnd: 8 }}>
                <span>
                  {tr.manifest.kind === 'people' ? (
                    t('transfer.peopleFrom', { email: tr.manifest.from })
                  ) : (
                    <>
                      <bdi>{placeOf(tr)}</bdi> — {t(isCopy(tr) ? 'transfer.copyFromWho' : 'transfer.fromWho', { email: tr.manifest.from, count: Object.keys(tr.manifest.items).length })}
                    </>
                  )}
                </span>
                <button
                  className="btn primary"
                  disabled={!!busy}
                  onClick={() => {
                    if (isCopy(tr)) renewForReclaim(Infinity)
                    void run(
                      () => acceptTransfer(tr, (done, total) => setBusy({ done, total })),
                      tr.manifest.kind === 'people' ? 'transfer.peopleAccepted' : isCopy(tr) ? 'transfer.copied' : 'transfer.accepted',
                    ).then(reloadIncoming)
                  }}
                >
                  {isCopy(tr) ? <><Copy size={16} /> {t('transfer.copyIn')}</> : t('transfer.accept')}
                </button>
              </div>
            ))}
          </>
        )}

        <h3>
          <Send size={16} /> {t('transfer.sendTitle')}
        </h3>
        <p className="hint" style={{ whiteSpace: 'pre-line' }}>{t('transfer.sendHint')}</p>
        {!isPro ? (
          <ProGate feature={t('pro.featureTransfer')} />
        ) : (
        <>
        <div className="field">
          {t('transfer.what')}
          <label>
            <input type="radio" checked={!byYears} onChange={() => setByYears(false)} disabled={!!busy} /> {t('transfer.byFolders')}
          </label>
          <label>
            <input type="radio" checked={byYears} onChange={() => setByYears(true)} disabled={!!busy} /> {t('transfer.byYears')}
          </label>
          {byYears ? (
            <>
              <span className="hint">{t('transfer.chooseYears')}</span>
              {allYears.map((y) => (
                <label key={y.year} className="check-row">
                  <input
                    type="checkbox"
                    checked={years.has(y.year)}
                    disabled={!!busy}
                    onChange={(e) => {
                      const next = new Set(years)
                      if (e.target.checked) next.add(y.year)
                      else next.delete(y.year)
                      setYears(next)
                    }}
                  />
                  {y.year} <span className="hint">({fmt.number(y.count)})</span>
                </label>
              ))}
            </>
          ) : (
            <>
              <span className="hint">{t('transfer.choose')}</span>
              <FolderChecklist
                categories={lib?.categories ?? []}
                checked={checked}
                onChange={setChecked}
                disabled={!!busy}
                root={rootId ? { id: rootId, label: `${t('transfer.everything')} (${fmt.number(lib?.items.length ?? 0)})` } : undefined}
                extra={(f) => <span className="hint">({fmt.number(f.count)})</span>}
              />
            </>
          )}
        </div>
        <div className="field">
          {t('transfer.how')}
          <label>
            <input type="radio" checked={copy} onChange={() => setCopy(true)} disabled={!!busy} /> <strong>{t('transfer.modeCopy')}</strong>
            <span className="hint"> — {t('transfer.modeCopyHint')}</span>
          </label>
          <label>
            <input type="radio" checked={!copy} onChange={() => setCopy(false)} disabled={!!busy} /> <strong>{t('transfer.modeGive')}</strong>
            <span className="hint"> — {t('transfer.modeGiveHint')}</span>
          </label>
        </div>
        <label className="field">
          {t('transfer.to')}
          <input type="email" dir="ltr" placeholder="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!busy} />
        </label>
        <label className="field">
          {t('transfer.message')}
          <input type="text" dir="auto" value={message} onChange={(e) => setMessage(e.target.value)} disabled={!!busy} />
        </label>
        {byYears && yearsChosen.length > 0 && validEmail && (
          <p>{t(copy ? 'transfer.confirmYearsCopy' : 'transfer.confirmYears', { years: yearsText, count: yearsCount, email: email.trim() })}</p>
        )}
        {byYears && yearsChosen.length > 0 && <p className="hint">{t(copy ? 'transfer.yearsCopyHint' : 'transfer.yearsGiveHint')}</p>}
        {!byYears && chosen.length > 0 && validEmail && (
          <p>
            {chosen.length === 1
              ? t(copy ? 'transfer.confirmCopy' : 'transfer.confirm', { name: chosen[0].name, count: chosen[0].count, email: email.trim() })
              : t(copy ? 'transfer.confirmCopyMany' : 'transfer.confirmMany', { folders: chosen.length, count: chosenCount, email: email.trim() })}
          </p>
        )}
        {!byYears && everything && <p className="hint">{t('transfer.everythingHint')}</p>}
        <button
          className="btn primary"
          disabled={!!busy || !ready || !validEmail}
          onClick={() =>
            run(
              () =>
                byYears
                  ? sendYears(yearsChosen.map((y) => y.year), email, message, (done, total) => setBusy({ done, total }), copy)
                  : runAll(chosen, (f) => f.name, (f) => sendFolder(f.id, email, message, (done, total) => setBusy({ done, total }), copy)),
              copy ? 'transfer.shared' : 'transfer.sent',
            ).then(() => {
              setChecked(new Set())
              setYears(new Set())
              void reloadOutgoing()
            })
          }
        >
          <Send size={16} /> {t(copy ? 'transfer.sendCopy' : 'transfer.send')}
        </button>
        </>
        )}

        {outgoing.length > 0 && (
          <>
            <h3>
              <Copy size={16} /> {t('transfer.sharedTitle')}
            </h3>
            <p className="hint">{t('transfer.sharedHint')}</p>
            {outgoing.map((tr) => (
              <div key={tr.manifestId} className="row" style={{ marginBlockEnd: 8 }}>
                <span>
                  <bdi>{placeOf(tr)}</bdi> — {tr.manifest.to}
                </span>
                <button
                  className="btn"
                  disabled={!!busy}
                  onClick={() =>
                    run(async () => {
                      await withdrawCopy(tr)
                      return { total: 1, failed: 0, skipped: 0, otherOwners: [] }
                    }, 'transfer.withdrawn').then(reloadOutgoing)
                  }
                >
                  {t('transfer.withdraw')}
                </button>
              </div>
            ))}
          </>
        )}

        <h3>
          <Users size={16} /> {t('transfer.peopleTitle')}
        </h3>
        <p className="hint">{t('transfer.peopleHint')}</p>
        {isPro && (
        <button
          className="btn"
          disabled={!!busy || !validEmail}
          onClick={() =>
            run(async () => {
              const n = await sendPeople(email)
              return { total: n, failed: 0, skipped: 0, otherOwners: [] }
            }, 'transfer.peopleSent')
          }
        >
          <Users size={16} /> {t('transfer.sendPeople')}
        </button>
        )}

        <h3>
          <Undo2 size={16} /> {t('reclaim.title')}
        </h3>
        <p className="hint">{t('reclaim.short')}</p>
        <div className="row">
          <button
            className="btn primary"
            disabled={!!busy}
            onClick={() => {
              renewForReclaim(Infinity)
              setReclaimOpen('direct')
            }}
          >
            <Undo2 size={16} /> {t('reclaim.direct')}
          </button>
          <button
            className="btn"
            disabled={!!busy}
            onClick={() => {
              renewForReclaim(Infinity)
              setReclaimOpen('list')
            }}
          >
            {t('reclaim.open')}
          </button>
        </div>

        {busy && authStatus === 'needsReconnect' && (
          <div className="error-text">
            <p>{t('transfer.reconnect')}</p>
            <button type="button" className="btn primary" onClick={() => auth.signIn()}>
              {t('auth.reconnect')}
            </button>
          </div>
        )}
        {busy && (
          <p>
            <Loader2 size={14} className="spin" />{' '}
            {current && (
              <>
                <bdi>{current.name}</bdi> ({fmt.number(current.n)} / {fmt.number(current.total)}) ·{' '}
              </>
            )}
            {busy.total ? t('select.working', { done: fmt.number(busy.done), total: fmt.number(busy.total) }) : t('transfer.preparing')}
          </p>
        )}
        {result && <p className="ok-text">{result}</p>}
        {places && (
          <div className="ok-text">
            {t('transfer.placedIn')}
            <ul style={{ margin: '4px 0', paddingInlineStart: 20 }}>
              {places.map((p) => (
                <li key={p.path.join('/')}>
                  <bdi>{p.path.length ? p.path.join(' / ') : t('transfer.rootPlace')}</bdi> — {t('transfer.photoCount', { count: p.count })}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>
      {reclaimOpen && <ReclaimDialog direct={reclaimOpen === 'direct'} onClose={() => setReclaimOpen(null)} />}
    </Modal>
  )
}
