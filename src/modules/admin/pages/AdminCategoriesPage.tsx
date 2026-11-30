import { ImagePlusIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { createToastManager, Toaster } from '@/components/ui/toast'
import { CategoryEditor } from '@/modules/admin/components/CategoryEditor'
import { RetryButton } from '@/modules/admin/components/RetryButton'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import {
  getErrorMessage,
  platformCategoriesService,
  type PlatformBusinessType,
  type PlatformCategory,
  type PlatformPage,
} from '@/shared/api'
import { Badge, Button, LoadError, SearchField, Spinner } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const PAGE_SIZES = [10, 25, 50] as const

const selectClass =
  'h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[var(--md-ink)] outline-none focus:border-[var(--md-green-600)] focus:ring-3 focus:ring-[var(--md-green-600)]/15'

function CategoryRow({ category, onOpen }: { category: PlatformCategory; onOpen: () => void }) {
  const frame = 'block size-14 shrink-0 overflow-hidden rounded-xl'
  return (
    <li aria-label={category.name}>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full cursor-pointer items-center gap-3 rounded-xl py-3 text-left outline-none hover:bg-[var(--vc-tint)]/50 focus-visible:ring-3 focus-visible:ring-ring/60 sm:gap-4"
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
            {category.businessType ? <span>{category.businessType}</span> : null}
            {category.imageUrl ? null : <Badge tone="warning">Needs image</Badge>}
            {category.description ? null : <Badge tone="warning">Needs description</Badge>}
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * The platform categories, a page at a time: a business type filter, a name filter over the
 * loaded page (the list endpoint has no name search), and an editor for each category's image
 * and description.
 *
 * The business type lives in the address (`businessType`), so a link can open the screen filtered.
 */
export function AdminCategoriesPage() {
  const [params, setParams] = useSearchParams()
  const requestedType = Number(params.get('businessType'))
  const businessTypeId = Number.isSafeInteger(requestedType) && requestedType > 0 ? requestedType : undefined

  const [businessTypes, setBusinessTypes] = useState<PlatformBusinessType[] | null>(null)
  const [businessTypesFailed, setBusinessTypesFailed] = useState(false)
  const [businessTypesToken, setBusinessTypesToken] = useState(0)

  const [nameFilter, setNameFilter] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])

  const [categories, setCategories] = useState<PlatformPage<PlatformCategory> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const [editing, setEditing] = useState<PlatformCategory | null>(null)
  const [toasts] = useState(() => createToastManager())

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setBusinessTypesFailed(false)
    void platformCategoriesService
      .listBusinessTypes({ signal: controller.signal })
      .then((list) => {
        if (!cancelled) setBusinessTypes(list)
      })
      .catch(() => {
        if (!cancelled) setBusinessTypesFailed(true)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [businessTypesToken])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void platformCategoriesService
      .list(
        { page, pageSize, ...(businessTypeId === undefined ? {} : { businessTypeId }) },
        { signal: controller.signal },
      )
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
  }, [page, pageSize, businessTypeId, reloadToken])

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  function chooseBusinessType(value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set('businessType', value)
    else next.delete('businessType')
    setParams(next, { replace: true })
    setPage(0)
  }

  /** Shows a saved change on the category's row without reading the page again. */
  function updateRow(id: number, change: Partial<PlatformCategory>) {
    setCategories((current) =>
      current && { ...current, items: current.items.map((item) => (item.id === id ? { ...item, ...change } : item)) })
  }

  const confirmSaved = (title: string) => {
    toasts.add({ title, type: 'success', timeout: 3000, priority: 'low' })
  }

  const totalPages = Math.max(1, categories?.totalPages ?? 1)
  const needle = nameFilter.trim().toLowerCase()
  const shown = categories?.items.filter((item) => !needle || item.name.toLowerCase().includes(needle)) ?? []

  return (
    <>
      <DashboardPanel
        title="Platform categories"
        action={loading && categories !== null ? <Spinner label="Updating categories" /> : null}
      >
        <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <div className="grid gap-1 text-xs font-semibold text-[var(--md-muted)]">
            <label className="grid gap-1">
              Business type
              <select
                className={selectClass}
                value={businessTypeId ?? ''}
                onChange={(event) => chooseBusinessType(event.target.value)}
              >
                <option value="">All business types</option>
                {businessTypes?.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
                {/* Kept selectable while the list loads or when the address names one it lacks. */}
                {businessTypeId !== undefined && !businessTypes?.some((type) => type.id === businessTypeId) ? (
                  <option value={businessTypeId}>Business type {businessTypeId}</option>
                ) : null}
              </select>
            </label>
            {businessTypesFailed ? (
              <p className="flex items-baseline gap-2 font-normal">
                Business types unavailable
                <RetryButton label="Retry the business types" onRetry={() => setBusinessTypesToken((token) => token + 1)} />
              </p>
            ) : null}
          </div>
          <SearchField
            className="self-end"
            value={nameFilter}
            onChange={setNameFilter}
            placeholder="Filter this page by name…"
            aria-label="Filter this page by name"
            minChars={1}
          />
        </div>

        <div className="mt-3.5">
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
                    <span className="mb-1 block font-semibold text-[var(--md-ink)]">No categories match</span>
                    {needle ? 'The name filter covers this page only. Try another page or business type.' : 'Try another business type.'}
                  </p>
                )}
              </div>
            </>
          )}

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--vc-edge)] pt-3.5">
            <label className="flex items-center gap-2 text-sm text-[var(--md-muted)]">
              Rows per page
              <select
                className={cn(selectClass, 'h-9 max-sm:h-11')}
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value))
                  setPage(0)
                }}
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full bg-white max-sm:h-11"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span className="vc-num text-sm text-[var(--md-muted)]">
                Page {page + 1} of {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full bg-white max-sm:h-11"
                disabled={page >= totalPages - 1}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      </DashboardPanel>
      <CategoryEditor
        category={editing}
        onClose={() => setEditing(null)}
        onImageSaved={(category, url) => {
          updateRow(category.id, { imageUrl: url })
          confirmSaved(`${category.name} image saved.`)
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
