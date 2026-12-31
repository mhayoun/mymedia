import { ArrowDown, ArrowUp, CalendarArrowDown, Check, Loader2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MakeStep } from '../compress/makeVideo'
import type { MediaRecord } from '../db/db'
import { useFormat } from '../i18n/format'
import { baseName } from '../lib/media'
import { oldestFirst } from '../lib/videoJoin'
import { trashMedia } from '../sync/media'
import { SmallThumb } from './CompressDialog'
import { Modal } from './Dialog'

/** All the videos of one result together (see compress/makeVideo.ts, loaded only when it starts). */
const MAX_BYTES = 1024 ** 3

interface Step {
  index: number
  step: MakeStep
  p: number
  since: number
  /** Minutes left, told once there is enough done to know. */
  left: number | null
}

function stepNow(cur: Step | null, index: number, step: MakeStep, p: number): Step {
  const now = Date.now()
  const since = cur?.index === index && cur.step === step ? cur.since : now
  const left = step === 'make' && p > 0.05 && p < 1 && now - since > 5000 ? Math.ceil(((now - since) * (1 - p)) / p / 60_000) : null
  return { index, step, p, since, left }
}

type Outcome = { size: number; duration: number } | { error: 'unreadable' | 'other'; reason: string }

type Made = Extract<Outcome, { size: number }>
const isMade = (o: Outcome | undefined): o is Made => !!o && 'size' in o

interface Props {
  /** join: one MP4 from all of them. convert: one MP4 from each. */
  mode: 'join' | 'convert'
  recs: MediaRecord[]
  onClose: () => void
  /** The originals were put in the bin. */
  onTrashed?: () => void
}

/** "Join" and "Convert to MP4": new files next to the originals, which stay until the user puts them in the bin. */
export function MakeVideoDialog({ mode, recs, onClose, onTrashed }: Props) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const join = mode === 'join'
  // The list is fixed when the window opens; joined in the order they were filmed, unless changed here.
  const [list, setList] = useState(() => oldestFirst(recs))
  const [name, setName] = useState(() => (join ? t('makeVideo.joinedName', { name: baseName(list[0].name), count: list.length }) : ''))
  const [phase, setPhase] = useState<'choose' | 'running' | 'done'>('choose')
  const [step, setStep] = useState<Step | null>(null)
  const [outcomes, setOutcomes] = useState<Map<string, Outcome>>(new Map())
  const [trashing, setTrashing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const byDate = oldestFirst(list).every((r, i) => r === list[i])
  const total = list.reduce((n, r) => n + r.size, 0)
  const tooBig = join ? total > MAX_BYTES : list.every((r) => r.size > MAX_BYTES)
  const todo = join ? list : list.filter((r) => r.size <= MAX_BYTES)
  const made = todo.filter((r) => isMade(outcomes.get(join ? 'join' : r.id)))
  const failures = [...outcomes].filter((o): o is [string, Exclude<Outcome, Made>] => !isMade(o[1]))
  const results = [...outcomes.values()].filter(isMade)
  // The new files against those they come from (a failed one is in neither).
  const before = made.reduce((n, r) => n + r.size, 0)
  const after = results.reduce((n, r) => n + r.size, 0)
  const change = before > 0 ? after / before - 1 : 0
  const length = list.every((r) => r.durationMs) ? list.reduce((n, r) => n + r.durationMs!, 0) : null

  const move = (i: number, by: 1 | -1) =>
    setList((l) => {
      const n = [...l]
      ;[n[i], n[i + by]] = [n[i + by], n[i]]
      return n
    })

  async function start() {
    const controller = (abort.current = new AbortController())
    const { signal } = controller
    setPhase('running')
    setOutcomes(new Map())
    const { makeVideo, mp4Name, UnreadableVideoError } = await import('../compress/makeVideo')
    const jobs = join ? [{ key: 'join', from: list, to: `${name.trim().replace(/\.mp4$/i, '')}.mp4` }] : todo.map((r) => ({ key: r.id, from: [r], to: mp4Name(r) }))
    for (const [index, job] of jobs.entries()) {
      if (signal.aborted) break
      try {
        const result = await makeVideo(job.from, job.to, (s, p) => setStep((cur) => stepNow(cur, index, s, p)), signal)
        setOutcomes((o) => new Map(o).set(job.key, result))
      } catch (e) {
        if (signal.aborted) break
        console.error('[MyMedia] video not made', job.to, e)
        setOutcomes((o) => new Map(o).set(job.key, { error: e instanceof UnreadableVideoError ? 'unreadable' : 'other', reason: e instanceof UnreadableVideoError ? e.file : (e as Error).message }))
      }
    }
    setStep(null)
    setPhase(signal.aborted ? 'choose' : 'done')
  }

  async function trash() {
    setTrashing(true)
    try {
      for (const r of made) await trashMedia(r.id)
      onTrashed?.()
      onClose()
    } catch (e) {
      setError(t('errors.generic', { message: (e as Error).message }))
      setTrashing(false)
    }
  }

  return (
    <Modal wide title={t(join ? 'makeVideo.joinTitle' : 'makeVideo.convertTitle', { count: list.length })} onClose={() => phase !== 'running' && !trashing && onClose()}>
      {phase === 'choose' && <p>{t(join ? 'makeVideo.joinIntro' : 'makeVideo.convertIntro')}</p>}
      {join && phase === 'choose' && (
        <label className="field">
          {t('makeVideo.name')}
          <input type="text" dir="auto" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      {join && phase === 'choose' && (
        <div className="row" style={{ marginBlockEnd: 6 }}>
          {byDate ? (
            <span className="hint">{t('makeVideo.byDate')}</span>
          ) : (
            <button className="btn" onClick={() => setList(oldestFirst)}>
              <CalendarArrowDown size={16} /> {t('makeVideo.sortByDate')}
            </button>
          )}
        </div>
      )}
      <ul className="compress-list">
        {list.map((r, i) => {
          const o = outcomes.get(r.id)
          return (
            <li key={r.id}>
              <label style={{ cursor: 'default' }}>
                {join && <span className="hint">{fmt.number(i + 1)}</span>}
                <SmallThumb rec={r} />
                <span className="name" title={r.name}>
                  <bdi>{r.name}</bdi>
                  {join && <span className="hint" style={{ display: 'block' }}>{fmt.dateTime(r.takenAt)}</span>}
                </span>
              </label>
              <span className="sizes">
                {!join && r.size > MAX_BYTES ? <span className="error-text">{t('makeVideo.tooBigOne')}</span> : fmt.bytes(r.size)}
                {!join && step && todo[step.index]?.id === r.id && <Loader2 size={14} className="spin" />}
                {isMade(o) && <span className="ok-text">{fmt.arrow} {fmt.bytes(o.size)} · {fmt.duration(o.duration * 1000)} <Check size={14} /></span>}
                {o && !isMade(o) && <span className="error-text" title={o.reason}><X size={14} /></span>}
                {join && phase === 'choose' && (
                  <>
                    <button className="icon-btn small make-order" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('makeVideo.up')} title={t('makeVideo.up')}>
                      <ArrowUp size={16} />
                    </button>
                    <button className="icon-btn small make-order" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={t('makeVideo.down')} title={t('makeVideo.down')}>
                      <ArrowDown size={16} />
                    </button>
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {phase === 'choose' && list.length > 1 && (
        <p>
          <strong>{t('makeVideo.total', { size: fmt.bytes(total) })}</strong>
          {length !== null && ` · ${fmt.duration(length)}`}
        </p>
      )}
      {tooBig && <p className="error-text">{t('makeVideo.tooBig', { size: fmt.bytes(total) })}</p>}
      {phase === 'choose' && !tooBig && <p className="hint">{t('makeVideo.time')}</p>}
      {step && (
        <div role="status">
          <p>
            <Loader2 size={14} className="spin" /> {t(`makeVideo.step.${step.step}`)} {fmt.percent(step.p)}
            {!join && todo.length > 1 && ` · ${fmt.number(step.index + 1)} / ${fmt.number(todo.length)}`}
            {step.left !== null && ` · ${t('makeVideo.left', { count: step.left })}`}
          </p>
          <progress max={1} value={step.p} style={{ inlineSize: '100%' }} />
          <p className="hint">{t('makeVideo.keepOpen')}</p>
        </div>
      )}
      {phase === 'done' && made.length > 0 && (
        <p>
          <strong>{t(join ? 'makeVideo.joined' : 'makeVideo.converted', { count: made.length })}</strong> {t('makeVideo.originals')}
        </p>
      )}
      {phase === 'done' && results.length > 0 && (
        <dl className="made-video">
          {(join || results.length === 1) && (
            <>
              <dt>{t('makeVideo.length')}</dt>
              <dd>{fmt.duration(results[0].duration * 1000)}</dd>
            </>
          )}
          <dt>{t('makeVideo.newSize', { count: results.length })}</dt>
          <dd>
            {fmt.bytes(after)} <span className="hint">({t(change <= 0 ? 'makeVideo.lighter' : 'makeVideo.heavier', { percent: fmt.percent(Math.abs(change)) })})</span>
          </dd>
          <dt>{t('makeVideo.oldSize', { count: made.length })}</dt>
          <dd>{fmt.bytes(before)}</dd>
        </dl>
      )}
      {phase === 'done' && failures.map(([key, f]) => (
        <p key={key} className="error-text">
          {f.error === 'unreadable' ? t('makeVideo.unreadable', { name: f.reason }) : t('makeVideo.failed', { message: f.reason })}
        </p>
      ))}
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        {phase === 'choose' && (
          <>
            <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
            <button className="btn primary" disabled={tooBig || (join && !name.trim())} onClick={() => void start()}>
              {t(join ? 'makeVideo.join' : 'makeVideo.convert')}
            </button>
          </>
        )}
        {phase === 'running' && <button className="btn" onClick={() => abort.current?.abort()}>{t('common.cancel')}</button>}
        {phase === 'done' && (
          <>
            {made.length > 0 && (
              <button className="btn danger" disabled={trashing} onClick={() => void trash()} title={t('makeVideo.trashHint')}>
                {trashing && <Loader2 size={14} className="spin" />} {t('makeVideo.trash', { count: made.length })}
              </button>
            )}
            <button className="btn primary" disabled={trashing} onClick={onClose}>{t('common.close')}</button>
          </>
        )}
      </div>
    </Modal>
  )
}
