import { ImagePlusIcon } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'
import { createToastManager, Toaster } from '@/components/ui/toast'
import { CategoryEditor } from '@/modules/admin/components/CategoryEditor'
import { CATALOG_FIELD_LABEL, CatalogTools, type CatalogStat } from '@/modules/admin/components/CatalogTools'
import { PagingFooter } from '@/shared/components/PagingFooter'
import { PAGE_SIZES } from '@/shared/lib/list-paging'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import {
  getErrorMessage,
  platformCategoriesService,
  type PlatformCategory,
} from '@/shared/api'
import { Badge, LoadError, SearchField, Spinner } from '@/shared/components'
import { LIST_ROW_HOVER } from '@/shared/lib/list-row-ui'
import { cn } from '@/shared/lib/utils'

function CategoryRow({ category, onOpen }: { category: PlatformCategory; onOpen: () => void }) {
  const frame = 'block size-14 shrink-0 overflow-hidden rounded-xl'
  return (
    <li aria-label={category.name}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(LIST_ROW_HOVER, 'flex w-[calc(100%+1rem)] items-center gap-3 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/60 sm:gap-4')}
      >
        {category.imageUrl ? (
          <img
            src={category.imageUrl}
            alt=""
            width={56}
            height={56}
            loading="lazy"
            className={cn(frame, 'bg-white object-cover ring-1 ring-[var(--vc-edge)]')}
          />
        ) : (
          <span
            aria-hidden
            className={cn(frame, 'grid place-items-center border border-dashed border-[var(--vc-tint-line)] bg-white text-[var(--md-muted)]')}
          >
            <ImagePlusIcon className="size-5" />
          </span>
        )}
        <span className="min-w-0">
          <span className="font-display block leading-snug font-semibold [overflow-wrap:anywhere]">{category.name}</span>
          <span className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--md-muted)]">
            {category.imageUrl ? null : <Badge tone="warning">Needs image</Badge>}
            {category.description ? null : <Badge tone="warning">Needs description</Badge>}
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * The platform categories: a search, the counts of categories that need an image or a
 * description (each also a filter), paging, and an editor for each category's image and
 * description. Categories are a flat global catalog (no business-type filter).
 *
 * The list endpoint has no name search, no "needs" filters and no counts, so the screen reads
 * every category once (one page of 100 holds them today) and searches, filters, counts and
 * pages in the browser.
 */
export function AdminCategoriesPage() {
  const [search, setSearch] = useState('')
  const searchId = useId()
  const [needsImage, setNeedsImage] = useState(false)
  const [needsDescription, setNeedsDescription] = useState(false)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])

  const [categories, setCategories] = useState<PlatformCategory[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const [editing, setEditing] = useState<PlatformCategory | null>(null)
  const [toasts] = useState(() => createToastManager())

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void platformCategoriesService
      .listAll({}, { signal: controller.signal })
      .then((read) => {
        if (!cancelled) setCategories(read)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load the categories'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [reloadToken])

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  /** Shows a saved change on the category's row without reading the list again. */
  function updateRow(id: number, change: Partial<PlatformCategory>) {
    setCategories((current) => current && current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }

  const confirmSaved = (title: string) => {
    toasts.add({ title, type: 'success', timeout: 3000, priority: 'low' })
  }

  const all = categories ?? []
  const needle = search.trim().toLowerCase()
  const matches = all.filter((item) =>
    (!needle || item.name.toLowerCase().includes(needle))
    && (!needsImage || !item.imageUrl)
    && (!needsDescription || !item.description))
  const totalPages = Math.max(1, Math.ceil(matches.length / pageSize))
  const currentPage = Math.min(page, totalPages - 1)
  // Keep the stored page in range when a save or a filter shrinks the list.
  useEffect(() => {
    if (page !== currentPage) setPage(currentPage)
  }, [page, currentPage])
  const shown = matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const filtered = !!needle || needsImage || needsDescription

  const stats: CatalogStat[] = !categories ? [] : [
    { count: all.length, label: all.length === 1 ? 'category' : 'categories' },
    {
      count: all.filter((item) => !item.imageUrl).length,
      label: 'need an image',
      need: true,
      filter: { on: needsImage, onToggle: () => { setNeedsImage((on) => !on); setPage(0) } },
    },
    {
      count: all.filter((item) => !item.description).length,
      label: 'need a description',
      need: true,
      filter: { on: needsDescription, onToggle: () => { setNeedsDescription((on) => !on); setPage(0) } },
    },
  ]

  return (
    <>
      <div className="grid gap-4">
        <CatalogTools
          lead="Set the one image and the description every store starts with."
          statsLabel="Category counts"
          stats={stats}
          statsNote={categories === null && !error ? <Spinner label="Loading counts" /> : null}
        >
          <div className={CATALOG_FIELD_LABEL}>
            <label htmlFor={searchId}>Search</label>
            <SearchField
              id={searchId}
              value={search}
              onChange={(value) => {
                setSearch(value)
                setPage(0)
              }}
              placeholder="Dairy or spices"
              aria-label="Search categories"
              minChars={1}
            />
          </div>
        </CatalogTools>

        <DashboardPanel
          title="Platform categories"
          action={loading && categories !== null ? <Spinner label="Updating categories" /> : null}
        >
          <div>
            {categories === null ? (
              error ? (
                <LoadError message={error} onRetry={reload} />
              ) : (
                <RowSkeleton label="Loading categories" rowClassName="h-[5.25rem] rounded-xl" className="gap-2.5" />
              )
            ) : (
              <>
                {error ? <LoadError message={error} onRetry={reload} className="mb-4" /> : null}
                <div
                  aria-busy={loading || undefined}
                  className={cn('transition-opacity motion-reduce:transition-none', loading && 'opacity-60')}
                >
                  {shown.length ? (
                    <ul className="vc-rows border-t border-[var(--vc-edge)]">
                      {shown.map((category) => (
                        <CategoryRow key={category.id} category={category} onOpen={() => setEditing(category)} />
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
                      <span className="mb-1 block font-semibold text-foreground">No categories match</span>
                      {filtered ? 'Try another search, or turn a filter off.' : 'No categories yet.'}
                    </p>
                  )}
                </div>
              </>
            )}

            <PagingFooter
              page={currentPage}
              totalPages={totalPages}
              pageSize={pageSize}
              onPage={setPage}
              onPageSize={(size) => {
                setPageSize(size)
                setPage(0)
              }}
            />
          </div>
        </DashboardPanel>
      </div>
      <CategoryEditor
        category={editing}
        onClose={() => setEditing(null)}
        onImageSaved={(category, url) => {
          updateRow(category.id, { imageUrl: url })
        }}
        onSaved={(category, description) => {
          updateRow(category.id, { description: description.trim() || null })
          setEditing(null)
          confirmSaved(`${category.name} details saved.`)
        }}
      />
      <Toaster toastManager={toasts} limit={1} />
    </>
  )
}
