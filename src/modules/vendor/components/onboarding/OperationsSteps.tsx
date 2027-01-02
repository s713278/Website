import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  BanknoteIcon,
  LandmarkIcon,
  PlusIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { humanizeCode } from '@/shared/lib/humanize-code'
import { cn } from '@/lib/utils'
import { Badge, Button, EmptyState, Input } from '@/shared/components/ui'
import { isAccountSkuId, localSkuId } from '../../lib/onboarding-sku-id'
import { productsWithoutSize } from '../../lib/onboarding-catalog-dependencies'
import { useSingleOpen } from '../../hooks/use-single-open'
import { useSavedCatalog } from '../../hooks/use-saved-catalog'
import { stepCatalog } from '../../lib/onboarding-saved-catalog'
import { useOnboardingFeedback } from './onboarding-feedback'
import {
  selectSkuLimitReached,
  selectStoreIsApproved,
  selectStoreIsSubmitted,
} from '../../store/onboarding-store'
import { useContextOnboardingStore, useOnboardingStoreApi } from '../../store/onboarding-store-context'
import type {
  DeliveryDraft,
  DraftSku,
  PaymentDetailsRuntime,
  KnownPaymentType,
  PaymentType,
  SchedulingStrategy,
  SelectedProduct,
  ValidationIssue,
  Weekday,
} from '../../types/onboarding'
import {
  defaultUnitForMeasurement,
  expectedMeasurementFor,
  measurementFromProduct,
  productMeasurementSummary,
  reconcileSkuToProductMeasurement,
  unitsForMeasurement,
  type MeasurementCatalog,
} from '../../lib/onboarding-measurement'
import { StepNotice } from './AccessNotice'
import { useSetupCopy } from './setup-copy'
import { UpiQrInput } from './UpiQrInput'
import { brandOutline, CategoryPanel, FieldError, Hint, StepSection, stepInputClass } from './StepPrimitives'

const WEEKDAYS: Array<{ value: Weekday; label: string }> = [
  { value: 'MONDAY', label: 'Mon' },
  { value: 'TUESDAY', label: 'Tue' },
  { value: 'WEDNESDAY', label: 'Wed' },
  { value: 'THURSDAY', label: 'Thu' },
  { value: 'FRIDAY', label: 'Fri' },
  { value: 'SATURDAY', label: 'Sat' },
  { value: 'SUNDAY', label: 'Sun' },
]

const PAYMENT_LABELS: Record<KnownPaymentType, { title: string; description: string }> = {
  PRE_PAID: { title: 'UPI', description: 'Collect via PhonePe, GPay, Paytm, etc.' },
  ONLINE: { title: 'Bank Account', description: 'Share account details for NEFT / IMPS transfers.' },
  CASH_ON_DELIVERY: { title: 'Cash on Delivery', description: 'Customer pays when the order arrives.' },
}

function PaymentMethodIcon({ type, enabled }: { type: PaymentType; enabled: boolean }) {
  const Icon = type === 'PRE_PAID'
    ? SmartphoneIcon
    : type === 'ONLINE'
      ? LandmarkIcon
      : BanknoteIcon
  return (
    <span className={cn(
      'grid size-9 shrink-0 place-items-center rounded-lg border transition-colors motion-reduce:transition-none',
      enabled
        ? 'border-[color-mix(in_srgb,var(--ob-brand)_30%,var(--ob-line))] bg-[var(--ob-brand-soft)] text-[var(--ob-brand-ink)]'
        : 'border-[var(--ob-line)] bg-[var(--ob-canvas)] text-[var(--ob-ink-soft)]',
    )}>
      <Icon className="size-5" aria-hidden="true" />
    </span>
  )
}

function parseDraftNumber(value: string): number | null {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function makeSku(
  product: { id: number; name: string; measurementId: number | null; measurementName: string | null },
  skus: DraftSku[],
  catalog: MeasurementCatalog,
): DraftSku {
  const measurementType = measurementFromProduct(product.measurementId, product.measurementName, catalog)
  return {
    id: localSkuId(product.id, skus),
    productId: product.id,
    // Used locally for previews; the backend derives display details from the product.
    name: product.name,
    description: '',
    skuType: 'ITEM',
    measurementType,
    unit: defaultUnitForMeasurement(measurementType, catalog),
    // Every new size starts blank so the vendor fills it in, rather than keeping a guessed 1.
    quantity: null,
    listPrice: null,
    salePrice: null,
    active: true,
    // No Step 6 control sets these any more; they keep the backend's established
    // compatibility default so a created size still satisfies the current contract.
    homeDelivery: true,
    storePickup: true,
  }
}

/**
 * A size's visible heading. It is derived from quantity and unit rather than the hidden
 * name, and falls back to a neutral sequential label while a new or cleared size cannot yet
 * be identified.
 */
function skuHeading(sku: DraftSku, index: number): string {
  return sku.quantity != null && sku.quantity > 0 && sku.unit.trim()
    ? `${sku.quantity} ${sku.unit}`
    : `Size ${index + 1}`
}

function formatSkuPrice(value: number | null): string {
  if (value == null) return '—'
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value)}`
}

function SkuStatusSwitch({
  heading,
  active,
  disabled = false,
  changed = false,
  onChange,
}: {
  heading: string
  active: boolean
  disabled?: boolean
  /** Switched away from its saved state: a light brand halo, the switch's own field tint. */
  changed?: boolean
  onChange?: (active: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={`${heading} status: ${active ? 'active' : 'inactive'}`}
      title={disabled ? 'Sizes and prices unlock after approval.' : `${active ? 'Deactivate' : 'Activate'} ${heading}`}
      disabled={disabled}
      onClick={() => onChange?.(!active)}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors before:absolute before:inset-x-0 before:-inset-y-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none @max-[34rem]:h-6 @max-[34rem]:w-10 @max-[34rem]:before:-inset-y-2.5',
        // The off track is a neutral that still clears 3:1 against the sheet in both themes.
        active ? 'bg-[var(--ob-brand)]' : 'bg-[color-mix(in_srgb,var(--ob-ink-soft)_75%,var(--ob-sheet))]',
        changed && 'ring-4 ring-[var(--ob-brand-soft)]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1 size-5 rounded-full bg-white shadow-sm transition-[left,right] motion-reduce:transition-none @max-[34rem]:size-4',
          active ? 'right-1' : 'left-1',
        )}
      />
    </button>
  )
}

/**
 * A bare red cross with a fixed hit area, so the header and every row stay aligned. It is
 * always rendered; `inert` marks a product's only size, which cannot be removed. A saved size
 * with unsaved changes offers Undo in its place: the same button, so focus stays on it when
 * Undo brings the cross back.
 */
function SkuRemoveButton({
  heading,
  active,
  disabled = false,
  inert = false,
  onClick,
  onUndo,
}: {
  heading: string
  active: boolean
  disabled?: boolean
  inert?: boolean
  onClick?: () => void
  onUndo?: () => void
}) {
  if (onUndo) {
    return (
      <button
        type="button"
        aria-label="Undo changes"
        title="Undo changes"
        onClick={onUndo}
        className="relative grid size-9 h-8 shrink-0 place-items-center rounded-lg text-[var(--ob-brand-ink)] transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 hover:bg-[var(--ob-brand-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-brand)] focus-visible:outline-solid motion-reduce:transition-none @max-[34rem]:w-7"
      >
        <RotateCcwIcon className="size-4" strokeWidth={2.2} aria-hidden="true" />
      </button>
    )
  }
  return (
    <button
      type="button"
      aria-label={`Remove ${heading}`}
      title={inert ? undefined : disabled ? 'Sizes and prices unlock after approval.' : `Remove ${heading}`}
      disabled={disabled || inert}
      onClick={onClick}
      className={cn(
        'relative grid size-9 h-8 shrink-0 place-items-center rounded-lg transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-brand)] focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none @max-[34rem]:w-7',
        active && !disabled && !inert
          ? 'text-destructive/80 hover:bg-destructive/10 hover:text-destructive'
          : 'text-[var(--ob-ink-soft)]',
        inert && 'pointer-events-none opacity-40',
      )}
    >
      <XIcon className="size-4" strokeWidth={2.2} aria-hidden="true" />
    </button>
  )
}

/**
 * The six columns every size row shares: quantity, unit, MRP, discounted price, status,
 * remove. The last two cells carry fixed widths so the header row and every size row
 * line up even though each is its own grid. The widths follow the form's container, not the
 * viewport, as Managed Setup's panel is narrower than the window. Unit keeps room for long
 * units ("Time Slot"). Too narrow for one line, a size takes two: quantity and unit, then the
 * prices, switch and remove. Each use starts its second line at the MRP cell, so the DOM and
 * tab order stay as they read. There the header row gives way to a label above each field.
 */
const SKU_ROW_GRID =
  'grid grid-cols-[minmax(4.5rem,.7fr)_minmax(5.25rem,.8fr)_minmax(4rem,.9fr)_minmax(4rem,.9fr)_auto_auto] items-center gap-1.5 @max-[34rem]:grid-cols-[minmax(0,.9fr)_minmax(4.75rem,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto_auto] @max-[34rem]:gap-[3px] @max-[21rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]'

/** `fieldShell`, sized for a size row. Hover never repaints an invalid field's red border. */
const skuFieldClass =
  'h-8 w-full min-w-0 rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] px-2 text-[0.8rem] text-[var(--ob-ink)] caret-[var(--ob-brand)] shadow-[0_1px_2px_rgba(16,36,29,0.05)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--ob-ink-soft)] enabled:not-focus:not-aria-invalid:hover:border-[color-mix(in_srgb,var(--ob-brand)_38%,var(--ob-line))] focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)] aria-invalid:border-destructive motion-reduce:transition-none @max-[34rem]:px-[3px] @max-[21rem]:px-2 @max-[34rem]:text-xs'

/**
 * Phones hide the number spinners. One-line rows in a narrow form also hide the placeholders,
 * which would clip ("Discounted ₹"); the header row names every column. Two-line rows have the
 * room, so theirs show.
 */
const skuNumberClass = cn(skuFieldClass, 'ob-numeric text-ellipsis @max-[34rem]:[appearance:textfield] @max-[36rem]:placeholder:text-transparent @max-[21rem]:placeholder:text-[0.6875rem] @max-[21rem]:placeholder:text-[var(--ob-ink-soft)] @max-[34rem]:[&::-webkit-inner-spin-button]:m-0 @max-[34rem]:[&::-webkit-inner-spin-button]:appearance-none @max-[34rem]:[&::-webkit-outer-spin-button]:m-0 @max-[34rem]:[&::-webkit-outer-spin-button]:appearance-none')

/**
 * The unit picker with compact chrome of its own, so short units are not clipped. The chevron
 * is two gradient strokes so it follows the theme's ink, and as a background image it sits
 * alongside the changed-field fill rather than replacing it.
 */
const skuSelectClass = cn(
  skuFieldClass,
  'cursor-pointer appearance-none pr-5 bg-[image:linear-gradient(45deg,transparent_calc(50%-0.7px),var(--ob-ink-soft)_calc(50%-0.7px),var(--ob-ink-soft)_calc(50%+0.7px),transparent_calc(50%+0.7px)),linear-gradient(135deg,transparent_calc(50%-0.7px),var(--ob-ink-soft)_calc(50%-0.7px),var(--ob-ink-soft)_calc(50%+0.7px),transparent_calc(50%+0.7px))] bg-[length:4px_4px] bg-[position:right_8px_center,right_4px_center] bg-no-repeat @max-[34rem]:pr-3 @max-[34rem]:pl-1 @max-[34rem]:bg-[position:right_6px_center,right_2px_center]',
)

/** The fields of a size row, in column order. Each error renders directly below its own input. */
const SKU_FIELDS = [
  { key: 'quantity', label: 'Quantity' },
  { key: 'unit', label: 'Unit' },
  { key: 'list-price', label: 'MRP (₹)' },
  { key: 'sale-price', label: 'Discounted price (₹)' },
] as const

type SkuGroupId = number | 'other'

/** What a vendor can change on a saved size; a change to any of them leaves the size unsaved. */
const SKU_SAVED_FIELDS = ['quantity', 'unit', 'listPrice', 'salePrice', 'active'] as const
type SkuSavedField = (typeof SKU_SAVED_FIELDS)[number]

/** A changed field of a saved size: a light brand fill and tinted border, nothing else. */
const skuChangedClass = 'border-[var(--ob-brand)]/45 bg-[var(--ob-brand-soft)]'

function SkuHeaderRow() {
  return (
    // No side padding, so these columns measure exactly like the rows below. Two-line rows
    // label their own fields (`SkuCellLabel`) instead.
    <div aria-hidden="true" className={cn(SKU_ROW_GRID, 'mb-1 items-end text-[0.7rem] leading-tight font-medium text-[var(--ob-ink-soft)] @max-[34rem]:text-[0.65rem] @max-[34rem]:tracking-[-0.01em] @max-[21rem]:hidden')}>
      <span>Qty</span>
      <span>Unit</span>
      <span>MRP</span>
      <span>Discounted price</span>
      <span className="w-12 text-center @max-[34rem]:w-10">On</span>
      <span className="w-9 @max-[34rem]:w-7" />
    </div>
  )
}

/** A field's column name, shown above it only where a size takes two lines. */
function SkuCellLabel({ children, className }: { children: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('hidden text-[0.6875rem] leading-4 font-medium whitespace-nowrap text-[var(--ob-ink-soft)] @max-[21rem]:block', className)}>
      {children}
    </span>
  )
}

/** The status switch's cell: input height, so it stays level with the inputs when an error grows a column. */
function SkuSwitchCell({ children }: { children: ReactNode }) {
  return (
    <div>
      <SkuCellLabel className="text-center">On</SkuCellLabel>
      <div className="flex h-8 items-center">{children}</div>
    </div>
  )
}

/**
 * A saved size of a store under review, shown in the same columns as an editable row but as
 * text. Quantity and unit share one cell so the size reads as one value ("1 L"). Its status
 * switch and remove action stay disabled until approval.
 */
function SkuReadOnlyRow({ sku, heading }: { sku: DraftSku; heading: string }) {
  return (
    <div className={cn(SKU_ROW_GRID, 'ob-numeric min-h-8 text-[0.8rem] text-[var(--ob-ink)] @max-[34rem]:text-xs @max-[21rem]:items-start @max-[21rem]:[&>:nth-child(2)]:col-start-1 @max-[21rem]:[&>:last-child]:mt-4', !sku.active && 'opacity-55')}>
      <div className="col-span-2 min-w-0">
        <div className="grid grid-cols-2 gap-[3px]"><SkuCellLabel>Qty</SkuCellLabel><SkuCellLabel>Unit</SkuCellLabel></div>
        <span className="block truncate font-semibold @max-[21rem]:leading-8">{`${sku.quantity ?? '—'} ${sku.unit}`}</span>
      </div>
      {/* The column names are hidden from assistive tech, so each price names itself. */}
      <div className="min-w-0">
        <SkuCellLabel>MRP</SkuCellLabel>
        <span className="block truncate @max-[21rem]:leading-8"><span className="sr-only">MRP </span><span>{formatSkuPrice(sku.listPrice)}</span></span>
      </div>
      <div className="min-w-0">
        <SkuCellLabel>Discounted price</SkuCellLabel>
        <span className="block truncate @max-[21rem]:leading-8"><span className="sr-only">Discounted price </span><span>{formatSkuPrice(sku.salePrice)}</span></span>
      </div>
      <SkuSwitchCell>
        <SkuStatusSwitch heading={heading} active={sku.active} disabled />
      </SkuSwitchCell>
      <SkuRemoveButton heading={heading} active={sku.active} disabled />
    </div>
  )
}

export function SkuStep({ issues, markMissing = false }: {
  issues: ValidationIssue[]
  /** Step 6 is done but needs attention: mark the products still without a valid size. */
  markMissing?: boolean
}) {
  const store = useOnboardingStoreApi()
  const copy = useSetupCopy()
  const fullDraft = useContextOnboardingStore((state) => state.draft)
  const saved = useSavedCatalog()
  // Only saved products take sizes: a product picked on Step 5 waits, hidden, for its save.
  const draft = useMemo(() => stepCatalog(6, fullDraft, saved), [fullDraft, saved])
  const savedProductKey = saved.products.map((product) => product.id).join(',')
  const savedSkuById = useMemo(() => new Map(saved.skus.map((sku) => [sku.id, sku])), [saved.skus])
  const feedback = useOnboardingFeedback()
  const updateDraft = useContextOnboardingStore((state) => state.updateDraft)
  const measurementCatalog = useContextOnboardingStore((state) => state.measurementCatalog)
  const productMeasurementCatalog = useContextOnboardingStore((state) => state.productMeasurementCatalog)
  const skuLimitReached = useContextOnboardingStore(selectSkuLimitReached)
  const storeIsSubmitted = useContextOnboardingStore(selectStoreIsSubmitted)
  const storeIsApproved = useContextOnboardingStore(selectStoreIsApproved)
  // Products are grouped under their category; any product whose category is not in the
  // draft lands in a trailing "Other products" group rather than disappearing.
  const hasOrphanProducts = draft.products.some(
    (product) => !draft.categories.some((category) => category.id === product.categoryId),
  )
  const groupIds = useMemo<SkuGroupId[]>(
    () => [...draft.categories.map((category) => category.id), ...(hasOrphanProducts ? ['other' as const] : [])],
    [draft.categories, hasOrphanProducts],
  )
  const missing = useMemo(
    () => markMissing ? productsWithoutSize(draft) : [],
    [markMissing, draft],
  )
  // Arriving to finish missing work opens the group holding the first product without a size.
  const firstMissing = draft.products.find((product) => product.id === missing[0])
  const { openId, setOpenId, onToggle } = useSingleOpen<SkuGroupId>(
    groupIds,
    firstMissing ? (draft.categories.some((category) => category.id === firstMissing.categoryId) ? firstMissing.categoryId : 'other') : undefined,
  )

  // Scaffold a size for any saved product without one, and reconcile every existing size to its
  // product's measurement — a size resumed from the account or restored from persistence can
  // carry a measurement that drifted off its product, and Step 6 no longer offers a control
  // to fix it by hand. `reconcileSkuToProductMeasurement` returns the same size when nothing
  // needs to change, so this is idempotent and cannot loop this effect.
  //
  // A store under review cannot add sizes, so it gets no starter row. An approved store gets
  // one as in setup, but its saved sizes are not reconciled behind its back.
  //
  // Otherwise, deliberately no `invalidateFrom`: neither scaffolding nor reconciling is an
  // edit the vendor made. (Invalidation once dropped progress, so a vendor who resumed at
  // Step 9 with one unpriced product lost Steps 7-10 just by opening Step 6; edits no longer
  // take progress away.)
  useEffect(() => {
    if (storeIsSubmitted && !storeIsApproved) return
    const reconcile = !storeIsSubmitted
    const productById = new Map(draft.products.map((product) => [product.id, product]))
    const missingSize = draft.products.some((product) => !draft.skus.some((sku) => sku.productId === product.id))
    const driftedSize = reconcile && draft.skus.some((sku) => {
      const product = productById.get(sku.productId)
      return product ? reconcileSkuToProductMeasurement(sku, product, measurementCatalog) !== sku : false
    })
    if (!missingSize && !driftedSize) return
    const savedProductIds = new Set(savedProductKey.split(',').map(Number))
    updateDraft((current) => {
      const currentProductById = new Map(current.products.map((product) => [product.id, product]))
      const skus = reconcile ? current.skus.map((sku) => {
        const product = currentProductById.get(sku.productId)
        return product ? reconcileSkuToProductMeasurement(sku, product, measurementCatalog) : sku
      }) : [...current.skus]
      for (const product of current.products) {
        if (!savedProductIds.has(product.id)) continue
        if (!skus.some((sku) => sku.productId === product.id)) skus.push(makeSku(product, skus, measurementCatalog))
      }
      return { ...current, skus }
    })
  }, [draft.products, draft.skus, savedProductKey, updateDraft, measurementCatalog, storeIsSubmitted, storeIsApproved])

  // A problem inside a closed category would otherwise be reported with nothing on
  // screen to fix. Only one panel can be open, so open the category holding the first
  // product that has one (or "Other products" for a product outside the chosen categories).
  // Keyed on `issues` alone: edits between Continue presses must not move the vendor,
  // and a list that only shrinks as fields are fixed must not close the panel in use.
  const previousIssues = useRef<ValidationIssue[]>([])
  useEffect(() => {
    const previous = previousIssues.current
    previousIssues.current = issues
    const arrived = issues.some(
      (item) => !previous.some((old) => old.field === item.field && old.message === item.message),
    )
    if (!arrived) return
    const { categories, products, skus } = store.getState().draft
    const faulty = products.find(
      (product) =>
        issues.some((item) => item.field === `product-${product.id}`) ||
        skus.some(
          (sku) => sku.productId === product.id && issues.some((item) => item.field.startsWith(`sku-${sku.id}`)),
        ),
    )
    if (!faulty) return
    setOpenId(categories.some((category) => category.id === faulty.categoryId) ? faulty.categoryId : 'other')
  }, [issues, setOpenId, store])

  // Every product keeps a switched-on size while setting up (Continue checks the rest). A
  // submitted store keeps its own rules: its Continue checks this for approved edits.
  const lastActiveSize = (sku: DraftSku) => !storeIsSubmitted && sku.active
    && !draft.skus.some((item) => item.productId === sku.productId && item.id !== sku.id && item.active)
  const refuseLastActive = (sku: DraftSku) => {
    const product = draft.products.find((item) => item.id === sku.productId)
    feedback.show(`Turn on at least one size for ${product?.name ?? 'this product'}.`, 'warning')
  }

  // Undo puts a saved size back as saved, unless that would leave its product with no size on.
  // Focus stays on the button, which turns back into the cross; a product's only size has an
  // inert cross, so focus moves to that size's quantity instead.
  const undoSku = (sku: DraftSku, savedSku: DraftSku) => {
    if (!savedSku.active && lastActiveSize(sku)) return refuseLastActive(sku)
    updateSku(sku.id, Object.fromEntries(SKU_SAVED_FIELDS.map((key) => [key, savedSku[key]])))
    if (draft.skus.filter((item) => item.productId === sku.productId).length <= 1) {
      window.setTimeout(() => document.getElementById(`sku-${sku.id}-quantity`)?.focus(), 0)
    }
  }

  const updateSku = (skuId: string, patch: Partial<DraftSku>) => updateDraft(
    (current) => ({
      ...current,
      skus: current.skus.map((sku) => sku.id === skuId ? { ...sku, ...patch } : sku),
    }),
    6,
  )

  const removeSku = (sku: DraftSku) => {
    const productSkuCount = draft.skus.filter((item) => item.productId === sku.productId).length
    if (productSkuCount <= 1) return
    if (lastActiveSize(sku)) return refuseLastActive(sku)

    updateDraft(
      (current) => {
        const remainingForProduct = current.skus.filter((item) => item.productId === sku.productId)
        if (remainingForProduct.length <= 1) return current
        return { ...current, skus: current.skus.filter((item) => item.id !== sku.id) }
      },
      6,
    )
    // The removed row took focus with it; keep the vendor in this product rather than
    // dropping focus to the page. "+ Size" is the natural next action, unless the plan
    // limit has disabled it, in which case a remaining size's quantity is next best.
    const fallbackSku = draft.skus.find((item) => item.productId === sku.productId && item.id !== sku.id)
    window.setTimeout(() => {
      const addButton = document.getElementById(`sku-add-${sku.productId}`)
      if (addButton instanceof HTMLButtonElement && !addButton.disabled) addButton.focus()
      else if (fallbackSku) document.getElementById(`sku-${fallbackSku.id}-quantity`)?.focus()
    }, 0)
  }

  if (!draft.products.length) {
    return <EmptyState title="Choose products first" description={copy.chooseProductsFirst} />
  }

  const renderSkuRow = (
    product: SelectedProduct,
    sku: DraftSku,
    index: number,
    productSkus: DraftSku[],
    expectedMeasurement: ReturnType<typeof expectedMeasurementFor>,
  ) => {
    const heading = skuHeading(sku, index)
    // Product-qualified so two products' "1 L" sizes stay distinguishable.
    const groupLabel = `${product.name}, ${heading} size`
    // A store under review keeps its saved sizes locked in the read-only row. An approved
    // store edits saved sizes in place, like the new sizes it adds.
    if (storeIsSubmitted && !storeIsApproved && isAccountSkuId(sku.id)) {
      return (
        <fieldset key={sku.id} disabled className="min-w-0 border-0 p-0" aria-label={groupLabel}>
          <SkuReadOnlyRow sku={sku} heading={heading} />
        </fieldset>
      )
    }
    const measurement = expectedMeasurement ?? sku.measurementType
    // Without units to offer, the size's own unit still shows instead of an empty picker.
    const units = unitsForMeasurement(measurement, measurementCatalog)
    const inputId = (key: string) => `sku-${sku.id}-${key}`
    const issueFor = (key: string) => issues.find((item) => item.field === inputId(key))?.message
    const fieldA11y = (key: (typeof SKU_FIELDS)[number]['key']) => ({
      id: inputId(key),
      'aria-label': SKU_FIELDS.find((field) => field.key === key)?.label,
      'aria-invalid': issueFor(key) ? true : undefined,
      'aria-describedby': issueFor(key) ? `${inputId(key)}-error` : undefined,
    })
    // Row-level issues (an unrecognised ID, measurement drift) name the size itself, not
    // one of its inputs, so they describe the whole row and are the focus target for it.
    const rowId = `sku-${sku.id}`
    const rowIssue = issues.find((item) => item.field === rowId)?.message
    // A saved size shows each changed field and offers Undo. A new size is marked only as an
    // optional extra, on a product that already has a saved size: never the first.
    const savedSku = savedSkuById.get(sku.id)
    const changed = (key: SkuSavedField) => savedSku !== undefined && savedSku[key] !== sku[key]
    const edited = SKU_SAVED_FIELDS.some(changed)
    const extra = !savedSku && saved.skus.some((item) => item.productId === sku.productId)
    // A field's error sits directly under its own input, so only that column grows.
    const fieldError = (key: (typeof SKU_FIELDS)[number]['key']) => {
      const message = issueFor(key)
      return message ? (
        <p id={`${inputId(key)}-error`} className="mt-1 text-xs font-medium break-words text-destructive @max-[34rem]:text-[0.65rem] @max-[34rem]:leading-tight @max-[34rem]:wrap-normal">{message}</p>
      ) : null
    }
    return (
      <fieldset
        key={sku.id}
        id={rowId}
        className={cn(
          // Border plus padding equal the pull-back, and the border is always there, so the
          // columns stay level with the header and marking a row never moves or grows it.
          '-mx-1.5 min-w-0 rounded-lg border-2 border-transparent px-1 py-0.5',
          extra && 'border-dashed border-[var(--ob-brand)]',
        )}
        // The marks are visual only.
        aria-label={extra ? `${groupLabel}, not saved` : edited ? `${groupLabel}, unsaved changes` : groupLabel}
        aria-describedby={rowIssue ? `${rowId}-error` : undefined}
      >
        <div className={cn(SKU_ROW_GRID, 'items-start @max-[21rem]:[&>:nth-child(3)]:col-start-1 @max-[21rem]:[&>:last-child]:mt-4', !sku.active && 'opacity-55')}>
          <div className="min-w-0">
            <SkuCellLabel>Qty</SkuCellLabel>
            <input
              {...fieldA11y('quantity')}
              type="number"
              min={measurement === 'COUNT' ? '1' : '0.000001'}
              step={measurement === 'COUNT' ? '1' : 'any'}
              placeholder="Qty"
              value={sku.quantity ?? ''}
              onChange={(event) => updateSku(sku.id, { quantity: parseDraftNumber(event.target.value) })}
              onWheel={(event) => event.currentTarget.blur()}
              className={cn(skuNumberClass, changed('quantity') && skuChangedClass)}
            />
            {fieldError('quantity')}
          </div>
          <div className="min-w-0">
            <SkuCellLabel>Unit</SkuCellLabel>
            <select
              {...fieldA11y('unit')}
              value={sku.unit}
              onChange={(event) => updateSku(sku.id, { unit: event.target.value })}
              className={cn(skuSelectClass, changed('unit') && skuChangedClass)}
            >
              {(units.length || !sku.unit ? units : [sku.unit]).map((unit) => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </select>
            {fieldError('unit')}
          </div>
          <div className="min-w-0">
            <SkuCellLabel>MRP</SkuCellLabel>
            <input
              {...fieldA11y('list-price')}
              type="number"
              min="1"
              step="1"
              placeholder="MRP ₹"
              value={sku.listPrice ?? ''}
              onChange={(event) => updateSku(sku.id, { listPrice: parseDraftNumber(event.target.value) })}
              onWheel={(event) => event.currentTarget.blur()}
              className={cn(skuNumberClass, changed('listPrice') && skuChangedClass)}
            />
            {fieldError('list-price')}
          </div>
          <div className="min-w-0">
            <SkuCellLabel>Discounted price</SkuCellLabel>
            <input
              {...fieldA11y('sale-price')}
              type="number"
              min="1"
              step="1"
              placeholder="Discounted ₹"
              value={sku.salePrice ?? ''}
              onChange={(event) => updateSku(sku.id, { salePrice: parseDraftNumber(event.target.value) })}
              onWheel={(event) => event.currentTarget.blur()}
              className={cn(skuNumberClass, changed('salePrice') && skuChangedClass)}
            />
            {fieldError('sale-price')}
          </div>
          <SkuSwitchCell>
            <SkuStatusSwitch
              heading={heading}
              active={sku.active}
              changed={changed('active')}
              onChange={(active) => active || !lastActiveSize(sku) ? updateSku(sku.id, { active }) : refuseLastActive(sku)}
            />
          </SkuSwitchCell>
          <SkuRemoveButton
            heading={heading}
            active={sku.active}
            inert={productSkus.length <= 1}
            onClick={() => removeSku(sku)}
            onUndo={savedSku && edited ? () => undoSku(sku, savedSku) : undefined}
          />
        </div>
        {rowIssue ? (
          <p id={`${rowId}-error`} className="mt-1 px-0.5 text-xs font-medium text-destructive">{rowIssue}</p>
        ) : null}
      </fieldset>
    )
  }

  const renderProduct = (product: SelectedProduct) => {
    const productSkus = draft.skus.filter((sku) => sku.productId === product.id)
    // The one measurement every size of this product must carry. Sources the unit and
    // quantity controls; `sku.measurementType` is the fallback only until the reconcile
    // effect has synced it to the product.
    const expectedMeasurement = expectedMeasurementFor(product, measurementCatalog)
    // The same trustworthy product metadata Step 5 shows, resolved only from the product's
    // own measurement — never guessed or borrowed. Keeps the product-owned measurement and
    // its valid units in view while the vendor prices sizes.
    const measurementSummary = productMeasurementSummary(product, productMeasurementCatalog)
    const unitSummary = measurementSummary.units.length
      ? `${measurementSummary.units.join(', ')}${measurementSummary.additionalUnitCount ? ` +${measurementSummary.additionalUnitCount}` : ''}`
      : 'Units unavailable'
    const attention = missing.includes(product.id)
    return (
      <div
        key={product.id}
        id={`product-${product.id}`}
        role="group"
        aria-labelledby={`sku-product-${product.id}`}
        data-attention={attention || undefined}
        className={cn(
          'min-w-0',
          // Products are ruled sections, not boxes inside the panel. Only missing work is boxed,
          // inset from the panel so the two amber borders do not read as one double line.
          attention
            ? 'rounded-lg border border-[var(--md-warning)] px-2.5 py-2.5'
            : 'border-t border-[var(--ob-line-soft)] pt-3 first:border-t-0 first:pt-0 [[data-attention]+&]:border-t-0 [[data-attention]+&]:pt-0',
        )}
      >
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h4 id={`sku-product-${product.id}`} className="truncate font-display text-sm font-semibold text-[var(--ob-ink)]">{product.name}</h4>
              {attention ? <Badge tone="warning">Needs a size</Badge> : null}
            </div>
            <p className="mt-0.5 text-xs leading-4 text-balance text-[var(--ob-ink-soft)]">
              {measurementSummary.measurement ? (
                <>
                  <span className="font-medium text-[var(--ob-ink)]">{measurementSummary.measurement}</span>
                  {` ·\u00a0${unitSummary}`}
                </>
              ) : 'Measurement unavailable'}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            id={`sku-add-${product.id}`}
            aria-label={`Add another size to ${product.name}`}
            disabled={skuLimitReached}
            onClick={() => {
              if (skuLimitReached) return
              updateDraft((current) => ({ ...current, skus: [...current.skus, makeSku(product, current.skus, measurementCatalog)] }), 6)
            }}
            className="relative shrink-0 px-2 font-semibold text-[var(--ob-brand-ink)] before:absolute before:inset-x-0 before:-inset-y-1 hover:bg-[var(--ob-brand-soft)] hover:text-[var(--ob-brand-ink)] motion-reduce:transition-none dark:hover:bg-[var(--ob-brand-soft)]"
          >
            + Size
          </Button>
        </div>
        <FieldError issues={issues} field={`product-${product.id}`} />
        <SkuHeaderRow />
        <div className="space-y-2 @max-[21rem]:space-y-3.5">
          {productSkus.map((sku, index) => renderSkuRow(product, sku, index, productSkus, expectedMeasurement))}
        </div>
      </div>
    )
  }

  const groups: Array<{ id: SkuGroupId; name: string; products: SelectedProduct[] }> = [
    ...draft.categories.map((category) => ({
      id: category.id,
      name: category.name,
      products: draft.products.filter((product) => product.categoryId === category.id),
    })),
    ...(hasOrphanProducts
      ? [{
          id: 'other' as const,
          name: 'Other products',
          products: draft.products.filter(
            (product) => !draft.categories.some((category) => category.id === product.categoryId),
          ),
        }]
      : []),
  ]

  return (
    <div className="space-y-5">
      {/* Step-wide size issues (a failed save) have no single input, so this area carries them,
          with the plan limit, and is the focus target for field `skus`. With neither to show it
          takes no room. */}
      <div id="skus" className="space-y-2 empty:hidden" aria-describedby={issues.some((item) => item.field === 'skus') ? 'skus-error' : undefined}>
        {skuLimitReached ? <StepNotice message={copy.sizeLimitReached} /> : null}
        <FieldError issues={issues} field="skus" />
      </div>
      <div>
        <div className="space-y-3">
          {groups.map((group) => {
            const count = group.products.length
            const needSize = group.products.filter((product) => missing.includes(product.id)).length
            const meta = (count ? `${count} ${count === 1 ? 'product' : 'products'}` : 'No products')
              + (needSize ? ` · ${needSize} ${needSize === 1 ? 'needs' : 'need'} a size` : '')
            return (
              <CategoryPanel
                key={group.id}
                id={`sku-category-${group.id}`}
                open={openId === group.id}
                onToggle={onToggle(group.id)}
                name={group.name}
                meta={meta}
                count={count}
                attention={needSize > 0}
              >
                {count ? (
                  <div className="space-y-4">{group.products.map(renderProduct)}</div>
                ) : (
                  <p className="text-xs text-[var(--ob-ink-soft)]">No products in this category.</p>
                )}
              </CategoryPanel>
            )
          })}
        </div>
        {openId === null ? (
          <p className="mt-3 text-center text-xs text-[var(--ob-ink-soft)]">Tap a category to set prices.</p>
        ) : null}
      </div>
    </div>
  )
}

function RadioCard({
  name,
  value,
  checked,
  title,
  description,
  onChange,
}: {
  name: string
  value: string
  checked: boolean
  title: string
  description: string
  onChange: () => void
}) {
  return (
    <label className={cn(
      // Focus is an offset outline, so it never reads as chosen.
      'relative block h-full cursor-pointer rounded-xl border p-3.5 shadow-[0_1px_2px_rgba(16,36,29,0.04)] transition-[border-color,background-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none',
      checked
        ? 'border-[var(--ob-brand)] bg-[var(--ob-brand-soft)]'
        : 'border-[var(--ob-line)] bg-[var(--ob-sheet)] hover:border-[color-mix(in_srgb,var(--ob-brand)_50%,var(--ob-line))] hover:bg-[var(--ob-brand-soft)]/40',
    )}>
      <span className="flex items-start gap-3">
        <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--ob-brand)] outline-none" />
        <span className="min-w-0">
          <strong className={cn('block text-sm leading-5 text-[var(--ob-ink)]', checked && 'text-[var(--md-green-800)] dark:text-[var(--ob-ink)]')}>{title}</strong>
          <span className="mt-1 block text-xs leading-5 text-[var(--ob-ink-soft)]">{description}</span>
        </span>
      </span>
    </label>
  )
}

/** Step 7 issue fields that name a group of inputs rather than one input. */
const SCHEDULE_GROUP_FIELDS = ['fixed-window', 'customer-date-range', 'predefined-days', 'prep-range'] as const

export function DeliveryStep({ issues }: { issues: ValidationIssue[] }) {
  const copy = useSetupCopy()
  const draft = useContextOnboardingStore((state) => state.draft)
  const updateDraft = useContextOnboardingStore((state) => state.updateDraft)
  const delivery = draft.delivery
  const hasHomeDelivery = delivery.fulfillmentType !== 'STORE_PICKUP'

  const updateDelivery = (updater: (delivery: DeliveryDraft) => DeliveryDraft) => updateDraft(
    (current) => ({ ...current, delivery: updater(current.delivery) }),
    7,
  )

  const setFulfillment = (fulfillmentType: DeliveryDraft['fulfillmentType']) => updateDraft(
    (current) => ({
      ...current,
      delivery: { ...current.delivery, fulfillmentType },
    }),
    7,
  )

  const issueMessage = (field: string) => issues.find((item) => item.field === field)?.message
  const describedBy = (field: string) => issueMessage(field) ? `${field}-error` : undefined

  const addSlot = () => updateDelivery((current) => ({
    ...current,
    slots: [...current.slots, { id: `draft-slot-${Math.max(0, ...current.slots.map((slot) => Number(slot.id.replace('draft-slot-', '')) || 0)) + 1}`, startTime: '09:00', endTime: '12:00' }],
  }))

  return (
    <div>
      <StepSection id="fulfillment" title="Fulfilment">
        {/* `fulfillment` is the step-wide issue field (a failed save), so the choice group
            carries its message and takes focus for it. */}
        <div
          id="fulfillment"
          aria-describedby={issues.some((item) => item.field === 'fulfillment') ? 'fulfillment-error' : undefined}
          className="grid gap-3 @min-[38rem]:grid-cols-3"
        >
          <RadioCard name="fulfillment" value="HOME_DELIVERY" checked={delivery.fulfillmentType === 'HOME_DELIVERY'} title="Home delivery" description="Deliver orders to customers." onChange={() => setFulfillment('HOME_DELIVERY')} />
          <RadioCard name="fulfillment" value="STORE_PICKUP" checked={delivery.fulfillmentType === 'STORE_PICKUP'} title="Store pickup" description={copy.storePickup} onChange={() => setFulfillment('STORE_PICKUP')} />
          <RadioCard name="fulfillment" value="BOTH" checked={delivery.fulfillmentType === 'BOTH'} title="Both" description="Let customers choose at checkout." onChange={() => setFulfillment('BOTH')} />
        </div>
        <FieldError issues={issues} field="fulfillment" />
      </StepSection>

      {hasHomeDelivery ? (
        <>
          <StepSection id="delivery-schedule" title="Delivery schedule">
            <div className="grid gap-2 @min-[32rem]:grid-cols-2">
              {([
                ['FIXED_WINDOW', 'Fixed window', 'Deliver within a minimum and maximum number of days.'],
                ['CUSTOMER_SELECT_DATE', 'Customer selects date', 'Let customers choose an exact date within a range.'],
                ['PREDEFINED_DAYS', 'Predefined days', 'Deliver only on selected weekdays.'],
                ['INSTANT', 'Instant', 'Use preparation time and same-day operating hours.'],
              ] as Array<[SchedulingStrategy, string, string]>).map(([value, title, description]) => (
                <RadioCard key={value} name="schedule" value={value} checked={delivery.schedulingStrategy === value} title={title} description={description} onChange={() => updateDelivery((current) => ({ ...current, schedulingStrategy: value }))} />
              ))}
            </div>
            <div className="mt-3 rounded-xl border border-[var(--ob-line)] bg-[var(--ob-canvas)]/70 p-4">
              {delivery.schedulingStrategy === 'FIXED_WINDOW' ? (
                <div id="fixed-window" aria-describedby={describedBy('fixed-window')} className="grid gap-3 @min-[32rem]:grid-cols-2">
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Minimum delivery days" type="number" min="0" value={delivery.fixedWindow.minDeliveryDays} onChange={(event) => updateDelivery((current) => ({ ...current, fixedWindow: { ...current.fixedWindow, minDeliveryDays: Number(event.target.value) } }))} />
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Maximum delivery days" type="number" min="1" value={delivery.fixedWindow.maxDeliveryDays} onChange={(event) => updateDelivery((current) => ({ ...current, fixedWindow: { ...current.fixedWindow, maxDeliveryDays: Number(event.target.value) } }))} />
                </div>
              ) : null}
              {delivery.schedulingStrategy === 'CUSTOMER_SELECT_DATE' ? (
                <div id="customer-date-range" aria-describedby={describedBy('customer-date-range')} className="grid gap-3 @min-[38rem]:grid-cols-3">
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Minimum advance days" type="number" min="0" value={delivery.customerSelectDate.minAdvanceBookingDays} onChange={(event) => updateDelivery((current) => ({ ...current, customerSelectDate: { ...current.customerSelectDate, minAdvanceBookingDays: Number(event.target.value) } }))} />
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Maximum advance days" type="number" min="1" value={delivery.customerSelectDate.maxAdvanceBookingDays} onChange={(event) => updateDelivery((current) => ({ ...current, customerSelectDate: { ...current.customerSelectDate, maxAdvanceBookingDays: Number(event.target.value) } }))} />
                  <Input className={cn(stepInputClass, 'ob-numeric')} id="customer-cutoff" error={issueMessage('customer-cutoff')} label="Daily cutoff" type="time" value={delivery.customerSelectDate.cutoffTime} onChange={(event) => updateDelivery((current) => ({ ...current, customerSelectDate: { ...current.customerSelectDate, cutoffTime: event.target.value } }))} />
                </div>
              ) : null}
              {delivery.schedulingStrategy === 'PREDEFINED_DAYS' ? (
                <div>
                  <div id="predefined-days" aria-describedby={describedBy('predefined-days')} className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((day) => {
                      const selected = delivery.predefinedDays.days.includes(day.value)
                      return <button key={day.value} type="button" aria-pressed={selected} onClick={() => updateDelivery((current) => ({ ...current, predefinedDays: { ...current.predefinedDays, days: selected ? current.predefinedDays.days.filter((value) => value !== day.value) : [...current.predefinedDays.days, day.value] } }))} className={cn(
                        'min-h-10 min-w-12 cursor-pointer rounded-full border px-3.5 text-sm font-medium outline-none transition-colors focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none',
                        // Green 700, not --ob-brand: white text on the lighter green is under 4.5:1.
                        selected
                          ? 'border-[var(--md-green-700)] bg-[var(--md-green-700)] text-white'
                          : 'border-[var(--ob-line)] bg-[var(--ob-sheet)] text-[var(--ob-ink)] hover:border-[color-mix(in_srgb,var(--ob-brand)_45%,var(--ob-line))] hover:bg-[var(--ob-brand-soft)]/50',
                      )}>{day.label}</button>
                    })}
                  </div>
                  <div className="mt-3 max-w-xs"><Input className={cn(stepInputClass, 'ob-numeric')} id="max-orders" error={issueMessage('max-orders')} label="Maximum orders per day" type="number" min="1" value={delivery.predefinedDays.maxOrdersPerDay} onChange={(event) => updateDelivery((current) => ({ ...current, predefinedDays: { ...current.predefinedDays, maxOrdersPerDay: Number(event.target.value) } }))} /></div>
                </div>
              ) : null}
              {delivery.schedulingStrategy === 'INSTANT' ? (
                <div id="prep-range" aria-describedby={describedBy('prep-range')} className="grid gap-3 @min-[32rem]:grid-cols-2">
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Minimum prep minutes" type="number" min="1" value={delivery.instant.minPrepTimeMinutes} onChange={(event) => updateDelivery((current) => ({ ...current, instant: { ...current.instant, minPrepTimeMinutes: Number(event.target.value) } }))} />
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Maximum prep minutes" type="number" min="1" value={delivery.instant.maxPrepTimeMinutes} onChange={(event) => updateDelivery((current) => ({ ...current, instant: { ...current.instant, maxPrepTimeMinutes: Number(event.target.value) } }))} />
                  <Input className={cn(stepInputClass, 'ob-numeric')} id="operating-until" error={issueMessage('operating-until')} label="Operating until" type="time" value={delivery.instant.operatingUntil} onChange={(event) => updateDelivery((current) => ({ ...current, instant: { ...current.instant, operatingUntil: event.target.value } }))} />
                  <Input className={cn(stepInputClass, 'ob-numeric')} id="order-cutoff" error={issueMessage('order-cutoff')} label="Order cutoff" type="time" value={delivery.instant.orderCutoffTime} onChange={(event) => updateDelivery((current) => ({ ...current, instant: { ...current.instant, orderCutoffTime: event.target.value } }))} />
                </div>
              ) : null}
              {/* Inputs with their own id carry their message; these range and day-group issues
                  describe the container above, which takes focus for them. */}
              {issues.filter((item) => (SCHEDULE_GROUP_FIELDS as readonly string[]).includes(item.field)).map((item) => <p key={`${item.field}-${item.message}`} id={`${item.field}-error`} className="mt-2 text-xs font-medium text-destructive">{item.message}</p>)}
            </div>
          </StepSection>

          <StepSection id="shipping-charge-section" title="Delivery charge">
            <div className="grid gap-3 @min-[32rem]:grid-cols-3">
              <RadioCard name="shipping" value="FLAT" checked={delivery.shippingStrategy === 'FLAT'} title="Flat charge" description="Use one delivery charge for every order." onChange={() => updateDelivery((current) => ({ ...current, shippingStrategy: 'FLAT' }))} />
              <RadioCard name="shipping" value="ORDER_AMOUNT_THRESHOLD" checked={delivery.shippingStrategy === 'ORDER_AMOUNT_THRESHOLD'} title="Free over a threshold" description="Charge delivery below a chosen order amount." onChange={() => updateDelivery((current) => ({ ...current, shippingStrategy: 'ORDER_AMOUNT_THRESHOLD' }))} />
              <RadioCard name="shipping" value="CALCULATED_AFTER_ORDER" checked={delivery.shippingStrategy === 'CALCULATED_AFTER_ORDER'} title="Calculated after order" description="No upfront charge — you review the order value and delivery address, then inform the customer." onChange={() => updateDelivery((current) => ({ ...current, shippingStrategy: 'CALCULATED_AFTER_ORDER' }))} />
            </div>
            {delivery.shippingStrategy === 'CALCULATED_AFTER_ORDER' ? (
              <p className="mt-3 rounded-xl border border-[var(--ob-line)] bg-[var(--ob-canvas)]/70 px-3.5 py-3 text-sm leading-6 text-[var(--ob-ink-soft)]">
                Customers will see: “Delivery charges will be calculated based on your order value and delivery address, and will be shared after you place the order.”
              </p>
            ) : (
              <div className="mt-3 grid gap-3 @min-[32rem]:grid-cols-2">
                <Input className={cn(stepInputClass, 'ob-numeric')} id="shipping-charge" label="Delivery charge (₹)" type="number" min="0" step="0.01" value={delivery.shipping.charge} error={issues.find((item) => item.field === 'shipping-charge')?.message} onChange={(event) => updateDelivery((current) => ({ ...current, shipping: { ...current.shipping, charge: Number(event.target.value) } }))} />
                {delivery.shippingStrategy === 'ORDER_AMOUNT_THRESHOLD' ? <Input className={cn(stepInputClass, 'ob-numeric')} id="free-threshold" label="Free delivery above (₹)" type="number" min="0" step="0.01" value={delivery.shipping.freeDeliveryThreshold} error={issues.find((item) => item.field === 'free-threshold')?.message} onChange={(event) => updateDelivery((current) => ({ ...current, shipping: { ...current.shipping, freeDeliveryThreshold: Number(event.target.value) } }))} /> : null}
              </div>
            )}
          </StepSection>

          <StepSection
            id="delivery-slots"
            title="Delivery slots"
            description="Optional delivery windows."
            aside={<Button variant="outline" size="sm" className={cn(brandOutline, 'h-10')} onClick={addSlot}><PlusIcon className="size-4" /> Add slot</Button>}
          >
            <div className="space-y-2">
              {delivery.slots.map((slot) => (
                <div key={slot.id} id={`slot-${slot.id}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 @max-[24rem]:grid-cols-[minmax(0,1fr)_auto] rounded-xl border border-[var(--ob-line)] bg-[var(--ob-canvas)]/70 p-3">
                  <Input className={cn(stepInputClass, 'ob-numeric')} label="Starts" type="time" value={slot.startTime} onChange={(event) => updateDelivery((current) => ({ ...current, slots: current.slots.map((item) => item.id === slot.id ? { ...item, startTime: event.target.value } : item) }))} />
                  <div className="min-w-0 @max-[24rem]:col-start-1"><Input className={cn(stepInputClass, 'ob-numeric')} label="Ends" type="time" value={slot.endTime} onChange={(event) => updateDelivery((current) => ({ ...current, slots: current.slots.map((item) => item.id === slot.id ? { ...item, endTime: event.target.value } : item) }))} /></div>
                  <Button variant="ghost" size="sm" className="size-11 px-0 text-[var(--ob-ink-soft)] hover:bg-destructive/10 hover:text-destructive motion-reduce:transition-none dark:hover:bg-destructive/20" aria-label="Remove delivery slot" onClick={() => updateDelivery((current) => ({ ...current, slots: current.slots.filter((item) => item.id !== slot.id) }))}><Trash2Icon className="size-4" aria-hidden="true" /></Button>
                  <div className="col-span-full"><FieldError issues={issues} field={`slot-${slot.id}`} /></div>
                </div>
              ))}
              {!delivery.slots.length ? <p className="text-sm text-[var(--ob-ink-soft)]">No restricted time slots. Customers can use the configured scheduling strategy.</p> : null}
            </div>
          </StepSection>
        </>
      ) : (
        <div className="mt-7">
          <Hint>Home-delivery scheduling and shipping charges are hidden because this store currently offers pickup only.</Hint>
        </div>
      )}

      <StepSection id="consent" title="Order consent" description="Optional customer message.">
        <div id="consent" aria-describedby={describedBy('consent')} className="grid gap-3 @min-[32rem]:grid-cols-2">
          <Input className={stepInputClass} label="Consent title (optional)" value={delivery.consentTitle} onChange={(event) => updateDelivery((current) => ({ ...current, consentTitle: event.target.value }))} />
          <Input className={stepInputClass} label="Consent message (optional)" value={delivery.consentText} onChange={(event) => updateDelivery((current) => ({ ...current, consentText: event.target.value }))} />
          <div className="@min-[32rem]:col-span-2"><FieldError issues={issues} field="consent" /></div>
        </div>
      </StepSection>
    </div>
  )
}

export function PaymentStep({ issues, vendorId = null, savesReachStore = false }: {
  issues: ValidationIssue[]
  vendorId?: string | null
  savesReachStore?: boolean
}) {
  const copy = useSetupCopy()
  const draft = useContextOnboardingStore((state) => state.draft)
  const runtime = useContextOnboardingStore((state) => state.runtime)
  const updateDraft = useContextOnboardingStore((state) => state.updateDraft)
  const updateRuntime = useContextOnboardingStore((state) => state.updateRuntime)

  const toggle = (type: PaymentType, enabled: boolean) => updateDraft(
    (current) => {
      let payments = current.payments.map((payment) => payment.type === type
        ? { ...payment, enabled, isDefault: enabled ? payment.isDefault : false }
        : payment)
      if (payments.some((payment) => payment.enabled) && !payments.some((payment) => payment.enabled && payment.isDefault)) {
        const fallbackType = payments.find((payment) => payment.enabled)?.type
        payments = payments.map((payment) => ({
          ...payment,
          isDefault: payment.type === fallbackType,
        }))
      }
      return {
        ...current,
        payments,
      }
    },
    8,
  )

  const setDefault = (type: PaymentType) => updateDraft(
    (current) => ({
      ...current,
      payments: current.payments.map((payment) => ({ ...payment, isDefault: payment.enabled && payment.type === type })),
    }),
    8,
  )

  // Setup offers UPI and cash. Other saved methods are kept as they are.
  const offered = draft.payments.filter((payment) => payment.type === 'PRE_PAID' || payment.type === 'CASH_ON_DELIVERY')
  const kept = draft.payments.filter((payment) => !offered.includes(payment))
  const paymentOptionsError = issues.some((item) => item.field === 'payment-options')
  const paymentDefaultError = issues.some((item) => item.field === 'payment-default')

  const updatePaymentDetails = (patch: Partial<PaymentDetailsRuntime>) => updateRuntime({
    paymentDetails: { ...runtime.paymentDetails, ...patch },
  }, 8)

  return (
    <div className="space-y-5">
      <div id="payment-options" aria-describedby={paymentOptionsError ? 'payment-options-error' : undefined} className="space-y-3">
        {offered.map((payment) => {
          const label = PAYMENT_LABELS[payment.type as KnownPaymentType]
          return (
            <section key={payment.type} className={cn(
              // The card stays white so the UPI fields and QR read on calm ground.
              'rounded-xl border bg-[var(--ob-sheet)] p-4 shadow-[0_1px_2px_rgba(16,36,29,0.04)] transition-[border-color] motion-reduce:transition-none',
              payment.enabled ? 'border-[var(--ob-brand)]' : 'border-[var(--ob-line)]',
            )}>
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <label className="flex min-w-0 flex-[1_1_13rem] cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={payment.enabled} onChange={(event) => toggle(payment.type, event.target.checked)} className="mt-2.5 size-4 shrink-0 cursor-pointer accent-[var(--ob-brand)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)]" />
                  <PaymentMethodIcon type={payment.type} enabled={payment.enabled} />
                  <span className="min-w-0 pt-0.5">
                    <strong className="block text-sm text-[var(--ob-ink)]">{label.title}</strong>
                    <span className="mt-1 block text-xs leading-5 text-[var(--ob-ink-soft)]">{label.description}</span>
                  </span>
                </label>
                <label className={cn(
                  'ml-auto inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none',
                  payment.isDefault
                    ? 'border-[color-mix(in_srgb,var(--ob-brand)_40%,var(--ob-line))] bg-[var(--ob-brand-soft)] text-[var(--ob-brand-ink)]'
                    : 'border-[var(--ob-line)] bg-[var(--ob-sheet)] text-[var(--ob-ink)]',
                  payment.enabled ? 'cursor-pointer hover:border-[color-mix(in_srgb,var(--ob-brand)_50%,var(--ob-line))]' : 'cursor-not-allowed opacity-50',
                )}>
                  <input type="radio" name="default-payment" aria-describedby={paymentDefaultError ? 'payment-default-error' : undefined} checked={payment.isDefault} disabled={!payment.enabled} onChange={() => setDefault(payment.type)} className="accent-[var(--ob-brand)] outline-none enabled:cursor-pointer" /> Default
                </label>
              </div>

              {payment.enabled && payment.type === 'PRE_PAID' ? (
                <div className="mt-4 grid gap-3 border-t border-[var(--ob-line)] pt-4 @min-[32rem]:grid-cols-2">
                  <Input
                    className={stepInputClass}
                    id="upi-id"
                    label="UPI ID"
                    value={runtime.paymentDetails.upiId}
                    error={issues.find((item) => item.field === 'upi-id')?.message}
                    onChange={(event) => updatePaymentDetails({ upiId: event.target.value })}
                    placeholder="name@bank"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                  <Input
                    className={stepInputClass}
                    id="upi-account-holder-name"
                    label="Account holder name"
                    value={runtime.paymentDetails.upiAccountHolderName}
                    error={issues.find((item) => item.field === 'upi-account-holder-name')?.message}
                    onChange={(event) => updatePaymentDetails({ upiAccountHolderName: event.target.value })}
                    autoComplete="off"
                  />
                  <UpiQrInput issues={issues} vendorId={vendorId} savesReachStore={savesReachStore} />
                </div>
              ) : null}
            </section>
          )
        })}
      </div>
      {kept.map((payment) => (
        <p key={payment.type} className="text-sm leading-6 text-[var(--ob-ink-soft)]">
          {copy.paymentKept(payment.type === 'ONLINE' ? 'bank transfer' : `“${payment.label ?? humanizeCode(payment.type)}” payment`, payment.isDefault)}
        </p>
      ))}
      <FieldError issues={issues} field="payment-options" />
      {/* The default radios sit one per method, so this container is the focus target. */}
      <div id="payment-default" aria-describedby={paymentDefaultError ? 'payment-default-error' : undefined}>
        <FieldError issues={issues} field="payment-default" />
      </div>
      {/* `payments` is the step-wide issue field (a failed save); it has no input of its own. */}
      {issues.some((item) => item.field === 'payments') ? (
        <div id="payments" aria-describedby="payments-error"><FieldError issues={issues} field="payments" /></div>
      ) : null}
      {copy.paymentDetailsNote ? <p className="text-xs leading-5 text-[var(--ob-ink-soft)]">{copy.paymentDetailsNote}</p> : null}
    </div>
  )
}
