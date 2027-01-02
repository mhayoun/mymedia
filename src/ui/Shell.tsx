import { AllMediaLabel } from './AllMediaLabel'
import { useCleanupArea } from './CleanupScope'
import { Brain, Check, CloudOff, ListChecks, ChevronDown, ChevronUp, CircleHelp, Search, Eye, FolderInput, FolderLock, FolderSync, FolderPlus, HardDriveDownload, ImagePlus, Link2, Loader2, Minimize2, Menu, Pencil, RefreshCw, Settings as SettingsIcon, Snail, Store, Trash2, UserPlus, UserRound, X } from 'lucide-react'
import { lowData, watchLowData } from '../lib/lowData'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Trans, useTranslation } from 'react-i18next'
import { auth } from '../auth/google'
import { knownAccounts } from '../auth/accounts'
import { sameFolderName } from '../drive/api'
import { useFormat } from '../i18n/format'
import { app, useApp, type User } from '../store'
import { createAlbum, createCategory, deleteFolder, renameFolder, setNoAuto } from '../sync/folders'
import { cancelCompression } from '../compress/engine'
import { folderChain, subtreeIds, type FolderNode } from '../lib/tree'
import { setLibraryForWarm } from '../sync/thumbs'
import { findSharedLibraries, openLibrary } from '../sync/library'
import { cancelSync, syncNow } from '../sync/engine'
import { ActivityDialog } from './ActivityDialog'
import { CameraButton, hasCamera, usePendingPhotos, WaitingCount } from './CameraButton'
import { WaitingStrip } from './WaitingStrip'
import { watchCameraQueue } from '../import/cameraQueue'
import { CompressDialog } from './CompressDialog'
import { DiskBackupDialog } from './DiskBackup'
import { canWalkFolders } from '../import/folderWalk'
import { ConfirmDialog, DeleteWarning, Modal, PromptDialog } from './Dialog'
import { ImportDialog, lastShareDestination, type AlbumTarget } from './ImportDialog'
import { Gallery } from './Gallery'
import { useAuthError, useAuthStatus, useAutoSync, useOnline } from './hooks'
import { SettingsPanel } from './SettingsPanel'
import { SpeedButton, SpeedDialog } from './SpeedButton'
import { StorageDialog } from './StorageDialog'
import { Sidebar } from './Sidebar'
import { LibraryContext } from './libraryContext'
import { ReviewView } from './ReviewView'
import { StatsDialog } from './StatsDialog'
import { SyncDialog } from './SyncDialog'
import { AUTO, BLURRY, DUPLICATES, filterItems, MISFILED, PEOPLE, sortItems, TO_CLASSIFY, UNFILED, useLibrary, type Library } from './useLibrary'
import { clearSharedFiles, hasSharedFiles, onNativeShare, readSharedFiles } from '../import/shared'
import { loadPro, useMoveToPro } from '../models/pro'
import { notesAllPublic } from '../sync/publicProps'
import { paypalReturn } from '../models/shop'
import { FacesIntro } from './FacesIntro'
import { HelpPanel } from './HelpPanel'
import { AccountPanel } from './AccountPanel'
import { LibraryDialog } from './LibraryDialog'
import { ModelsDialog } from './ModelsDialog'
import { ProDialog } from './ProDialog'
import { TransferDialog } from './TransferDialog'
import { ShareDialog } from './ShareDialog'
import { FilterBar } from './FilterBar'
import { LowDataDialog } from './LowDataDialog'
import { SelectionBar } from './SelectionBar'
import { PeopleContext, PersonDialogContext } from './peopleContext'
import { PeopleView } from './PeopleView'
import { PersonDialog } from './PersonDialog'
import { MisfiledView } from './MisfiledView'
import { DuplicatesView } from './DuplicatesView'
import { BlurryView } from './BlurryView'
import { AlbumLinkDialog, PersonLinkDialog, SelectionLinkDialog } from './LinkShare'
import { MoveFolderDialog } from './MoveFolderDialog'
import { AlbumsSelectDialog } from './AlbumsSelectDialog'
import { canReadComputerFolder, TreeSuggestDialog } from './TreeSuggestDialog'
import { DiskCleanDialog } from './DiskCleanDialog'
import { markAlbum } from '../import/importTrack'
import type { CategoryChoice } from './CategoryProposal'
import { usePeople, type People } from './usePeople'
import { useProvenanceLabel } from './useProvenanceLabel'

type DialogState =
  | { kind: 'newCategory' }
  | { kind: 'treeSuggest'; sync?: boolean }
  | { kind: 'sync'; folderId: string | null }
  | { kind: 'diskClean' }
  | { kind: 'newAlbum'; parentId: string; parentName: string }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'move'; id: string; name: string; count: number }
  | { kind: 'albumsSelect'; id: string }
  | { kind: 'albumLink'; id: string; name: string }
  | { kind: 'personLink'; id: string; name: string }
  | { kind: 'delete'; id: string; name: string; count: number }
  /** ids: the selected media, instead of the folder or list shown. */
  | { kind: 'compress'; title: string; folderId: string | null; ids?: string[] }
  | { kind: 'backup'; title: string; folderId: string | null; ids?: string[] }
  | { kind: 'import'; destId: string; files?: File[]; fromShare?: boolean; categories?: CategoryChoice; albums?: AlbumTarget[]; diskRoot?: string; yearFirst?: boolean }
  | null

export function Shell() {
  const { t, i18n } = useTranslation()
  const provenance = useProvenanceLabel()
  const lib = useLibrary()
  const rootId = useApp((s) => s.rootId)
  const filters = useApp((s) => s.filters)
  const sort = useApp((s) => s.settings.sort)
  const sidebarHidden = useApp((s) => !!s.settings.sidebarHidden)
  const controlsHidden = useApp((s) => !!s.settings.controlsHidden)
  const savedSidebarWidth = useApp((s) => s.settings.sidebarWidth)
  // While dragging, before it is saved.
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const sidebarWidth = dragWidth ?? savedSidebarWidth
  const setSidebarWidth = (w: number | null, done?: boolean) => {
    if (!done) return setDragWidth(w)
    setDragWidth(null)
    app().updateSettings({ sidebarWidth: w ?? undefined })
  }
  const settingsOpen = useApp((s) => s.settingsOpen)
  const helpOpen = useApp((s) => s.helpOpen)
  const accountOpen = useApp((s) => s.accountOpen)
  const libraryOpen = useApp((s) => s.libraryOpen)
  const speedOpen = useApp((s) => s.speedOpen)
  const storageOpen = useApp((s) => s.storageOpen)
  const activityOpen = useApp((s) => s.activityOpen)
  const shopOpen = useApp((s) => s.shopOpen)
  const proOpen = useApp((s) => s.proOpen)
  const transferOpen = useApp((s) => s.transferOpen)
  const email = useApp((s) => s.user?.email)
  const shareOpen = useApp((s) => s.shareOpen)
  const statsOpen = useApp((s) => s.statsOpen)
  const compressOffer = useApp((s) => s.compressOffer)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [personOpen, setPersonOpen] = useState<string | null>(null)
  const selection = useApp((s) => s.selection)
  const readOnly = useApp((s) => s.readOnly)
  const people = usePeople(lib.items)
  useAutoSync()
  useEffect(() => setLibraryForWarm(lib.items.map((i) => i.rec)), [lib.items])

  useEffect(() => {
    if (email) void loadPro(email)
  }, [email])

  // Back from paying on PayPal: the shop (a model) or the Pro window finishes the purchase.
  useEffect(() => {
    if (!rootId) return
    const back = paypalReturn()
    if (back?.pro) app().set({ proOpen: true, proResume: back })
    else if (back) app().set({ shopOpen: true, shopResume: back })
  }, [rootId])

  // Photos taken with the camera button and not yet in Drive: sent when the library is open, back online or shown again.
  useEffect(() => {
    if (!rootId || readOnly) return
    return watchCameraQueue()
  }, [rootId, readOnly])

  // Files shared to MyMedia from another app (Android Share menu).
  const [sharedReadOnly, setSharedReadOnly] = useState(false)
  // Android app: files shared while MyMedia is already open.
  const [shareTick, setShareTick] = useState(0)
  useEffect(() => onNativeShare(() => setShareTick((n) => n + 1)), [])
  useEffect(() => {
    if (!rootId || !hasSharedFiles()) return
    // A library shared for viewing cannot take them: offer to open the user's own (the files wait).
    if (app().readOnly) return setSharedReadOnly(true)
    readSharedFiles().then((files) => {
      // The album chosen the last time (checked by the dialog: it may have been removed).
      const destId = lastShareDestination() ?? rootId
      if (files.length) setDialog({ kind: 'import', destId, files, fromShare: true })
      else {
        // Why, for the user to tell: what the service worker received, or how many it kept.
        const why = new URLSearchParams(location.search).get('why') ?? `kept ${new URLSearchParams(location.search).get('shared')}`
        void clearSharedFiles()
        if (why.startsWith('received nothing')) {
          // Chrome on Android (since version 153) sends the share without its files: the user picks them here instead.
          console.warn('[MyMedia] share without files', why)
          setDialog({ kind: 'import', destId, fromShare: true })
          app().set({ toast: { key: 'shareIn.chromeEmpty' } })
        } else app().set({ toast: { key: 'shareIn.notReceived', detail: why } })
      }
    })
  }, [rootId, shareTick])

  const personMedia = filters.personId ? people.byId.get(filters.personId)?.mediaIds : undefined
  const cleanupArea = useCleanupArea(lib, people)
  // Folder shown (album or category), used by Add and Compress in the top bar.
  const specialView = [UNFILED, TO_CLASSIFY, AUTO, PEOPLE, MISFILED, DUPLICATES, BLURRY].includes(filters.categoryId ?? '') || !!filters.personId || !!filters.provenance
  const currentFolderId = filters.albumId ?? (!specialView && filters.categoryId && lib.folders.has(filters.categoryId) ? filters.categoryId : null)
  const currentTitle = currentFolderId
    ? (lib.folders.get(currentFolderId)?.name ?? '')
    : filters.personId
      ? (people.byId.get(filters.personId)?.name ?? t('faces.unnamed'))
      : filters.provenance
        ? provenance.title(lib, filters.provenance)
        : t('nav.allMedia')
  // Screens without the search line (Add and Compress then go in the toolbar, if it has them).
  const noSearch = [PEOPLE, MISFILED, DUPLICATES, BLURRY].includes(filters.categoryId ?? '')
  const addCompress = !readOnly && (
    <>
      {hasCamera() && <CameraButton destId={currentFolderId ?? rootId!} destName={currentFolderId ? currentTitle : useApp.getState().settings.rootName} />}
      <button className="btn primary" onClick={() => setDialog({ kind: 'import', destId: currentFolderId ?? rootId! })} title={t('import.button')}>
        <ImagePlus size={16} />
        <span className="only-desktop">{t('import.button')}</span>
      </button>
      {/* Hidden on a phone (index.css): there, Compress is in the selection's buttons and in the open photo. */}
      <button className="btn compress-btn" onClick={() => setDialog(
            selection?.length
              ? { kind: 'compress', title: t('select.compressTitle', { count: selection.length }), folderId: null, ids: selection }
              : { kind: 'compress', title: t('compress.titleFor', { name: currentTitle }), folderId: currentFolderId },
          )} title={t('compress.button')}>
        <Minimize2 size={16} />
        <span className="only-desktop">{t('compress.button')}</span>
      </button>
      {canWalkFolders() && (
        <button className="btn" onClick={() => setDialog(
              selection?.length
                ? { kind: 'backup', title: t('backup.selectionTitle', { count: selection.length }), folderId: null, ids: selection }
                : { kind: 'backup', title: t('backup.titleFor', { name: currentTitle }), folderId: currentFolderId },
            )} title={t('backup.buttonTitle')}>
          <HardDriveDownload size={16} />
          <span className="only-desktop">{t('backup.button')}</span>
        </button>
      )}
      {canReadComputerFolder() && (
        <button className="btn" onClick={() => setDialog(canWalkFolders() ? { kind: 'sync', folderId: currentFolderId } : { kind: 'treeSuggest', sync: true })} title={t('diskSync.toolbarTitle')}>
          <FolderSync size={16} />
          <span className="only-desktop">{t('diskSync.toolbarButton')}</span>
        </button>
      )}
    </>
  )
  const items = useMemo(
    () => (rootId ? sortItems(filterItems(lib, filters, rootId, personMedia ?? new Set()), sort) : []),
    [lib, filters, rootId, sort, personMedia],
  )
  /** What Compress and Save act on: the selected media, else the folder shown with its albums, else the list shown. */
  const recsFor = ({ ids, folderId }: { ids?: string[]; folderId: string | null }) => {
    if (ids) {
      const chosen = new Set(ids)
      return lib.items.filter((i) => chosen.has(i.rec.id)).map((i) => i.rec)
    }
    const folders = folderId ? subtreeIds(folderId, lib.folders.values()) : null
    return (folders ? lib.items.filter((i) => folders.has(i.rec.folderId)) : items).map((i) => i.rec)
  }
  // Taken or added without a network: shown in their album (or in All media) until Drive has them.
  const pending = usePendingPhotos()
  const waiting = useMemo(() => {
    if (specialView && filters.categoryId !== UNFILED) return []
    if (filters.categoryId === UNFILED) return pending.filter((p) => p.destId === rootId)
    if (!currentFolderId) return pending
    const inside = subtreeIds(currentFolderId, lib.folders.values())
    return pending.filter((p) => inside.has(p.destId))
  }, [pending, specialView, filters.categoryId, currentFolderId, rootId, lib.folders])
  const itemsSize = useMemo(() => items.reduce((n, i) => n + (i.rec.size || 0), 0), [items])

  const siblingsHaveName = (parentId: string, name: string, exceptId?: string) =>
    [...lib.folders.values()].some(
      (f) => f.parentId === parentId && f.id !== exceptId && sameFolderName(f.name, name),
    )

  return (
    <LibraryContext.Provider value={lib}>
    <PeopleContext.Provider value={people}>
    <PersonDialogContext.Provider value={setPersonOpen}>
    <div className={`shell ${selection ? 'selecting' : ''}`}>
      <TopBar />
      <Banners />
      <div className={`body ${sidebarHidden ? 'sidebar-hidden' : ''}`} style={sidebarWidth ? ({ '--sidebar-w': `${sidebarWidth}px` } as React.CSSProperties) : undefined}>
        <Sidebar lib={lib} people={people} onNewCategory={() => setDialog({ kind: 'newCategory' })} onTreeSuggest={() => setDialog({ kind: 'treeSuggest' })} onDiskClean={() => setDialog({ kind: 'diskClean' })} />
        {!sidebarHidden && <SidebarResizer onWidth={setSidebarWidth} />}
        <main className="main">
          <div className={`controls ${controlsHidden ? 'folded' : ''}`}>
          <Toolbar
            lib={lib}
            people={people}
            count={items.length}
            size={itemsSize}
            onDialog={setDialog}
            actions={filters.categoryId === MISFILED ? addCompress : undefined}
          />
          {!noSearch && !controlsHidden && <FilterBar people={people} lib={lib} actions={addCompress} />}
          </div>
          {waiting.length > 0 && <WaitingStrip files={waiting} lib={lib} />}
          {filters.categoryId === PEOPLE ? (
            <PeopleView people={people} />
          ) : filters.categoryId === MISFILED ? (
            <MisfiledView lib={lib} />
          ) : filters.categoryId === DUPLICATES ? (
            <DuplicatesView lib={lib} area={cleanupArea} />
          ) : filters.categoryId === BLURRY ? (
            <BlurryView lib={lib} area={cleanupArea} />
          ) : lib.ready && items.length === 0 ? waiting.length > 0 ? null : (
            <EmptyState
              first={lib.items.length === 0}
              onAdd={readOnly ? undefined : () => setDialog({ kind: 'import', destId: currentFolderId ?? rootId! })}
            />
          ) : filters.categoryId === TO_CLASSIFY || filters.categoryId === AUTO ? (
            <ReviewView lib={lib} items={items} mode={filters.categoryId === AUTO ? 'auto' : 'classify'} />
          ) : (
            <Gallery items={items} folderId={currentFolderId} folders={lib.folders} />
          )}
        </main>
      </div>
      {settingsOpen && <SettingsPanel />}
      {helpOpen && <HelpPanel />}
      {accountOpen && <AccountPanel />}
      {libraryOpen && <LibraryDialog />}
      {shareOpen && <ShareDialog mode={shareOpen} onClose={() => app().set({ shareOpen: false })} />}
      {shopOpen && <ModelsDialog view={shopOpen === 'publish' ? 'publish' : 'use'} onClose={() => app().set({ shopOpen: false, shopResume: null })} />}
      {transferOpen && <TransferDialog onClose={() => app().set({ transferOpen: false })} />}
      {proOpen && <ProDialog onClose={() => app().set({ proOpen: false, proResume: null })} />}
      {statsOpen && <StatsDialog lib={lib} />}
      {speedOpen && <SpeedDialog onClose={() => app().set({ speedOpen: false })} />}
      {storageOpen && <StorageDialog lib={lib} onClose={() => app().set({ storageOpen: false })} />}
      {activityOpen && <ActivityDialog onClose={() => app().set({ activityOpen: false })} />}
      {compressOffer && (
        <CompressDialog mode="offer" title={t(compressOffer.every((p) => p.filmed) ? 'compress.filmedTitle' : 'compress.offerTitle', { count: compressOffer.length })} planned={compressOffer} onClose={() => useApp.getState().set({ compressOffer: null })} />
      )}
      <Toast />

      {dialog?.kind === 'diskClean' && rootId && (
        <DiskCleanDialog onImport={(files) => setDialog({ kind: 'import', destId: rootId, files })} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'sync' && rootId && <SyncDialog folderId={dialog.folderId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'treeSuggest' && rootId && (
        <TreeSuggestDialog
          lib={lib}
          syncOnly={dialog.sync}
          onImport={(files, categories) => setDialog({ kind: 'import', destId: rootId, files, categories })}
          onImportAlbums={(files, albums, opts) => setDialog({ kind: 'import', destId: albums.length === 1 ? albums[0].destId : rootId, files, albums, ...opts })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'newCategory' && rootId && (
        <PromptDialog
          title={t('folders.newCategoryTitle')}
          confirmLabel={t('common.create')}
          validate={(v) => (siblingsHaveName(rootId, v) ? t('folders.exists') : null)}
          onSubmit={createCategory}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'newAlbum' && (
        <PromptDialog
          title={t('folders.newAlbumTitle', { parent: dialog.parentName })}
          confirmLabel={t('common.create')}
          validate={(v) => (siblingsHaveName(dialog.parentId, v) ? t('folders.exists') : null)}
          onSubmit={(v) => createAlbum(v, dialog.parentId)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'rename' && (
        <PromptDialog
          title={t('folders.renameTitle', { name: dialog.name })}
          initial={dialog.name}
          validate={(v) => {
            const parent = lib.folders.get(dialog.id)?.parentId
            return parent && siblingsHaveName(parent, v, dialog.id) ? t('folders.exists') : null
          }}
          onSubmit={(v) => renameFolder(dialog.id, v)}
          onClose={() => setDialog(null)}
        />
      )}
      {/* The title bar's 🔗: the photos selected, when there are; else the whole album or person. */}
      {(dialog?.kind === 'albumLink' || dialog?.kind === 'personLink') && !!selection?.length && (
        <SelectionLinkDialog ids={selection} defaultName={dialog.name} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'albumLink' && !selection?.length && <AlbumLinkDialog id={dialog.id} name={dialog.name} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'personLink' && !selection?.length && <PersonLinkDialog personId={dialog.id} name={dialog.name} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'move' && <MoveFolderDialog lib={lib} id={dialog.id} name={dialog.name} count={dialog.count} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'albumsSelect' &&
        (() => {
          const find = (list: typeof lib.categories): (typeof lib.categories)[number] | undefined => {
            for (const f of list) {
              if (f.id === dialog.id) return f
              const sub = find(f.children)
              if (sub) return sub
            }
          }
          const parent = find(lib.categories)
          return parent ? <AlbumsSelectDialog lib={lib} parent={parent} onClose={() => setDialog(null)} /> : null
        })()}
      {dialog?.kind === 'compress' && (
        <CompressDialog
          mode="manual"
          title={dialog.title}
          items={recsFor(dialog)}
          videosOnPhone={!!dialog.ids}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'backup' && (
        <DiskBackupDialog
          title={dialog.title}
          recs={recsFor(dialog)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportDialog
          lib={lib}
          destId={dialog.destId}
          initialFiles={dialog.files}
          fromShare={dialog.fromShare}
          categories={dialog.categories}
          albums={dialog.albums}
          diskRoot={dialog.diskRoot}
          yearFirst={dialog.yearFirst}
          onAlbumFinished={
            dialog.albums
              ? (name, r) => void markAlbum(name, r.inMyMedia, r.failed, dialog.albums!.find((a) => a.name === name)?.category ?? null)
              : undefined
          }
          onClose={() => {
            // Back to the folder imported album by album.
            if (dialog.albums) return setDialog({ kind: 'treeSuggest' })
            if (dialog.files && !dialog.categories) void clearSharedFiles()
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={t('folders.deleteTitle', { name: dialog.name })}
          text={dialog.count ? <DeleteWarning count={dialog.count} /> : t('folders.deleteEmpty')}
          confirmLabel={dialog.count ? t('folders.deleteButton', { count: dialog.count, shown: dialog.count.toLocaleString(i18n.language) }) : t('common.delete')}
          danger
          onConfirm={() => deleteFolder(dialog.id)}
          onClose={() => setDialog(null)}
        />
      )}
      {filters.categoryId !== PEOPLE && rootId && !readOnly && (
        <SelectionBar lib={lib} people={people} items={items} parentId={filters.albumId ?? (filters.categoryId && lib.folders.has(filters.categoryId) ? filters.categoryId : rootId)} />
      )}
      {sharedReadOnly && (
        <ConfirmDialog
          title={t('shareIn.readOnlyTitle')}
          text={t('shareIn.readOnlyText')}
          confirmLabel={t('library.backToMine')}
          onConfirm={() => {
            // The page opens again on the user's own library, the shared files still waiting.
            openLibrary(app().user!.email, null)
            return new Promise<void>(() => {})
          }}
          onClose={() => {
            setSharedReadOnly(false)
            void clearSharedFiles()
          }}
        />
      )}
      {personOpen && <PersonDialog people={people} personId={personOpen} onClose={() => setPersonOpen(null)} />}
      {!readOnly && <FacesIntro people={people} />}
    </div>
    </PersonDialogContext.Provider>
    </PeopleContext.Provider>
    </LibraryContext.Provider>
  )
}

const SIDEBAR_MIN = 180
const SIDEBAR_MAX = 600

/** Computer: the edge of the side menu, dragged to make it wider or narrower (double-click: default width). */
function SidebarResizer({ onWidth }: { onWidth: (w: number | null, done?: boolean) => void }) {
  const { t } = useTranslation()
  const widthAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const body = e.currentTarget.parentElement!.getBoundingClientRect()
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const w = rtl ? body.right - e.clientX : e.clientX - body.left
    return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)))
  }
  return (
    <div
      className="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('nav.resize')}
      title={t('nav.resize')}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) onWidth(widthAt(e))
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        e.currentTarget.releasePointerCapture(e.pointerId)
        onWidth(widthAt(e), true)
      }}
      onDoubleClick={() => onWidth(null, true)}
    />
  )
}

/** True while the slow connection mode is on (follows the connection and the setting). */
function useLowData(): boolean {
  const [on, setOn] = useState(lowData)
  useEffect(() => watchLowData(() => setOn(lowData())), [])
  return on
}

function TopBar() {
  const { t } = useTranslation()
  const fmt = useFormat()
  const sync = useApp((s) => s.sync)
  const lastSyncAt = useApp((s) => s.lastSyncAt)
  const indexing = useApp((s) => s.indexing)
  const compressing = useApp((s) => s.compressing)
  const moving = useApp((s) => s.moving)
  const working = useApp((s) => s.working)
  const set = useApp((s) => s.set)
  const readOnly = useApp((s) => s.readOnly)
  const shared = useApp((s) => s.shared)
  const online = useOnline()
  const lowDataOn = useLowData()
  const [lowDataOpen, setLowDataOpen] = useState(false)
  const user = useApp((s) => s.user)
  // Whether another account shares its MyMedia with this one (else no eye on one's own).
  const [othersShared, setOthersShared] = useState(false)
  useEffect(() => {
    let alive = true
    findSharedLibraries().then((l) => alive && setOthersShared(l.length > 0), () => undefined)
    return () => {
      alive = false
    }
  }, [user?.email])

  return (
    <header className="topbar">
      <button
        className="icon-btn"
        onClick={() =>
          // Phone: the menu slides over the photos. Computer: it is closed or opened, and stays so.
          window.matchMedia('(max-width: 800px)').matches
            ? set({ sidebarOpen: true })
            : app().updateSettings({ sidebarHidden: !app().settings.sidebarHidden })
        }
        aria-label={t('nav.menu')}
        title={t('nav.menu')}
      >
        <Menu />
      </button>
      <div className="title">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
        <span>{t('app.name')}</span>
        <WaitingCount />
      </div>
      {/* Another account's MyMedia is open: green, with whose it is (computer). */}
      {shared && (
        <button
          className="sync-info shared-badge on"
          onClick={() => set({ libraryOpen: true })}
          aria-label={t('library.title')}
          title={t(readOnly ? 'library.readOnlyHint' : 'library.sharedHint', { owner: shared.ownerName ?? shared.ownerEmail ?? '' })}
        >
          <Eye size={14} />
          <span className="only-desktop">
            {' '}
            {t(readOnly ? 'library.readOnlyOf' : 'library.sharedOf', { owner: shared.ownerName ?? shared.ownerEmail ?? '' })}
          </span>
        </button>
      )}
      {lowDataOn && (
        <button className="sync-info as-link" onClick={() => setLowDataOpen(true)} title={t('sync.lowDataHint')} aria-label={t('sync.lowData')}>
          <Snail size={14} />
          <span className="only-desktop"> {t('sync.lowData')}</span>
        </button>
      )}
      {lowDataOpen && <LowDataDialog onClose={() => setLowDataOpen(false)} />}
      {working && !indexing && (
        <span className="sync-info" aria-live="polite" title={t('classify.workingHint')}>
          <Loader2 size={14} className="spin" />
          <span className="only-desktop"> {t(working)}</span>
        </span>
      )}
      {moving > 0 && (
        <span className="sync-info" title={t('sync.movingHint')}>
          <FolderSync size={14} />
          <span className="only-desktop"> {t('sync.moving', { count: fmt.number(moving) })}</span>
          <span className="only-mobile-inline">{fmt.number(moving)}</span>
        </span>
      )}
      {compressing && (
        <>
          <span className="sync-info" aria-live="polite">
            <Minimize2 size={14} />
            <span className="only-desktop"> {t('compress.progress', { done: fmt.number(compressing.done + 1), total: fmt.number(compressing.total) })}</span>
            <span className="only-mobile-inline">{fmt.number(compressing.done + 1)}/{fmt.number(compressing.total)}</span>
          </span>
          <button className="icon-btn small" onClick={cancelCompression} aria-label={t('common.cancel')} title={t('common.cancel')}>
            <X size={16} />
          </button>
        </>
      )}
      {indexing && !compressing && (
        // Only the brain (it took the width of the photos): filled as it advances; the count and Pause are in the window it opens.
        <button
          className="learning-pill"
          aria-live="polite"
          aria-label={t('classify.learning', { done: fmt.number(indexing.done), total: fmt.number(indexing.total) })}
          title={`${t('classify.learning', { done: fmt.number(indexing.done), total: fmt.number(indexing.total) })}\n${t('classify.learningHint')}`}
          onClick={() => set({ statsOpen: true })}
          style={{ '--pct': `${indexing.total ? Math.round((indexing.done / indexing.total) * 100) : 0}%` } as React.CSSProperties}
        >
          <Brain size={16} className="pulse" />
        </button>
      )}
      {sync ? (
        <>
          <button className="sync-info as-link" aria-live="polite" onClick={() => set({ activityOpen: true })} title={t('activity.title')}>
            <RefreshCw size={14} className="spin" />
            <span className="only-desktop"> {t(sync.step, { done: fmt.number(sync.done), total: fmt.number(sync.total) })}</span>
            {/* Phone: the count only, small (with "/ total" it widened the bar and moved the buttons). */}
            <span className="only-mobile-inline sync-count">{sync.done && sync.step !== 'sync.checkingPages' ? fmt.number(sync.done) : ''}</span>
          </button>
          <button className="icon-btn small" onClick={cancelSync} aria-label={t('sync.cancel')} title={t('sync.cancel')}>
            <X size={18} />
          </button>
        </>
      ) : (
        <>
          <button className="sync-info as-link only-desktop" onClick={() => set({ activityOpen: true })} title={t('activity.title')}>
            {lastSyncAt ? t('sync.lastSync', { time: fmt.time(lastSyncAt) }) : ''}
          </button>
          <button
            className="btn"
            onClick={() => {
              void syncNow()
              set({ activityOpen: true })
            }}
            disabled={!online}
            title={t('gallery.loadNew')}
          >
            <RefreshCw size={16} />
            <span className="only-desktop">{t('gallery.loadNew')}</span>
          </button>
        </>
      )}

      <SpeedButton />
      {/* Phone: in the second line, after the count. */}
      <button className="icon-btn only-desktop" onClick={() => set({ helpOpen: true })} aria-label={t('nav.help')} title={t('nav.help')}>
        <CircleHelp />
      </button>
      {!readOnly && (
        <button className="icon-btn shop-btn" onClick={() => set({ shopOpen: true })} aria-label={t('nav.shop')} title={t('nav.shop')}>
          <Store />
        </button>
      )}
      <button className="icon-btn" onClick={() => set({ settingsOpen: true })} aria-label={t('nav.settings')} title={t('nav.settings')}>
        <SettingsIcon />
      </button>
      {/* One's own MyMedia, others share theirs: a grey eye next to the account to open them. */}
      {!shared && othersShared && (
        <button className="icon-btn library-btn" onClick={() => set({ libraryOpen: true })} aria-label={t('library.title')} title={t('library.title')}>
          <Eye />
        </button>
      )}
      <AccountButton />
    </header>
  )
}

/**
 * The account photo: with several accounts used on this device, their list
 * (one tap opens MyMedia on it); with one, the account panel straight away.
 */
function AccountButton() {
  const { t } = useTranslation()
  const user = useApp((s) => s.user)
  const set = useApp((s) => s.set)
  const [accounts, setAccounts] = useState<User[]>([])
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    knownAccounts().then((l) => alive && setAccounts(l), () => undefined)
    return () => {
      alive = false
    }
  }, [user?.email])
  const me = user?.email.toLowerCase()
  const others = accounts.filter((a) => a.email.toLowerCase() !== me)
  const avatar = (u: User | null, big = false) =>
    u?.photo ? <img className={`avatar${big ? ' mid' : ''}`} src={u.photo} alt="" referrerPolicy="no-referrer" /> : <UserRound />
  return (
    <span className="account-menu-anchor">
      <button
        className="icon-btn"
        onClick={() => (others.length ? setOpen(!open) : set({ accountOpen: true }))}
        aria-label={t('nav.account')}
        aria-expanded={others.length ? open : undefined}
        title={user?.email ?? t('nav.account')}
      >
        {avatar(user)}
      </button>
      {open && (
        <>
          <div className="account-menu-backdrop" onClick={() => setOpen(false)} />
          <div className="account-menu" role="menu">
            <button role="menuitem" onClick={() => (setOpen(false), set({ accountOpen: true }))}>
              {avatar(user, true)}
              <span>
                {user?.name && <strong>{user.name}</strong>}
                <span className="hint" dir="ltr">{user?.email}</span>
              </span>
              <Check size={16} />
            </button>
            {others.map((a) => (
              <button key={a.email} role="menuitem" onClick={() => auth.switchTo(a.email)}>
                {avatar(a, true)}
                <span>
                  {a.name && <strong>{a.name}</strong>}
                  <span className="hint" dir="ltr">{a.email}</span>
                </span>
              </button>
            ))}
            <button role="menuitem" onClick={() => auth.signIn(true)}>
              <UserPlus size={20} />
              <span>{t('auth.switchAccount')}</span>
            </button>
          </div>
        </>
      )}
    </span>
  )
}

function Banners() {
  const { t } = useTranslation()
  const status = useAuthStatus()
  const authError = useAuthError()
  const online = useOnline()
  const readOnly = useApp((s) => s.readOnly)
  const error = useApp((s) => s.error)
  const set = useApp((s) => s.set)
  return (
    <div>
      {!online && (
        <div className="banner offline" role="status">
          <CloudOff size={18} />
          <div className="grow">{t(readOnly ? 'offline.bannerView' : hasCamera() ? 'offline.bannerPhone' : 'offline.banner')}</div>
        </div>
      )}
      {/* Google cannot be asked without a network. */}
      {online && status === 'needsReconnect' && (
        <div className="banner reconnect" role="alert">
          <div className="grow">
            <strong>{t('auth.reconnectTitle')}</strong>
            {authError === 'popup_failed_to_open' ? t('auth.popupBlocked') : t('auth.reconnectText')}
          </div>
          <button className="btn primary" onClick={() => auth.signIn()}>
            {t('auth.reconnect')}
          </button>
        </div>
      )}
      <MoveToProBanner />
      {error && (
        <div className="banner" role="alert">
          <div className="grow">{t(error)}</div>
          <button className="icon-btn small" onClick={() => set({ error: null })} aria-label={t('common.close')}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The server moved this account from the "MyMedia" project to MyMedia Pro: once its notes are copied
 * where MyMedia Pro reads them, one click reconnects it there (Google's window, then the app starts again).
 */
function MoveToProBanner() {
  const { t } = useTranslation()
  const move = useMoveToPro()
  const user = useApp((s) => s.user)
  const rootId = useApp((s) => s.rootId)
  const [ready, setReady] = useState<boolean | null>(null)
  useEffect(() => {
    if (!move || !rootId) return
    let alive = true
    setReady(null)
    notesAllPublic().then(
      (ok) => alive && setReady(ok),
      () => alive && setReady(false),
    )
    return () => {
      alive = false
    }
  }, [move, rootId])
  if (!move || !user) return null
  return (
    <div className="banner" role="status">
      <div className="grow">
        <strong>{t('door.moveTitle')}</strong> {ready ? t('door.moveText') : ready === null ? t('door.movePreparing') : t('door.moveLater')}
        {ready && <div className="hint">{t('door.warning')}</div>}
      </div>
      {ready ? (
        <button className="btn primary" onClick={() => auth.upgrade(user.email, 'pro')}>
          {t('door.moveButton')}
        </button>
      ) : (
        ready === null && <Loader2 size={18} className="spin" />
      )}
    </div>
  )
}

interface ToolbarProps {
  lib: Library
  people: People
  count: number
  /** Bytes of the media shown. */
  size: number
  onDialog: (d: DialogState) => void
  /** Add and Compress, when the search line is not shown. */
  actions?: React.ReactNode
}

/**
 * One row: [title + folder actions] [view, sort, type] … count … [Add, Compress].
 * Logical order: in Hebrew the whole row is mirrored automatically.
 */
function Toolbar({ lib, people, count, size, onDialog, actions }: ToolbarProps) {
  const { t } = useTranslation()
  const fmt = useFormat()
  const provenance = useProvenanceLabel()
  const filters = useApp((s) => s.filters)
  const setFilters = useApp((s) => s.setFilters)
  const settings = useApp((s) => s.settings)
  const updateSettings = useApp((s) => s.updateSettings)
  const selectedCount = useApp((s) => s.selection?.length ?? 0)
  const readOnly = useApp((s) => s.readOnly)
  const hidden = !!settings.controlsHidden
  const toggle = () => updateSettings({ controlsHidden: !hidden })

  const special =
    filters.categoryId === UNFILED || filters.categoryId === TO_CLASSIFY || filters.categoryId === AUTO || filters.categoryId === PEOPLE || filters.categoryId === MISFILED || filters.categoryId === DUPLICATES || filters.categoryId === BLURRY || !!filters.personId || !!filters.provenance
  const folderId = filters.albumId ?? (!special ? filters.categoryId : null)
  const folder = folderId ? lib.folders.get(folderId) : undefined
  const folderInfo = useMemo(() => {
    if (!folder) return undefined
    const find = (list: typeof lib.categories): (typeof lib.categories)[number] | undefined => {
      for (const f of list) {
        if (f.id === folder.id) return f
        const sub = find(f.children)
        if (sub) return sub
      }
    }
    return find(lib.categories)
  }, [folder, lib])
  const folderCount = folderInfo?.count ?? 0

  const person = filters.personId ? people.byId.get(filters.personId) : undefined
  const title = person
    ? (person.name ?? t('faces.unnamed'))
    : filters.provenance
      ? provenance.title(lib, filters.provenance)
      : filters.categoryId === PEOPLE
      ? t('faces.people')
      : filters.categoryId === MISFILED
      ? t('misfiled.title')
      : filters.categoryId === DUPLICATES
      ? t('cleanup.duplicates')
      : filters.categoryId === BLURRY
      ? t('cleanup.blurry')
      : filters.categoryId === UNFILED
      ? t('nav.unfiled')
      : filters.categoryId === TO_CLASSIFY
        ? t('classify.toClassify')
        : filters.categoryId === AUTO
          ? t('classify.autoView')
          : folder
            ? folder.name
            : t('nav.allMedia')


  if (filters.categoryId === PEOPLE || filters.categoryId === DUPLICATES || filters.categoryId === BLURRY) {
    return (
      <div className="toolbar">
        <h1>
          <bdi>{title === t('nav.allMedia') ? <AllMediaLabel /> : title}</bdi>
        </h1>
        <button className="icon-btn small only-mobile" onClick={() => app().set({ helpOpen: true })} aria-label={t('nav.help')} title={t('nav.help')}>
          <CircleHelp size={26} />
        </button>
      </div>
    )
  }

  const showTitle = special || !!folder
  // Folded (more room for the photos while sorting): only a small button over the photos to open it again.
  if (hidden)
    return (
      <button className="icon-btn small tools-reopen" onClick={toggle} aria-label={t('gallery.showTools')} title={t('gallery.showTools')}>
        {/* A search still applies while folded: shown, so the missing photos are not a surprise. */}
        {filters.query && <Search size={14} />}
        <ChevronDown size={20} />
      </button>
    )
  return (
    <div className="toolbar">
      {showTitle && (
      <div className="toolbar-title">
        <h1>
          <bdi>{title === t('nav.allMedia') ? <AllMediaLabel /> : title}</bdi>
        </h1>
      {folder && !readOnly && (
        <span className="row">
          <button
            className="icon-btn small"
            title={t('common.rename')}
            aria-label={t('common.rename')}
            onClick={() => onDialog({ kind: 'rename', id: folder.id, name: folder.name })}
          >
            <Pencil size={18} />
          </button>
          <button
            className="icon-btn small"
            title={selectedCount ? t('share.selectionTitle', { count: selectedCount }) : t('share.albumButton')}
            aria-label={selectedCount ? t('share.selectionTitle', { count: selectedCount }) : t('share.albumButton')}
            onClick={() => onDialog({ kind: 'albumLink', id: folder.id, name: folder.name })}
          >
            <Link2 size={18} />
          </button>
          <button
            className="icon-btn small"
            title={t('nav.newAlbum')}
            aria-label={t('nav.newAlbum')}
            onClick={() => onDialog({ kind: 'newAlbum', parentId: folder.id, parentName: folder.name })}
          >
            <FolderPlus size={18} />
          </button>
          <button
            className="icon-btn small"
            title={t('folders.move')}
            aria-label={t('folders.move')}
            onClick={() => onDialog({ kind: 'move', id: folder.id, name: folder.name, count: folderCount })}
          >
            <FolderInput size={18} />
          </button>
          <NoAutoButton key={folder.id} folder={folder} folders={lib.folders} />
          {!!folderInfo?.children.length && (
            <button
              className="icon-btn small"
              title={t('albumsSelect.button')}
              aria-label={t('albumsSelect.button')}
              onClick={() => onDialog({ kind: 'albumsSelect', id: folder.id })}
            >
              <ListChecks size={18} />
            </button>
          )}
          <button
            className="icon-btn small"
            title={t('common.delete')}
            aria-label={t('common.delete')}
            onClick={() => onDialog({ kind: 'delete', id: folder.id, name: folder.name, count: folderCount })}
          >
            <Trash2 size={18} />
          </button>
        </span>
      )}
      {person?.name && !readOnly && (
        <span className="row">
          <button
            className="icon-btn small"
            title={selectedCount ? t('share.selectionTitle', { count: selectedCount }) : t('share.personButton')}
            aria-label={selectedCount ? t('share.selectionTitle', { count: selectedCount }) : t('share.personButton')}
            onClick={() => onDialog({ kind: 'personLink', id: person.id, name: person.name! })}
          >
            <Link2 size={18} />
          </button>
        </span>
      )}
      </div>
      )}
      <div className="toolbar-controls">
      <select
        aria-label={t('gallery.groupBy')}
        title={t('gallery.groupBy')}
        value={settings.view}
        onChange={(e) => updateSettings({ view: e.target.value as typeof settings.view })}
      >
        <option value="grid">{t('gallery.viewGrid')}</option>
        <option value="albums">{t('gallery.viewAlbums')}</option>
        <option value="years">{t('gallery.viewYears')}</option>
        <option value="months">{t('gallery.viewMonths')}</option>
        <option value="days">{t('gallery.viewDays')}</option>
      </select>
      <select
        aria-label={t('gallery.sort')}
        value={settings.sort}
        onChange={(e) => updateSettings({ sort: e.target.value as typeof settings.sort })}
      >
        <option value="newest">{t('gallery.sortNewest')}</option>
        <option value="oldest">{t('gallery.sortOldest')}</option>
        <option value="name">{t('gallery.sortName')}</option>
        <option value="largest">{t('gallery.sortLargest')}</option>
        <option value="smallest">{t('gallery.sortSmallest')}</option>
      </select>
      <select
        aria-label={t('gallery.type')}
        value={filters.type}
        onChange={(e) => setFilters({ type: e.target.value as typeof filters.type })}
      >
        <option value="all">{t('gallery.typeAll')}</option>
        <option value="photo">{t('gallery.typePhoto')}</option>
        <option value="video">{t('gallery.typeVideo')}</option>
        <option value="document">{t('gallery.typeDocument')}</option>
        <option value="audio">{t('gallery.typeAudio')}</option>
      </select>
      <span className="result-count" title={t('gallery.count', { count })}>
        {t('gallery.count', { count })}
        {size > 0 && <span className="result-size">{fmt.bytes(size)}</span>}
      </span>
      <button className="icon-btn small only-mobile" onClick={() => app().set({ helpOpen: true })} aria-label={t('nav.help')} title={t('nav.help')}>
        <CircleHelp size={26} />
      </button>
      <span className="grow" />
      {actions}
      <button className="icon-btn small" onClick={toggle} aria-label={t('gallery.hideTools')} title={t('gallery.hideTools')}>
        <ChevronUp size={20} />
      </button>
      </div>
    </div>
  )
}

/** "Put nothing here automatically", for the open category or album. */
function NoAutoButton({ folder, folders }: { folder: FolderNode; folders: Map<string, FolderNode> }) {
  const { t } = useTranslation()
  const rootId = useApp((s) => s.rootId)
  const [busy, setBusy] = useState(false)
  const [told, setTold] = useState<{ kind: 'set' | 'removed' | 'from'; name: string } | null>(null)
  // Asked on the category (or album) that holds it: changed there.
  const from = folderChain(folder.id, folders, rootId ?? '')?.find((f) => f.noAuto && f.id !== folder.id)
  const on = !!folder.noAuto || !!from
  const label = from ? t('folders.noAutoFrom', { name: from.name }) : t(on ? 'folders.noAutoOn' : 'folders.noAuto')
  const change = async (target: FolderNode, noAuto: boolean) => {
    setBusy(true)
    try {
      await setNoAuto(target.id, noAuto)
      setTold({ kind: noAuto ? 'set' : 'removed', name: target.name })
    } catch (e) {
      app().set({ toast: { key: 'folders.noAutoFailed' } })
      console.warn('[MyMedia] automatic sorting choice not saved', e)
    } finally {
      setBusy(false)
    }
  }
  // Told in words too: a phone shows no tooltip.
  const toggle = () => (from ? setTold({ kind: 'from', name: from.name }) : void change(folder, !on))
  return (
    <>
      <button className={`icon-btn small ${on ? 'no-auto-on' : ''}`} disabled={busy} aria-pressed={on} title={label} aria-label={label} onClick={toggle}>
        {busy ? <Loader2 size={18} className="spin" /> : <FolderLock size={18} />}
      </button>
      {told &&
        createPortal(
          <Modal closeButton title={t(told.kind === 'removed' ? 'folders.noAutoRemovedTitle' : 'folders.noAutoSetTitle')} onClose={() => setTold(null)}>
            <p>{t(told.kind === 'set' ? 'folders.noAutoSet' : told.kind === 'removed' ? 'folders.noAutoRemoved' : 'folders.noAutoFromText', { name: told.name, album: folder.name })}</p>
            {told.kind === 'set' && (
              <p className="hint">
                <FolderLock size={16} /> {t('folders.noAutoSetUndo')}
              </p>
            )}
            {told.kind === 'from' && from && (
              <>
                <p className="hint">{t('folders.noAutoFromHint', { name: from.name, album: folder.name })}</p>
                <div className="actions">
                  <button type="button" className="btn primary" disabled={busy} onClick={() => void change(from, false)}>
                    {busy && <Loader2 size={16} className="spin" />} {t('folders.noAutoFromButton', { name: from.name })}
                  </button>
                </div>
              </>
            )}
          </Modal>,
          document.body,
        )}
    </>
  )
}

function Toast() {
  const { t } = useTranslation()
  const fmt = useFormat()
  const toast = useApp((s) => s.toast)
  const set = useApp((s) => s.set)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => set({ toast: null }), 8000)
    return () => clearTimeout(timer)
  }, [toast, set])
  if (!toast) return null
  return (
    <div className="toast" role="status">
      {t(toast.key, { count: toast.count, saved: toast.bytes != null ? fmt.bytes(toast.bytes) : undefined, detail: toast.detail ?? '' })}
      <button className="icon-btn small" onClick={() => set({ toast: null })} aria-label={t('common.close')}>
        <X size={16} />
      </button>
    </div>
  )
}

/** A button of the top bar shown inside a sentence, looking as it does there (icon alone when the bar has no room for its name). */
function InlineButton({ icon, label, primary, onClick, children }: { icon: React.ReactNode; label: string; primary?: boolean; onClick: () => void; children?: React.ReactNode }) {
  return (
    <button className={`btn inline-btn ${primary ? 'primary' : ''}`} onClick={onClick} title={label} aria-label={label}>
      {icon} <span className="only-desktop">{children}</span>
    </button>
  )
}

export function EmptyState({ first, onAdd }: { first: boolean; onAdd?: () => void }) {
  const { t } = useTranslation()
  const sync = useApp((s) => s.sync)
  const shared = useApp((s) => s.shared)
  const rootName = app().settings.rootName
  // Nothing here yet because the library is being read for the first time (thousands of files: a while).
  if (first && sync)
    return (
      <div className="empty first-load" role="status">
        <Loader2 size={72} className="spin" />
        {/* Same height at every step: the lines below do not move when the counter goes. */}
        <div className="first-load-progress">
          {sync.step === 'sync.scanning' && sync.total > 0 ? (
            <>
              <p className="first-load-step">
                {shared ? t('sync.scanningShared', { name: shared.ownerName || shared.ownerEmail || '' }) : t('sync.scanningOf')}
              </p>
              {/* One line, left to right in Hebrew too: "done / total". */}
              <p className="first-load-count" dir="ltr">
                {sync.done} / {sync.total}
              </p>
              <progress max={sync.total} value={sync.done} />
            </>
          ) : (
            <p className="first-load-step">{t(sync.step, { done: sync.done, total: sync.total })}</p>
          )}
        </div>
        <p>{t('sync.firstLoadOnce')}</p>
        <p className="hint">{t('sync.firstLoadHint')}</p>
      </div>
    )
  return (
    <div className="empty">
      <p className="empty-title">{t('gallery.empty')}</p>
      {onAdd && (
        <>
          <p>
            <Trans i18nKey="gallery.emptyHint" components={{ add: <InlineButton icon={<ImagePlus size={20} />} label={t('import.button')} primary onClick={onAdd} /> }} />
          </p>
          <p className="empty-more">
            <Trans
              i18nKey="gallery.emptyHintDrive"
              values={{ name: rootName }}
              components={{ load: <InlineButton icon={<RefreshCw size={18} />} label={t('gallery.loadNew')} onClick={() => void syncNow()} /> }}
            />
          </p>
        </>
      )}
    </div>
  )
}
