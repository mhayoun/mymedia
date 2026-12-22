import { CheckSquare, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LOCALES } from '../i18n'
import { ORIGINS, type Origin } from '../lib/media'
import { periodLabel } from '../lib/periods'
import type { CompressionState } from '../lib/search'
import { useApp, type Filters } from '../store'
import type { FolderInfo, Library } from './useLibrary'
import type { People } from './usePeople'

type Status = NonNullable<Filters['status']>
const STATUSES: Status[] = ['classified', 'toClassify', 'toCheck', 'auto']
const COMPRESSIONS: CompressionState[] = ['compressed', 'already', 'not']

/** Search box + extra filters (origin, classification, compression, person), with removable chips. */
/** Categories and their albums, albums indented. */
function folderOptions(list: FolderInfo[], depth = 0): { id: string; label: string; categoryId: string }[] {
  return list.flatMap((f) => [
    { id: f.id, label: '\u2003'.repeat(depth) + f.name, categoryId: '' },
    ...folderOptions(f.children, depth + 1),
  ])
}

/**
 * Computer: when the buttons do not all fit on the line, they keep only their icon (their name stays in the
 * tooltip). Measured, as the room depends on the window, the side menu, the language and the text size.
 */
function useIconsWhenTight() {
  const row = useRef<HTMLDivElement>(null)
  const fit = () => {
    const el = row.current
    if (!el) return
    el.classList.remove('icons-only')
    el.classList.toggle('icons-only', el.scrollWidth > el.clientWidth + 1)
  }
  // After each render: a button may have appeared, or changed its text.
  useLayoutEffect(fit)
  useEffect(() => {
    const seen = new ResizeObserver(fit)
    if (row.current) seen.observe(row.current)
    return () => seen.disconnect()
  }, [])
  return row
}

export function FilterBar({ people, lib, actions }: { people: People; lib: Library; actions?: ReactNode }) {
  const { t, i18n } = useTranslation()
  const selection = useApp((s) => s.selection)
  const readOnly = useApp((s) => s.readOnly)
  const set = useApp((s) => s.set)
  const filters = useApp((s) => s.filters)
  const setFilters = useApp((s) => s.setFilters)
  const [query, setQuery] = useState(filters.query ?? '')
  const [open, setOpen] = useState(false)
  const row = useIconsWhenTight()

  // Search as you type, without recomputing at every key press.
  useEffect(() => {
    const timer = setTimeout(() => setFilters({ query }), 250)
    return () => clearTimeout(timer)
  }, [query, setFilters])

  const chips: { key: string; label: string; clear: () => void }[] = []
  if (filters.period) {
    const label = periodLabel(filters.period, LOCALES[i18n.language as keyof typeof LOCALES] ?? 'en-US')
    chips.push({ key: 'p', label: `${t('dates.title')}: ${label}`, clear: () => setFilters({ period: null }) })
  }
  if (filters.origin) chips.push({ key: 'o', label: `${t('viewer.origin')}: ${t(`origin.${filters.origin}`)}`, clear: () => setFilters({ origin: null }) })
  if (filters.status) chips.push({ key: 's', label: t(`filters.status.${filters.status}`), clear: () => setFilters({ status: null }) })
  if (filters.compression) chips.push({ key: 'c', label: t(`filters.compression.${filters.compression}`), clear: () => setFilters({ compression: null }) })
  const active = chips.length

  return (
    <div className={`filter-bar ${open || chips.length ? 'expanded' : ''}`}>
      <div className="row" ref={row}>
        <label className="search">
          <Search size={16} />
          <input
            type="search"
            dir="auto"
            value={query}
            placeholder={t('filters.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('filters.search')}
          />
          {query && (
            <button className="icon-btn small" onClick={() => setQuery('')} aria-label={t('common.close')}>
              <X size={14} />
            </button>
          )}
        </label>
        <button className={`btn ${open || active ? 'primary' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open} title={t('filters.button')}>
          <SlidersHorizontal size={16} />
          <span className="only-desktop">{t('filters.button')}</span>
          {active > 0 && <span className="badge-count">{active}</span>}
        </button>
        {!readOnly && (
          <button className={`btn ${selection ? 'primary' : ''}`} onClick={() => set({ selection: selection ? null : [] })} title={t('select.button')}>
            <CheckSquare size={16} />
            <span className="only-desktop">{t('select.button')}</span>
          </button>
        )}
        {actions}
      </div>
      {chips.length > 0 && (
        <div className="row">
        {chips.map((c) => (
          <span key={c.key} className="chip">
            {c.label}
            <button className="icon-btn small" onClick={c.clear} aria-label={t('common.close')}>
              <X size={14} />
            </button>
          </span>
        ))}
        </div>
      )}
      {open && (
        <div className="filter-panel">
          <label className="field">
            {t('filters.album')}
            <select
              value={filters.albumId ?? (filters.categoryId && lib.folders.has(filters.categoryId) ? filters.categoryId : '')}
              onChange={(e) => {
                const id = e.target.value
                if (!id) return setFilters({ categoryId: null, albumId: null })
                // Find the category of the chosen folder.
                let f = lib.folders.get(id)
                while (f && lib.folders.get(f.parentId)) f = lib.folders.get(f.parentId)
                const categoryId = f?.id ?? id
                setFilters({ categoryId, albumId: categoryId === id ? null : id, provenance: null })
              }}
            >
              <option value="">{t('common.all')}</option>
              {lib.categories.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  {folderOptions([c]).map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="field">
            {t('viewer.origin')}
            <select value={filters.origin ?? ''} onChange={(e) => setFilters({ origin: (e.target.value || null) as Origin | null })}>
              <option value="">{t('common.all')}</option>
              {ORIGINS.map((o) => (
                <option key={o} value={o}>{t(`origin.${o}`)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('filters.statusTitle')}
            <select value={filters.status ?? ''} onChange={(e) => setFilters({ status: (e.target.value || null) as Status | null })}>
              <option value="">{t('common.all')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{t(`filters.status.${s}`)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('compress.status')}
            <select value={filters.compression ?? ''} onChange={(e) => setFilters({ compression: (e.target.value || null) as CompressionState | null })}>
              <option value="">{t('common.all')}</option>
              {COMPRESSIONS.map((c) => (
                <option key={c} value={c}>{t(`filters.compression.${c}`)}</option>
              ))}
            </select>
          </label>
          {people.named.length > 0 && (
            <label className="field">
              {t('faces.people')}
              <select
                value={filters.personId ?? ''}
                onChange={(e) => setFilters({
                    personId: e.target.value || null,
                    // The album chosen stays (the person in it); a screen of its own (To classify…) does not.
                    ...(e.target.value ? { provenance: null, ...(filters.categoryId && !lib.folders.has(filters.categoryId) ? { categoryId: null, albumId: null } : {}) } : {}),
                  })}
              >
                <option value="">{t('common.all')}</option>
                {people.named.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          )}
          {active > 0 && (
            <button className="btn ghost" onClick={() => setFilters({ origin: null, status: null, compression: null, period: null })}>
              {t('filters.clear')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
