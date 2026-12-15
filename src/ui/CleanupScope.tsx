// Duplicates and blurred photos in a part of the library: the album, category,
// provenance or person chosen when they were opened.

import { Images } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../store'
import type { Library } from './useLibrary'
import { filterItems, UNFILED } from './useLibrary'
import type { People } from './usePeople'
import { useProvenanceLabel } from './useProvenanceLabel'

export interface CleanupArea {
  /** The media looked at. */
  ids: Set<string>
  label: string
}

export function useCleanupArea(lib: Library, people: People): CleanupArea | null {
  const { t } = useTranslation()
  const scope = useApp((s) => s.filters.scope)
  const rootId = useApp((s) => s.rootId)
  const provenance = useProvenanceLabel()
  const ids = useMemo(() => {
    if (!scope || !rootId) return null
    // A person not known yet (people still loading): nothing until they come.
    const personMedia = scope.personId ? (people.byId.get(scope.personId)?.mediaIds ?? new Set<string>()) : undefined
    return new Set(filterItems(lib, { ...scope, type: 'all' }, rootId, personMedia).map((i) => i.rec.id))
  }, [scope, rootId, lib, people])
  if (!scope || !ids) return null
  const folderId = scope.albumId ?? scope.categoryId
  const folder = scope.categoryId === UNFILED && !scope.albumId ? t('nav.unfiled') : folderId ? lib.folders.get(folderId)?.name : undefined
  const parts = [
    scope.personId ? (people.byId.get(scope.personId)?.name ?? t('faces.unnamed')) : null,
    scope.provenance ? provenance.title(lib, scope.provenance) : null,
    folder ?? null,
  ].filter(Boolean)
  return { ids, label: parts.join(' · ') }
}

/** "In: <album>", with a button to look in every media instead. */
export function CleanupScopeBar({ area }: { area: CleanupArea | null }) {
  const { t } = useTranslation()
  const setFilters = useApp((s) => s.setFilters)
  if (!area) return null
  return (
    <p className="cleanup-scope">
      <span>
        {t('cleanup.scopeIn')} <bdi>
          <strong>{area.label}</strong>
        </bdi>
      </span>
      <button className="btn ghost small" onClick={() => setFilters({ scope: null })}>
        <Images size={16} /> {t('cleanup.scopeAll')}
      </button>
    </p>
  )
}
