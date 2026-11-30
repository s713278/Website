import { ImagePlusIcon } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { createToastManager, Toaster } from '@/components/ui/toast'
import { RetryButton } from '@/modules/admin/components/RetryButton'
import { ADMIN_PRODUCT_EDITOR_COPY, platformProductDetailsSource } from '@/modules/admin/lib/admin-product-editor'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { ProductDetailsEditor, type EditedProduct } from '@/shared/components/ProductDetailsEditor'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import {
  getErrorMessage,
  platformCategoriesService,
  platformProductsService,
  type PlatformCategory,
  type PlatformPage,
  type PlatformProductRow,
  type PlatformProductStats,
} from '@/shared/api'
import { Badge, Button, LoadError, SearchField, Spinner } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const PAGE_SIZES = [10, 25, 50] as const
const SEARCH_DELAY_MS = 300

/** A filter that narrows the list; pressed while on. */
function FilterToggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={cn(
        'inline-flex h-9 items-center rounded-full border px-3.5 text-sm font-semibold transition-colors motion-reduce:transition-none max-sm:h-11',
        on
          ? 'border-[var(--vc-tint-line)] bg-[var(--vc-tint)] text-[var(--vc-tint-ink)]'
          : 'border-[var(--md-border)] bg-white text-slate-600 hover:border-[var(--vc-tint-line)] hover:text-[var(--vc-tint-ink)]',
      )}
    >
      {label}
    </button>
  )
}

const selectClass =
  'h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[var(--md-ink)] outline-none focus:border-[var(--md-green-600)] focus:ring-3 focus:ring-[var(--md-green-600)]/15'

/** The category's counts. A count the backend did not send is left out, never guessed. */
function Counts({ category, stats, failed, onRetry }: {
  category: PlatformCategory
  stats: PlatformProductStats | null
  failed: boolean
  onRetry: () => void
}) {
  if (failed) {
    return (
      <p className="flex items-baseline gap-2 text-sm text-[var(--md-muted)]">
        Counts unavailable
        <RetryButton label="Retry the counts" onRetry={onRetry} />
      </p>
    )
  }
  if (!stats) return <Spinner label="Loading counts" />
  const tiles = [
    { value: stats.total, label: 'products' },
    { value: stats.needsPhoto, label: 'need a photo' },
    { value: stats.needsFeatures, label: 'need features' },
  ].filter((tile): tile is { value: number; label: string } => tile.value !== null)

  return (
    <ul aria-label={`${category.name} counts`} className="flex flex-wrap gap-2">
      {tiles.map((tile) => (
        <li
          key={tile.label}
          className="rounded-full border border-[var(--vc-tint-line)] bg-[var(--vc-tint)] px-3 py-1 text-sm text-[var(--vc-tint-ink)]"
        >
          <strong className="vc-num font-bold">{tile.value}</strong> {tile.label}
        </li>
      ))}
    </ul>
  )
}

function ProductRow({ product, onOpen }: { product: PlatformProductRow; onOpen: () => void }) {
  const frame = 'block size-14 shrink-0 overflow-hidden rounded-xl'
  const marksId = useId()
  return (
    <li aria-label={product.name}>
      {/* The whole row opens the editor; its marks describe the button. */}
      <button
        type="button"
        aria-label={`Edit ${product.name}`}
        aria-describedby={marksId}
        className="flex w-full cursor-pointer items-center gap-3 rounded-xl py-3 text-left outline-none transition-colors hover:bg-[var(--vc-tint)] focus-visible:ring-3 focus-visible:ring-ring/60 motion-reduce:transition-none sm:gap-4"
        onClick={onOpen}
      >
        {product.imageUrl ? (
          <img
            src={product.imageUrl}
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
        <span className="block min-w-0">
          <span className="font-display block leading-snug font-semibold [overflow-wrap:anywhere]">{product.name}</span>
          <span
            id={marksId}
            className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--md-muted)]"
          >
            {product.categoryName ? <span>{product.categoryName}</span> : null}
            {product.needsPhoto ? <Badge tone="warning">Needs photo</Badge> : null}
            {product.needsFeatures ? <Badge tone="warning">Needs features</Badge> : null}
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * The platform catalog, one platform category at a time: name search, the needs-photo and
 * needs-features filters, the category's counts, and paging. A row opens the shared product
 * editor on the product's catalog default; a chosen photo uploads at once.
 *
 * The category and both filters live in the address (`category`, `needsPhoto`,
 * `needsFeatures`), so a link can open the screen already filtered.
 */
export function AdminProductsPage() {
  const [params, setParams] = useSearchParams()
  const needsPhoto = params.get('needsPhoto') === '1'
  const needsFeatures = params.get('needsFeatures') === '1'

  const [categories, setCategories] = useState<PlatformCategory[] | null>(null)
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  const [categoriesToken, setCategoriesToken] = useState(0)

  const [search, setSearch] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])

  const [products, setProducts] = useState<PlatformPage<PlatformProductRow> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const [stats, setStats] = useState<PlatformProductStats | null>(null)
  const [statsFailed, setStatsFailed] = useState(false)
  const [statsToken, setStatsToken] = useState(0)

  const requestedId = Number(params.get('category'))
  const category = categories?.find((entry) => entry.id === requestedId) ?? categories?.[0] ?? null
  const categoryId = category?.id ?? null

  const [editing, setEditing] = useState<EditedProduct | null>(null)
  // One source per category: the details read and the save are addressed by category.
  const editorSource = useMemo(() => platformProductDetailsSource(categoryId ?? 0), [categoryId])
  const [toasts] = useState(() => createToastManager())
  const confirmSaved = (title: string) => {
    toasts.add({ title, type: 'success', timeout: 3000, priority: 'low' })
  }

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setCategoriesFailed(false)
    void platformCategoriesService
      .listAll({ signal: controller.signal })
      .then((list) => {
        if (!cancelled) setCategories(list)
      })
      .catch(() => {
        if (!cancelled) setCategoriesFailed(true)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [categoriesToken])

  // The search applies once typing pauses, and only when the words actually changed.
  useEffect(() => {
    const next = search.trim()
    if (next === keyword) return
    const id = window.setTimeout(() => {
      setKeyword(next)
      setPage(0)
    }, SEARCH_DELAY_MS)
    return () => window.clearTimeout(id)
  }, [search, keyword])

  useEffect(() => {
    if (categoryId === null) return
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void platformProductsService
      .list({ categoryId, page, pageSize, keyword, needsPhoto, needsFeatures }, { signal: controller.signal })
      .then((read) => {
        if (!cancelled) setProducts(read)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load the products'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [categoryId, page, pageSize, keyword, needsPhoto, needsFeatures, reloadToken])

  useEffect(() => {
    if (categoryId === null) return
    let cancelled = false
    const controller = new AbortController()
    setStats(null)
    setStatsFailed(false)
    void platformProductsService
      .getStats({ categoryId }, { signal: controller.signal })
      .then((read) => {
        if (!cancelled) setStats(read)
      })
      .catch(() => {
        if (!cancelled) setStatsFailed(true)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [categoryId, reloadToken, statsToken])

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  function openProduct(product: PlatformProductRow) {
    const { id, name } = product
    setEditing({
      productId: String(id),
      name,
      photoUrl: product.imageUrl,
      onPhotoSaved: (url) => {
        // Shown on the row at once; the reload brings the marks and counts up to date.
        setProducts((current) =>
          current && {
            ...current,
            items: current.items.map((item) => (item.id === id ? { ...item, imageUrl: url, needsPhoto: false } : item)),
          },
        )
        reload()
        confirmSaved(`${name} photo saved.`)
      },
    })
  }

  /** Changes the address's filters; any filter change returns to the first page. */
  function updateParams(change: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(change)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true })
    setPage(0)
  }

  if (categories === null || !category) {
    return (
      <DashboardPanel title="Platform products">
        {categoriesFailed ? (
          <LoadError message="Could not load the categories" onRetry={() => setCategoriesToken((token) => token + 1)} />
        ) : categories === null ? (
          <RowSkeleton label="Loading products" rowClassName="h-[5.25rem] rounded-xl" className="gap-2.5" />
        ) : (
          <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">No platform categories yet.</p>
        )}
      </DashboardPanel>
    )
  }

  const totalPages = Math.max(1, products?.totalPages ?? 1)

  return (
    <>
      <DashboardPanel
        title="Platform products"
        action={loading && products !== null ? <Spinner label="Updating products" /> : null}
      >
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
            <label className="grid gap-1 text-xs font-semibold text-[var(--md-muted)]">
              Category
              <select
                className={selectClass}
                value={category.id}
                onChange={(event) => updateParams({ category: event.target.value })}
              >
                {categories.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
            <SearchField
              className="self-end"
              value={search}
              onChange={setSearch}
              placeholder="Search product names…"
              aria-label="Search products"
              minChars={1}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <FilterToggle
                label="Needs photo"
                on={needsPhoto}
                onToggle={() => updateParams({ needsPhoto: needsPhoto ? null : '1' })}
              />
              <FilterToggle
                label="Needs features"
                on={needsFeatures}
                onToggle={() => updateParams({ needsFeatures: needsFeatures ? null : '1' })}
              />
            </div>
            <Counts
              category={category}
              stats={stats}
              failed={statsFailed}
              onRetry={() => setStatsToken((token) => token + 1)}
            />
          </div>
        </div>

        <div className="mt-3.5">
          {products === null ? (
            error ? (
              <LoadError message={error} onRetry={reload} />
            ) : (
              <RowSkeleton label="Loading products" rowClassName="h-[5.25rem] rounded-xl" className="gap-2.5" />
            )
          ) : (
            <>
              {error ? <LoadError message={error} onRetry={reload} className="mb-4" /> : null}
              <div
                aria-busy={loading || undefined}
                className={cn('transition-opacity motion-reduce:transition-none', loading && 'opacity-60')}
              >
                {products.items.length ? (
                  <ul className="vc-rows border-t border-[var(--vc-edge)]">
                    {products.items.map((product) => (
                      <ProductRow key={product.id} product={product} onOpen={() => openProduct(product)} />
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
                    <span className="mb-1 block font-semibold text-[var(--md-ink)]">No products match</span>
                    Try another category, search or filter.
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
      <ProductDetailsEditor
        source={editorSource}
        copy={ADMIN_PRODUCT_EDITOR_COPY}
        product={editing}
        uploadOnPick
        onClose={() => setEditing(null)}
        onSaved={(name) => {
          setEditing(null)
          reload()
          confirmSaved(`${name} details saved.`)
        }}
      />
      <Toaster toastManager={toasts} limit={1} />
    </>
  )
}
