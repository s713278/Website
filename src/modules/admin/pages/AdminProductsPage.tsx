import { ImagePlusIcon } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { createToastManager, Toaster } from '@/components/ui/toast'
import { CATALOG_FIELD_LABEL, CatalogTools, type CatalogStat } from '@/modules/admin/components/CatalogTools'
import { RetryButton } from '@/modules/admin/components/RetryButton'
import { ADMIN_PRODUCT_EDITOR_COPY, platformProductDetailsSource } from '@/modules/admin/lib/admin-product-editor'
import { PagingFooter } from '@/shared/components/PagingFooter'
import { LIST_SELECT_CLASS, PAGE_SIZES } from '@/shared/lib/list-paging'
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
import { Badge, LoadError, SearchField, Spinner } from '@/shared/components'
import { LIST_ROW_HOVER } from '@/shared/lib/list-row-ui'
import { cn } from '@/shared/lib/utils'

const SEARCH_DELAY_MS = 300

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
        className={cn(LIST_ROW_HOVER, 'flex w-[calc(100%+1rem)] items-center gap-3 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/60 sm:gap-4')}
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
 * The platform catalog, one platform category at a time (no "All categories" choice: products are
 * listed only per category, see API_GAPS "No platform product list across categories"): name
 * search, the needs-photo and needs-features filters, the category's counts, and paging. A row
 * opens the shared product editor on the product's catalog default; a chosen photo uploads with
 * Save.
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
  const searchId = useId()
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
  // A photo saved in the open editor whose save did not finish, so the marks and counts still
  // need reading again.
  const photoSaved = useRef(false)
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
      .listAll({}, { signal: controller.signal })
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
        // Shown on the row at once, even if the text then fails; a finished save reloads the
        // marks and counts, or closing the editor does when the text never saved.
        photoSaved.current = true
        setProducts((current) =>
          current && {
            ...current,
            items: current.items.map((item) => (item.id === id ? { ...item, imageUrl: url, needsPhoto: false } : item)),
          },
        )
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

  // The two "need" counts are the category's work left to do; each is also its filter.
  const statChips: CatalogStat[] = [
    ...(stats?.total == null ? [] : [{ count: stats.total, label: stats.total === 1 ? 'product' : 'products' }]),
    {
      count: stats?.needsPhoto ?? null,
      label: 'need a photo',
      need: true,
      filter: { on: needsPhoto, onToggle: () => updateParams({ needsPhoto: needsPhoto ? null : '1' }) },
    },
    {
      count: stats?.needsFeatures ?? null,
      label: 'need features',
      need: true,
      filter: { on: needsFeatures, onToggle: () => updateParams({ needsFeatures: needsFeatures ? null : '1' }) },
    },
  ]

  return (
    <>
      <div className="grid gap-4">
        <CatalogTools
          lead="Set the main photo and features every store starts with. A shop can replace both, and still sets its own price."
          statsLabel={`${category.name} counts`}
          stats={statChips}
          statsNote={statsFailed ? (
            <p className="flex items-baseline gap-2 text-sm text-[var(--md-muted)]">
              Counts unavailable
              <RetryButton label="Retry the counts" onRetry={() => setStatsToken((token) => token + 1)} />
            </p>
          ) : stats === null ? <Spinner label="Loading counts" /> : null}
        >
          <div className={CATALOG_FIELD_LABEL}>
            <label htmlFor={searchId}>Search</label>
            <SearchField
              id={searchId}
              value={search}
              onChange={setSearch}
              placeholder="Tomato or paneer"
              aria-label="Search products"
              minChars={1}
            />
          </div>
          <label className={CATALOG_FIELD_LABEL}>
            Category
            <select
              className={cn(LIST_SELECT_CLASS, 'font-normal')}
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
        </CatalogTools>

        <DashboardPanel
          title="Platform products"
          action={loading && products !== null ? <Spinner label="Updating products" /> : null}
        >
          <div>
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
                      <span className="mb-1 block font-semibold text-foreground">No products match</span>
                      Try another category, search or filter.
                    </p>
                  )}
                </div>
              </>
            )}

            <PagingFooter
              page={page}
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
      <ProductDetailsEditor
        source={editorSource}
        copy={ADMIN_PRODUCT_EDITOR_COPY}
        product={editing}
        onClose={() => {
          setEditing(null)
          if (photoSaved.current) reload()
          photoSaved.current = false
        }}
        onSaved={(name) => {
          setEditing(null)
          photoSaved.current = false
          reload()
          confirmSaved(`${name} details saved.`)
        }}
      />
      <Toaster toastManager={toasts} limit={1} />
    </>
  )
}
