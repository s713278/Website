import { useCallback, useEffect, useMemo, useRef, useState, type Ref, type RefObject, type ToggleEvent } from 'react'
import {
  CheckIcon,
  DatabaseIcon,
  RefreshCwIcon,
  SearchIcon,
  SparklesIcon,
  StoreIcon,
} from 'lucide-react'
import { useOnboardingFeedback } from './onboarding-feedback'
import categoryFallbackImage from '@/assets/onboarding/category-fallback.svg'
import productFallbackImage from '@/assets/onboarding/product-fallback.svg'
import { cn } from '@/lib/utils'
import { LoadError } from '@/shared/components/LoadError'
import { PageLoader } from '@/shared/components/PageLoader'
import { Button, EmptyState } from '@/shared/components/ui'
import { isLiveApi, type ProductReference } from '@/shared/api'
import {
  useBusinessTypeReferences,
  useCategoryReferences,
  useProductReferences,
} from '../../hooks/use-onboarding-catalog'
import { useSingleOpen } from '../../hooks/use-single-open'
import { useSavedCatalog } from '../../hooks/use-saved-catalog'
import { appendMissingReferenceItems } from '../../lib/onboarding-catalog-cache'
import { categoriesWithoutProducts } from '../../lib/onboarding-catalog-dependencies'
import { measurementLabel, productMeasurementSummary } from '../../lib/onboarding-measurement'
import { isPendingId } from '../../lib/onboarding-pending-id'
import { stepCatalog } from '../../lib/onboarding-saved-catalog'
import { BUSINESS_TYPE_LOCKED_MESSAGE } from '../../lib/onboarding-resume'
import { StepNotice } from './AccessNotice'
import {
  selectCatalogPolicy,
  selectCategoryLimitReached,
  selectProductLimit,
  selectProductLimitReached,
  selectStoreIsSubmitted,
} from '../../store/onboarding-store'
import { useContextOnboardingStore } from '../../store/onboarding-store-context'
import { ONBOARDING_CONFIG, type ValidationIssue } from '../../types/onboarding'
import { AuthorCategoryForm, AuthorProductForm } from './CatalogAuthoring'
import { useSetupCopy } from './setup-copy'
import { CategoryPanel, ChoiceCard, choiceGrid, FieldError, FieldLabel, MoreTilesLoading, LoadMoreButton, type RequestConfirmation } from './StepPrimitives'

type CatalogStepProps = {
  issues: ValidationIssue[]
  confirm: RequestConfirmation
  onUseSample?: () => void
}

function catalogChoiceState(
  entries: ReadonlyArray<{ id: number; pending?: true }>,
  entryId: number,
) {
  const matchingEntry = entries.find((entry) => entry.id === entryId)
  return {
    chosen: matchingEntry !== undefined,
    pending: matchingEntry?.pending === true,
  }
}

/**
 * A catalog list shown one set of `size` at a time. A choice added after the list mounted that
 * no loaded page holds (an authored entry) leads, newest first, so it shows at once however many
 * choices were already saved. What the vendor had already chosen when the list mounted follows
 * and keeps its place, so a saved choice shows without paging and never jumps when its own page
 * arrives. A ticked card from a loaded page stays where it is. Show more reveals the next set,
 * reading the next page only when the loaded items run short; that set then shows whole once
 * the read ends.
 */
function useCatalogSets<T extends { id: number }>({ items, chosen, size, lastPage, loadingMore, loadMore, resetKey, matches, endFocusRef }: {
  items: T[]
  chosen: T[]
  size: number
  lastPage: boolean
  loadingMore: boolean
  loadMore: () => void
  /** A change (a new search) starts again from the first set. */
  resetKey: string
  matches: (item: T) => boolean
  /** Takes focus when a press reveals no card and its button leaves with the list's end. */
  endFocusRef?: RefObject<HTMLElement | null>
}) {
  const [leading] = useState(chosen)
  const [shown, setShown] = useState({ key: resetKey, count: size })
  const [focusAt, setFocusAt] = useState<{ key: string; index: number; hadFocus: boolean } | null>(null)
  // A new search drops a pending press, so returning to the old one cannot focus a late card.
  if (focusAt && focusAt.key !== resetKey) setFocusAt(null)
  const chosenIds = new Set(chosen.map((item) => item.id))
  // A dropped pending entry no longer exists anywhere, so it leaves; a real reference stays.
  const pinned = leading.filter((item) => !isPendingId(item.id) || chosenIds.has(item.id))
  const itemIds = new Set(items.map((item) => item.id))
  const leadingIds = new Set(leading.map((item) => item.id))
  const added = chosen.filter((item) => !itemIds.has(item.id) && !leadingIds.has(item.id)).reverse()
  const all = appendMissingReferenceItems(appendMissingReferenceItems(added, pinned), items).filter(matches)
  const count = shown.key === resetKey ? shown.count : size
  const hasMore = all.length > count || !lastPage
  /** `hadFocus`: the button held focus as it was pressed (a tap on iOS Safari never focuses it). */
  const showMore = (pressed: boolean, hadFocus = false) => {
    if (!hasMore) return
    // The first card this press reveals; a search with nothing shown yet focuses its first match.
    if (pressed) setFocusAt({ key: resetKey, index: Math.min(count, all.length), hadFocus })
    setShown({ key: resetKey, count: count + size })
    if (all.length < count + size && !lastPage) loadMore()
  }
  // While the read for the next set is out, that set waits for it, so a part set never sits above the loading row.
  const shownCount = loadingMore && all.length < count && count > size ? count - size : count
  const focusIndex = focusAt?.key === resetKey ? focusAt.index : null
  const revealed = focusIndex !== null && Math.min(all.length, shownCount) > focusIndex
  // A press is settled once its card shows or its read ends without one; a card that mounts
  // there later must not take focus. Without a card, focus stays on the button if it remains.
  const settled = focusIndex !== null && (revealed || !loadingMore)
  // Only focus the button lost as it left may move; a tap that never focused it leaves the page be.
  const hadFocus = focusAt?.hadFocus === true
  useEffect(() => {
    if (!settled) return
    setFocusAt(null)
    if (!revealed && hadFocus && document.activeElement === document.body) endFocusRef?.current?.focus()
  }, [settled, revealed, hadFocus, endFocusRef])
  return {
    /** Key the Show more control by this, so a new list brings the button back. */
    key: resetKey,
    visible: all.slice(0, shownCount),
    hasMore,
    showMore,
    /** The first card a pending press reveals; it takes focus as it mounts. */
    focusIndex,
  }
}

/** A catalog list's first read failed; the sample catalog stays on offer where it applies. */
function CatalogLoadError({ onRetry, onUseSample }: { onRetry: () => void; onUseSample?: () => void }) {
  return (
    <LoadError onRetry={onRetry}>
      {onUseSample ? (
        <Button size="sm" onClick={onUseSample}>
          <DatabaseIcon /> Use sample catalog
        </Button>
      ) : null}
    </LoadError>
  )
}

function ReferenceThumb({
  iconSrc,
  imageSrc,
  fallbackSrc,
  className,
}: {
  iconSrc: string | null | undefined
  imageSrc: string | null
  fallbackSrc: string
  className?: string
}) {
  const [failedSources, setFailedSources] = useState<string[]>([])
  const sources = [iconSrc, imageSrc].filter((source): source is string => Boolean(source))
  const src = sources.find((source) => !failedSources.includes(source)) ?? fallbackSrc

  useEffect(() => {
    const currentSources = [iconSrc, imageSrc].filter((source): source is string => Boolean(source))
    setFailedSources((current) => current.filter((failed) => currentSources.includes(failed)))
  }, [iconSrc, imageSrc])

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn('size-12 shrink-0 rounded-lg object-cover', className)}
      onError={() => {
        if (src !== fallbackSrc) {
          setFailedSources((current) => current.includes(src) ? current : [...current, src])
        }
      }}
    />
  )
}

function resolveBusinessIcon(src: string | null) {
  if (!src) return null

  try {
    const url = new URL(src)
    if (url.protocol !== 'https:') return null
    return {
      src: url.href,
      isSvg: url.pathname.toLowerCase().endsWith('.svg'),
    }
  } catch {
    return null
  }
}

function BusinessTypeIcon({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false)
  const icon = useMemo(() => resolveBusinessIcon(src), [src])

  return (
    <span
      aria-hidden="true"
      className="grid size-12 place-items-center rounded-xl bg-[var(--ob-brand-soft)] text-primary @min-[30rem]:size-10"
    >
      {!icon || failed ? (
        <StoreIcon className="size-5" />
      ) : (
        <img
          src={icon.src}
          alt=""
          width={30}
          height={30}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={cn(
            'size-7.5 object-contain',
            icon.isSvg && 'dark:brightness-0 dark:invert',
          )}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}

/**
 * Whether a list's first read is still running (or, for a caller that also passes its error,
 * has not yet succeeded). Until it settles, a step shows only the spinner the wizard's own
 * step read showed, so the two loads read as one. A later read (a search, a retry) keeps the
 * controls in place, so an input in use is never unmounted.
 */
function useFirstLoad(pending: boolean) {
  const [settled, setSettled] = useState(!pending)
  if (!settled && !pending) setSettled(true)
  return !settled
}

export function BusinessStep({ issues, onUseSample: offerSample, readOnly = false }: Omit<CatalogStepProps, 'confirm'> & {
  /** A submitted store: the saved type stays put, but the list can still be browsed. */
  readOnly?: boolean
}) {
  const draft = useContextOnboardingStore((state) => state.draft)
  // A submitted store keeps its catalog source, so the sample switch is not offered.
  const onUseSample = readOnly ? undefined : offerSample
  const changeBusinessType = useContextOnboardingStore((state) => state.changeBusinessType)
  const feedback = useOnboardingFeedback()
  const references = useBusinessTypeReferences(draft.catalogSource)
  const firstLoad = useFirstLoad(references.loading || Boolean(references.error))
  const selected = draft.business.businessType
  const listed = new Map(references.items.map((item) => [item.id, item]))
  const sets = useCatalogSets({
    items: references.items,
    chosen: selected ? [selected] : [],
    size: ONBOARDING_CONFIG.businessTypePageSize,
    lastPage: references.lastPage,
    loadingMore: references.loadingMore,
    loadMore: references.loadMore,
    resetKey: `${draft.catalogSource}:${references.committedQuery}`,
    // The server filters its own pages; a chosen type it did not return must match too.
    matches: (item) => listed.has(item.id) ||
      !references.committedQuery ||
      item.name.toLowerCase().includes(references.committedQuery),
  })
  const items = sets.visible
  const initialError = Boolean(references.error && !references.items.length)
  const incrementalError = Boolean(references.error && references.items.length)
  const listLoading = references.loading || (
    references.searchPending && !items.length
  )

  const chooseBusinessType = (businessType: NonNullable<typeof selected>) => {
    if (selected?.id === businessType.id) return
    // The cards stay pressable once the type locks, so a press can say why nothing changes.
    if (readOnly || !changeBusinessType(businessType)) feedback.show(BUSINESS_TYPE_LOCKED_MESSAGE, 'warning')
  }

  if (firstLoad) {
    return references.error && draft.catalogSource === 'account'
      ? <CatalogLoadError onRetry={references.retry} onUseSample={onUseSample} />
      : <PageLoader label="Loading this step" />
  }

  return (
    <div>
      <section aria-label="Business type">
        <form
          role="search"
          className="mb-4"
          onSubmit={(event) => {
            event.preventDefault()
            references.submitSearch()
          }}
        >
          <FieldLabel htmlFor="business-search">Search business type</FieldLabel>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-3.5 left-3 size-4 text-[var(--ob-ink-soft)]" />
            <input
              id="business-search"
              type="search"
              value={references.searchInput}
              onChange={(event) => references.setSearchInput(event.target.value)}
              placeholder="e.g. Bakery, Pickles, Dairy"
              aria-controls="business-type"
              aria-busy={references.searchPending || references.loading}
              enterKeyHint="search"
              autoComplete="off"
              className="h-11 w-full rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] pr-3 pl-9 text-sm outline-none focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)]"
            />
          </div>
        </form>
        {initialError && draft.catalogSource === 'account' ? (
          <CatalogLoadError onRetry={references.retry} onUseSample={onUseSample} />
        ) : null}
        {!references.loading && !references.error && !references.searchPending && !items.length ? (
          <EmptyState
            title="No business types found"
            description={onUseSample
              ? 'Try a broader search or switch explicitly to the sample catalog.'
              : 'Try a broader search.'}
          />
        ) : null}
        {listLoading || items.length ? (
          <div
            id="business-type"
            role="region"
            aria-label="Business type choices"
            tabIndex={-1}
            className="outline-none"
            aria-busy={references.loading || references.loadingMore}
          >
            {listLoading ? <PageLoader label="Loading business types" /> : null}
            {items.length ? (
              <div className={cn(choiceGrid, listLoading && 'mt-3')}>
                {items.map((item, index) => {
                  // A saved type built from the vendor record carries no icon; the list's copy does.
                  const icon = listed.get(item.id)?.icon ?? item.icon
                  return (
                    <ChoiceCard
                      key={item.id}
                      autoFocus={index === sets.focusIndex}
                      selected={selected?.id === item.id}
                      inactive={readOnly && selected?.id !== item.id}
                      title={item.name}
                      leading={<BusinessTypeIcon key={icon ?? `fallback-${item.id}`} src={icon} />}
                      onClick={() => chooseBusinessType(item)}
                    />
                  )
                })}
              </div>
            ) : null}
            {references.loadingMore && !references.searchPending ? (
              <div className="mt-3">
                <MoreTilesLoading size="choice" />
              </div>
            ) : null}
            {incrementalError ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-destructive/10 p-3 text-destructive" role="alert">
                <p className="min-w-0 flex-1 text-xs leading-5">More business types could not be loaded. {references.error}</p>
                <Button variant="outline" size="sm" onClick={references.retry}>
                  <RefreshCwIcon /> Retry
                </Button>
              </div>
            ) : null}
            {sets.hasMore && items.length ? (
              <div className="mt-3">
                <LoadMoreButton
                  key={sets.key}
                  label="Show more business types"
                  disabled={references.loading || references.loadingMore || references.searchPending || Boolean(references.error)}
                  onClick={sets.showMore}
                />
              </div>
            ) : null}
            {references.loadingMore || (!sets.hasMore && items.length) ? (
              <p
                className="sr-only"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {references.loadingMore
                  ? 'Loading more business types.'
                  : 'All business types are loaded.'}
              </p>
            ) : null}
          </div>
        ) : null}
        <FieldError issues={issues} field="business-type" />
      </section>
    </div>
  )
}

/**
 * Brings a card the vendor just authored into view and announces it. Its form sits below the
 * list while the new entry leads it, so the card can land far above the form. The ref attaches
 * only once the card is in the rendered list (after the add has also cleared the search), then
 * lets go, so a later render or a ticked card never scrolls. `nearest` leaves a card that is
 * already in view where it is.
 */
function useRevealAuthored(loadingMore: boolean) {
  const [targetId, setTargetId] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState<string | null>(null)
  // A later read takes the status over; the add must not be announced again once it ends.
  if (loadingMore && announcement) setAnnouncement(null)
  const reveal = useCallback((node: HTMLElement | null) => {
    if (!node) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' })
    setTargetId(null)
  }, [])
  return {
    revealAuthored: ({ id, name }: { id: number; name: string }) => {
      setTargetId(id)
      setAnnouncement(`Added ${name}`)
    },
    revealRef: (id: number) => (id === targetId ? reveal : undefined),
    /** Shares the list's one status region, so two regions never announce at once. */
    announcement,
  }
}

export function CategoryStep({ issues, confirm, onUseSample, requiresBusinessType = true }: CatalogStepProps & {
  /** Ask an unsubmitted store for its business type first, as a vendor's setup does. */
  requiresBusinessType?: boolean
}) {
  const draft = useContextOnboardingStore((state) => state.draft)
  const updateDraft = useContextOnboardingStore((state) => state.updateDraft)
  const removePendingEntry = useContextOnboardingStore((state) => state.removePendingEntry)
  const [search, setSearch] = useState('')
  const feedback = useOnboardingFeedback()
  // The limit gates the projected account total: draft plus what the account already holds.
  const categoryLimitReached = useContextOnboardingStore(selectCategoryLimitReached)
  const isCategoryAssigned = useContextOnboardingStore((state) => state.isCategoryAssigned)
  const savedCategories = useSavedCatalog().categories
  const liveApi = isLiveApi()
  const createControlVisible = useContextOnboardingStore(
    (state) => selectCatalogPolicy(state, { liveApi }).createControlVisible,
  )
  const businessTypeId = draft.business.businessType?.id ?? null
  const submitted = useContextOnboardingStore(selectStoreIsSubmitted)
  const references = useCategoryReferences(draft.catalogSource)
  const firstLoad = useFirstLoad(references.loading || Boolean(references.error))
  const query = search.trim().toLowerCase()
  const searchRef = useRef<HTMLInputElement>(null)
  const { revealAuthored, revealRef, announcement } = useRevealAuthored(references.loadingMore)
  const sets = useCatalogSets({
    items: references.items,
    chosen: draft.categories,
    size: ONBOARDING_CONFIG.categoryPageSize,
    lastPage: references.lastPage,
    loadingMore: references.loadingMore,
    loadMore: references.loadMore,
    resetKey: `${draft.catalogSource}:all:${query}`,
    matches: (item) => item.name.toLowerCase().includes(query),
    // A search that runs out leaves the vendor to refine it.
    endFocusRef: searchRef,
  })
  const loadedItems = sets.visible
  // Only an optional extra is marked: a pick not saved yet once the account holds a category.
  const isExtra = (categoryId: number) => savedCategories.length > 0 && !savedCategories.some((item) => item.id === categoryId)

  const toggle = (category: (typeof draft.categories)[number]) => {
    const choice = catalogChoiceState(draft.categories, category.id)
    if (!choice.chosen && categoryLimitReached) return
    if (choice.chosen && isCategoryAssigned(category.id)) {
      feedback.show(`${category.name} is saved and can’t be removed here.`, 'warning')
      return
    }
    feedback.clear()
    const applyCategoryChoice = () => {
      if (choice.pending) {
        removePendingEntry(category.id)
        return
      }
      updateDraft(
        (current) => {
          const categories = choice.chosen
            ? current.categories.filter((item) => item.id !== category.id)
            : [...current.categories, category]
          const allowedCategoryIds = new Set(categories.map((item) => item.id))
          const products = current.products.filter((item) => allowedCategoryIds.has(item.categoryId))
          const productIds = new Set(products.map((item) => item.id))
          return { ...current, categories, products, skus: current.skus.filter((sku) => productIds.has(sku.productId)) }
        },
        4,
      )
    }
    // Products under an unsaved category are hidden on Step 5, so they go without a word.
    const shown = savedCategories.some((item) => item.id === category.id)
    const dependentCount = shown ? draft.products.filter((item) => item.categoryId === category.id).length : 0
    if (choice.chosen && dependentCount) {
      confirm({
        title: `Remove ${category.name}?`,
        description: `This also removes ${dependentCount} selected product${dependentCount === 1 ? '' : 's'} and every size priced under ${dependentCount === 1 ? 'it' : 'them'}.`,
        confirmLabel: 'Remove category',
        tone: 'danger',
        onConfirm: applyCategoryChoice,
      })
    } else applyCategoryChoice()
  }

  // Step 3 still collects business type (vendor reporting); categories load as a flat catalog.
  // A submitted store's type is locked, so one its record does not name must not block the step.
  if (requiresBusinessType && !businessTypeId && !submitted) {
    return <EmptyState title="Choose a business type first" description="Return to Step 3, then pick categories from the full catalog." />
  }
  if (firstLoad) {
    return references.error && draft.catalogSource === 'account'
      ? <CatalogLoadError onRetry={references.retry} onUseSample={onUseSample} />
      : <PageLoader label="Loading this step" />
  }

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel htmlFor="category-search">Search category</FieldLabel>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-3.5 left-3 size-4 text-[var(--ob-ink-soft)]" />
          <input
            ref={searchRef}
            id="category-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="e.g. Pickles, Meals, Cakes"
            aria-controls="categories"
            autoComplete="off"
            className="h-11 w-full rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] pr-3 pl-9 text-sm outline-none focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)]"
          />
        </div>
      </div>
      {references.loading ? <PageLoader label="Loading categories" /> : null}
      {references.error && draft.catalogSource === 'account' ? <CatalogLoadError onRetry={references.retry} onUseSample={onUseSample} /> : null}
      {!references.loading && !references.error && !loadedItems.length ? (
        <EmptyState title="No categories found" description={search ? 'Try another search.' : 'No categories are available yet.'} />
      ) : null}
      {loadedItems.length ? (
        <div id="categories" className={choiceGrid}>
          {loadedItems.map((category, index) => {
            const choice = catalogChoiceState(draft.categories, category.id)
            const atLimit = !choice.chosen && categoryLimitReached
            return (
              <ChoiceCard
                key={category.id}
                ref={revealRef(category.id)}
                autoFocus={index === sets.focusIndex}
                selected={choice.chosen}
                unsaved={choice.chosen && isExtra(category.id)}
                inactive={atLimit}
                title={category.name}
                leading={(
                  <ReferenceThumb
                    iconSrc={category.icon}
                    imageSrc={category.imageUrl}
                    fallbackSrc={categoryFallbackImage}
                    className="@min-[30rem]:size-10"
                  />
                )}
                onClick={() => toggle(category)}
              />
            )
          })}
        </div>
      ) : null}
      {references.loadingMore ? <MoreTilesLoading size="choice" /> : null}
      <FieldError issues={issues} field="categories" />
      {sets.hasMore ? (
        <LoadMoreButton
          key={sets.key}
          label="Show more categories"
          // A search filters loaded pages, so scrolling past few matches could read the whole catalog.
          pressOnly={Boolean(query)}
          shownCount={loadedItems.length}
          disabled={references.loading || references.loadingMore || Boolean(references.error)}
          onClick={sets.showMore}
        />
      ) : null}
      {/* Always mounted, so an add announces even when no other status was showing. */}
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {references.loadingMore
          ? 'Loading more categories.'
          : announcement ?? (!sets.hasMore && loadedItems.length ? 'All categories are loaded.' : null)}
      </p>
      {createControlVisible ? (
        <AuthorCategoryForm
          onAdded={(entry) => {
            setSearch('')
            revealAuthored(entry)
          }}
        />
      ) : null}
    </div>
  )
}

function ProductCategoryPicker({
  categoryId,
  categoryName,
  error,
  confirm,
  onUseSample,
  open,
  onToggle,
  createControlVisible,
  onRefusal,
  attention,
}: {
  onRefusal: (message: string | null) => void
  categoryId: number
  categoryName: string
  error?: string
  /** An earlier catalog edit left this chosen category without a product. */
  attention: boolean
  confirm: RequestConfirmation
  onUseSample?: () => void
  open: boolean
  onToggle: (event: ToggleEvent<HTMLDetailsElement>) => void
  createControlVisible: boolean
}) {
  const draft = useContextOnboardingStore((state) => state.draft)
  const copy = useSetupCopy()
  const productMeasurementCatalog = useContextOnboardingStore((state) => state.productMeasurementCatalog)
  const updateDraft = useContextOnboardingStore((state) => state.updateDraft)
  const removePendingEntry = useContextOnboardingStore((state) => state.removePendingEntry)
  // A closed panel shows only its selected count, which the draft holds, so its products
  // are read when it is first opened and kept for every reopening after that.
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  const references = useProductReferences(draft.catalogSource, categoryId, opened)
  // Until the panel's first page has arrived it shows only its spinner, or only its error,
  // so saved and listed products appear together. It never hides again once shown, so
  // the search box is not unmounted under a vendor typing in it.
  const firstLoad = useFirstLoad(references.loading || Boolean(references.error))
  const [search, setSearch] = useState('')
  const isProductAssigned = useContextOnboardingStore((state) => state.isProductAssigned)
  const savedProducts = useSavedCatalog().products
  // Only an optional extra is marked: a pick not saved yet once this category holds a saved product.
  const isExtra = (productId: number) => savedProducts.some((item) => item.categoryId === categoryId)
    && !savedProducts.some((item) => item.id === productId)
  const productLimitReached = useContextOnboardingStore(selectProductLimitReached)
  const query = search.trim().toLowerCase()
  const selectedForCategory = draft.products.filter((item) => item.categoryId === categoryId)
  const searchRef = useRef<HTMLInputElement>(null)
  const { revealAuthored, revealRef, announcement } = useRevealAuthored(references.loadingMore)
  const sets = useCatalogSets<ProductReference>({
    items: references.items,
    chosen: selectedForCategory,
    size: ONBOARDING_CONFIG.productPageSize,
    lastPage: references.lastPage,
    loadingMore: references.loadingMore,
    loadMore: references.loadMore,
    resetKey: `${draft.catalogSource}:${query}`,
    matches: (item) => item.name.toLowerCase().includes(query),
    // A search that runs out leaves the vendor to refine it.
    endFocusRef: searchRef,
  })
  const items = sets.visible

  const toggle = (product: ProductReference) => {
    const choice = catalogChoiceState(draft.products, product.id)
    if (choice.chosen && isProductAssigned(product.id)) {
      onRefusal(copy.productSaved(product.name))
      return
    }
    // The step states the limit above every category, so a refused pick adds no second copy.
    if (!choice.chosen && productLimitReached) return
    onRefusal(null)
    const applyProductChoice = () => {
      if (choice.pending) {
        removePendingEntry(product.id)
        return
      }
      updateDraft(
        (current) => ({
          ...current,
          products: choice.chosen
            ? current.products.filter((item) => item.id !== product.id)
            : [...current.products, { ...product, categoryId }],
          skus: choice.chosen
            ? current.skus.filter((sku) => sku.productId !== product.id)
            : current.skus,
        }),
        5,
      )
    }
    const dependentSkus = draft.skus.filter((sku) => sku.productId === product.id).length
    if (choice.chosen && dependentSkus) {
      confirm({
        title: `Remove ${product.name}?`,
        description: `This also removes ${dependentSkus} size${dependentSkus === 1 ? '' : 's'} and ${dependentSkus === 1 ? 'its' : 'their'} pricing.`,
        confirmLabel: 'Remove product',
        tone: 'danger',
        onConfirm: applyProductChoice,
      })
    } else applyProductChoice()
  }

  const selectedCount = selectedForCategory.length
  const searchId = `product-search-${categoryId}`

  return (
    <CategoryPanel
      id={`category-products-${categoryId}`}
      open={open}
      onToggle={onToggle}
      name={categoryName}
      meta={attention ? 'Needs a product' : selectedCount ? `${selectedCount} selected` : 'Nothing selected yet'}
      count={selectedCount}
      error={error}
      attention={attention}
    >
      {firstLoad ? (
        references.error && draft.catalogSource === 'account'
          ? <CatalogLoadError onRetry={references.retry} onUseSample={onUseSample} />
          : <PageLoader label="Loading products" />
      ) : (
        /* Search lives in the panel, not the summary: a click inside the summary row
            would collapse the group the vendor is trying to search. */
        <div className="space-y-3">
          <div>
            <FieldLabel htmlFor={searchId}>Search in {categoryName}</FieldLabel>
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-3.5 left-3 size-4 text-[var(--ob-ink-soft)]" />
              <input
                ref={searchRef}
                id={searchId}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Try a name, e.g. tomato"
                autoComplete="off"
                className="h-11 w-full rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] pr-3 pl-9 text-sm outline-none focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)]"
              />
            </div>
          </div>
          {references.loading ? <PageLoader label="Loading products" /> : null}
          {references.error && draft.catalogSource === 'account' ? <CatalogLoadError onRetry={references.retry} onUseSample={onUseSample} /> : null}
          {!references.loading && !references.error && !items.length ? (
            <EmptyState title="No products found" description={search ? 'Try another search.' : 'No products are currently listed for this category.'} />
          ) : null}
          {items.length ? (
            <div className={choiceGrid}>
              {items.map((product, index) => {
                const choice = catalogChoiceState(draft.products, product.id)
                const atLimit = !choice.chosen && productLimitReached
                const measurementSummary = productMeasurementSummary(product, productMeasurementCatalog)
                const units = measurementSummary.additionalUnitCount
                  ? [...measurementSummary.units, `+${measurementSummary.additionalUnitCount}`]
                  : measurementSummary.units
                if (choice.pending) {
                  return <PendingProductCard key={product.id} ref={revealRef(product.id)} productId={product.id} extra={isExtra(product.id)} onRemove={() => toggle(product)} />
                }
                return (
                  <ChoiceCard
                    key={product.id}
                    ref={revealRef(product.id)}
                    autoFocus={index === sets.focusIndex}
                    selected={choice.chosen}
                    unsaved={choice.chosen && isExtra(product.id)}
                    inactive={atLimit}
                    title={product.name}
                    leading={(
                      <ReferenceThumb
                        iconSrc={product.icon}
                        imageSrc={product.imageUrl}
                        fallbackSrc={productFallbackImage}
                        className="@min-[30rem]:size-10"
                      />
                    )}
                    footer={<MeasurementChips measurement={measurementSummary.measurement} units={units} />}
                    onClick={() => toggle(product)}
                  />
                )
              })}
            </div>
          ) : null}
          {references.loadingMore ? <MoreTilesLoading size="product" /> : null}
          {sets.hasMore ? (
            <LoadMoreButton
              key={sets.key}
              label="Show more products"
              // A search filters loaded pages, so scrolling past few matches could read the whole catalog.
              pressOnly={Boolean(query)}
              disabled={references.loading || references.loadingMore || Boolean(references.error)}
              onClick={sets.showMore}
            />
          ) : null}
          {/* Always mounted, so an add announces even when no other status was showing. */}
          <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {references.loadingMore
              ? 'Loading more products.'
              : announcement ?? (!sets.hasMore && items.length ? 'All products are loaded.' : null)}
          </p>
          {createControlVisible ? (
            <div className="border-t border-[var(--ob-line-soft)] pt-3">
              <AuthorProductForm
                categoryId={categoryId}
                categoryName={categoryName}
                onAdded={(entry) => {
                  setSearch('')
                  revealAuthored(entry)
                }}
              />
            </div>
          ) : null}
        </div>
      )}
    </CategoryPanel>
  )
}

/**
 * A product the vendor authored here, chosen like any other card and dashed, as they are,
 * only as an optional extra. Until Continue creates it, its measurement can still change, so
 * the card carries the picker. The whole card stays the remove target: a full-size button
 * sits under the picker, since a select cannot live inside a button.
 */
function PendingProductCard({ productId, extra, onRemove, ref }: { productId: number; extra: boolean; onRemove: () => void; ref?: Ref<HTMLDivElement> }) {
  const product = useContextOnboardingStore((state) => state.draft.products.find((item) => item.id === productId))
  const measurementCatalog = useContextOnboardingStore((state) => state.measurementCatalog)
  const setPendingProductMeasurement = useContextOnboardingStore((state) => state.setPendingProductMeasurement)
  if (!product) return null
  const entry = measurementCatalog.find((item) => item.id === product.measurementId)
  const selectId = `pending-product-measurement-${productId}`

  return (
    <div ref={ref} className={cn('relative flex min-h-32 w-full flex-col items-center justify-center gap-2.5 rounded-xl border border-[var(--ob-brand)] bg-[var(--ob-brand-soft)] px-3 py-4 text-center ring-3 ring-[var(--ob-brand-soft)] @min-[30rem]:min-h-26 @min-[30rem]:gap-2 @min-[30rem]:py-3.5', extra && 'border-2 border-dashed')}>
      <button
        type="button"
        aria-pressed="true"
        aria-label={extra ? `${product.name}, not saved` : product.name}
        onClick={onRemove}
        className="absolute inset-0 cursor-pointer rounded-[inherit] outline-none focus-visible:ring-3 focus-visible:ring-[var(--ob-brand)]/40"
      />
      <span aria-hidden="true" className="grid size-12 place-items-center rounded-lg text-amber-500 @min-[30rem]:size-10">
        <SparklesIcon className="size-7" />
      </span>
      <span aria-hidden="true" className="line-clamp-2 text-sm leading-5 font-semibold text-[var(--md-green-800)] dark:text-[var(--ob-ink)]">
        {product.name}
      </span>
      <span className="relative z-10 flex flex-wrap items-center justify-center gap-1.5">
        <label htmlFor={selectId} className="text-xs font-medium text-[var(--ob-ink-soft)]">Sold by</label>
        <select
          id={selectId}
          value={entry?.id ?? ''}
          className="h-8 rounded-md border border-[var(--ob-line)] bg-[var(--ob-sheet)] px-2 text-xs font-medium text-[var(--ob-ink)] outline-none focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)]"
          onChange={(event) => {
            const next = measurementCatalog.find((item) => item.id === Number(event.target.value))
            if (next) setPendingProductMeasurement(productId, { measurementId: next.id, measurementName: next.type })
          }}
        >
          {entry ? null : <option value="" disabled>Choose</option>}
          {measurementCatalog.map((item) => (
            <option key={item.id} value={item.id}>{measurementLabel(item.type)}</option>
          ))}
        </select>
        {entry?.units.map((unit) => (
          <span
            key={unit}
            className="rounded-full bg-[var(--ob-sheet)]/70 px-2 py-0.5 text-[0.6875rem] leading-4 font-medium text-[var(--md-green-800)] dark:text-emerald-200"
          >
            {unit}
          </span>
        ))}
      </span>
      <span className="pointer-events-none absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-[var(--ob-brand)] text-white" aria-hidden="true">
        <CheckIcon className="size-3 stroke-[3]" />
      </span>
    </div>
  )
}

/** How a product is sold: its measurement, then the units its sizes can use. */
function MeasurementChips({ measurement, units }: { measurement: string | null; units: string[] }) {
  if (!measurement) {
    return <span className="text-xs text-[var(--ob-ink-soft)]">Measurement unavailable</span>
  }
  return (
    <span className="flex flex-wrap justify-center gap-1">
      <span className="rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] leading-4 font-semibold text-[var(--ob-ink)]">
        {measurement}
      </span>
      {units.map((unit) => (
        <span
          key={unit}
          className="rounded-full bg-[var(--ob-brand-soft)] px-2 py-0.5 text-[0.6875rem] leading-4 font-medium text-[var(--md-green-800)] dark:text-emerald-200"
        >
          {unit}
        </span>
      ))}
    </span>
  )
}

export function ProductStep({ issues, confirm, onUseSample, markMissing = false }: CatalogStepProps & {
  /** Step 5 is done but needs attention: mark the categories still without a product. */
  markMissing?: boolean
}) {
  const feedback = useOnboardingFeedback()
  const copy = useSetupCopy()
  const setBlocked = (message: string | null) => {
    if (message) feedback.show(message, 'warning')
    else feedback.clear()
  }
  // Only saved categories offer products: a pick under an unsaved one waits, hidden, for it.
  const draft = useContextOnboardingStore((state) => state.draft)
  const saved = useSavedCatalog()
  const { categories, products } = useMemo(() => stepCatalog(5, draft, saved), [draft, saved])
  const missing = useMemo(
    () => markMissing ? categoriesWithoutProducts({ categories, products }) : [],
    [markMissing, categories, products],
  )
  const productLimit = useContextOnboardingStore(selectProductLimit)
  const productLimitReached = useContextOnboardingStore(selectProductLimitReached)
  const liveApi = isLiveApi()
  const createControlVisible = useContextOnboardingStore(
    (state) => selectCatalogPolicy(state, { liveApi }).createControlVisible,
  )
  const categoryIds = useMemo(() => categories.map((category) => category.id), [categories])
  // Arriving to finish missing work opens the first category that needs a product.
  const { openId, onToggle } = useSingleOpen(categoryIds, missing[0])

  if (!categories.length) {
    return <EmptyState title="Choose categories first" description={copy.chooseCategoriesFirst} />
  }

  return (
    <div className="space-y-4">
      {productLimitReached ? (
        <StepNotice message={copy.productLimitReached(productLimit)} />
      ) : null}
      <div id="products" className="space-y-3">
        {categories.map((category) => (
          <ProductCategoryPicker
            key={category.id}
            onRefusal={setBlocked}
            categoryId={category.id}
            categoryName={category.name}
            error={issues.find((item) => item.field === `category-products-${category.id}`)?.message}
            confirm={confirm}
            onUseSample={onUseSample}
            open={openId === category.id}
            onToggle={onToggle(category.id)}
            createControlVisible={createControlVisible}
            attention={missing.includes(category.id)}
          />
        ))}
      </div>
      <FieldError issues={issues} field="products" />
    </div>
  )
}
