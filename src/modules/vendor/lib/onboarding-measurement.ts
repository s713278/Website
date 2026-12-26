import type { MeasurementCatalog, MeasurementCatalogEntry, ProductReference } from '@/shared/api'
import type { DraftSku, MeasurementType } from '../types/onboarding'

export type { MeasurementCatalog, MeasurementCatalogEntry }

/** Just the two fields that decide a product's measurement — all the reconcile/guard path needs. */
export type ProductMeasurement = Pick<ProductReference, 'measurementId' | 'measurementName'>

/**
 * How a product is measured, and the units and quantity suggestions that follow from it —
 * sourced from the backend measurement catalog (`GET /v1/measurements/`), not a table baked
 * into the frontend.
 *
 * The catalog's identifiers are not contiguous (there is no 6) and nothing here indexes the
 * list positionally: a product's measurement is resolved by looking its id up in the fetched
 * catalog, and the units are whatever that entry carries. Every function takes the fetched
 * catalog as an argument so the mapping from what a vendor chose to what they are then
 * offered stays testable, which the step component is not.
 */
/** Split the backend's comma-separated `unit` into trimmed, non-empty units. */
export function parseMeasurementUnits(unit: string): string[] {
  return unit
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
}

/** The catalog entry a measurement id names, or null when the catalog does not hold it. */
export function measurementEntryById(
  catalog: MeasurementCatalog,
  id: number | null,
): MeasurementCatalogEntry | null {
  if (id == null) return null
  return catalog.find((entry) => entry.id === id) ?? null
}

/** The catalog entry for a measurement type, or null when the catalog does not offer it. */
export function measurementEntryByType(
  catalog: MeasurementCatalog,
  type: MeasurementType,
): MeasurementCatalogEntry | null {
  return catalog.find((entry) => entry.type === type) ?? null
}

export type ProductMeasurementSummary = {
  measurement: string | null
  units: string[]
  additionalUnitCount: number
}

const MAX_SUMMARY_UNITS = 3
/** Type codes are upper-case words; a display name such as `VOLUME with L` is not one. */
const TYPE_CODE = /^[A-Z][A-Z0-9_]*$/

function measurementTypeFromName(name: string | null): MeasurementType | null {
  const normalized = name?.trim().toUpperCase()
  return normalized && TYPE_CODE.test(normalized) ? normalized : null
}

function measurementEntryForProduct(
  product: ProductMeasurement,
  catalog: MeasurementCatalog,
): MeasurementCatalogEntry | null {
  const type = measurementTypeFromName(product.measurementName)
  return measurementEntryById(catalog, product.measurementId) ??
    (type ? measurementEntryByType(catalog, type) : null)
}

/** Trustworthy Step 5 metadata resolved only from the measurement the product names. */
export function productMeasurementSummary(
  product: ProductMeasurement,
  catalog: MeasurementCatalog,
): ProductMeasurementSummary {
  const entry = measurementEntryForProduct(product, catalog)
  if (!entry) {
    const type = measurementTypeFromName(product.measurementName)
    if (type) {
      return {
        measurement: measurementLabel(type),
        units: [],
        additionalUnitCount: 0,
      }
    }
    return { measurement: null, units: [], additionalUnitCount: 0 }
  }
  return {
    measurement: measurementLabel(entry.type),
    units: entry.units.slice(0, MAX_SUMMARY_UNITS),
    additionalUnitCount: Math.max(0, entry.units.length - MAX_SUMMARY_UNITS),
  }
}

/**
 * The measurement a product is priced in.
 *
 * Resolved from the product's own measurement id looked up in the fetched catalog, then from
 * its measurement name (the sample catalog carries a name and no id), and failing both from
 * the first measurement the catalog offers — so a product the catalog cannot place still
 * lands on a real, offerable measurement rather than an empty unit list. An empty catalog
 * (nothing fetched yet) is the only case that falls back to `COUNT`.
 */
export function measurementFromProduct(
  measurementId: number | null,
  measurementName: string | null,
  catalog: MeasurementCatalog,
): MeasurementType {
  const entry = measurementEntryForProduct({ measurementId, measurementName }, catalog)
  if (entry) return entry.type
  return catalog[0]?.type ?? 'COUNT'
}

/** The units a size may be priced in, for a product measured this way. */
export function unitsForMeasurement(
  type: MeasurementType,
  catalog: MeasurementCatalog,
): string[] {
  return measurementEntryByType(catalog, type)?.units ?? []
}

/** Whether a size of this type is picked by name (S, M, L) rather than typed as a quantity. */
export function hasNamedSizes(type: MeasurementType, catalog: MeasurementCatalog): boolean {
  return measurementEntryByType(catalog, type)?.namedSizes === true
}

/**
 * The unit a newly created size opens with — the first the catalog offers for this type, or
 * blank for a named size, which the vendor must choose.
 */
export function defaultUnitForMeasurement(
  type: MeasurementType,
  catalog: MeasurementCatalog,
): string {
  return hasNamedSizes(type, catalog) ? '' : unitsForMeasurement(type, catalog)[0] ?? ''
}

/**
 * A unit valid for this measurement: the one already stored when the catalog still offers
 * it, otherwise the measurement's first unit. When the catalog lists no units for the
 * measurement — because nothing has been fetched, or it does not carry this type — there is
 * nothing to fall back to, so the stored unit is left as-is rather than blanked. A named size
 * is never swapped for another one: it is blanked for the vendor to choose.
 */
export function reconcileUnitForMeasurement(
  type: MeasurementType,
  unit: string,
  catalog: MeasurementCatalog,
): string {
  const units = unitsForMeasurement(type, catalog)
  if (units.length === 0) return unit
  return units.includes(unit) ? unit : defaultUnitForMeasurement(type, catalog)
}

/** The unit, with the quantity cleared alongside a named size that had to be blanked. */
export function reconcileSizeForMeasurement(
  type: MeasurementType,
  size: Pick<DraftSku, 'unit' | 'quantity'>,
  catalog: MeasurementCatalog,
): Pick<DraftSku, 'unit' | 'quantity'> {
  const unit = reconcileUnitForMeasurement(type, size.unit, catalog)
  return { unit, quantity: !unit && hasNamedSizes(type, catalog) ? null : size.quantity }
}

/**
 * The one measurement every size of a product must carry, or `undefined` when no catalog has
 * loaded to resolve it. An empty catalog is reported as unknown rather than resolved to
 * `COUNT`, so both the reconcile pass and the validation guard treat "cannot resolve yet" the
 * same way — neither snaps a size nor rejects it against an answer it does not have.
 */
export function expectedMeasurementFor(
  product: ProductMeasurement,
  catalog: MeasurementCatalog,
): MeasurementType | undefined {
  return catalog.length
    ? measurementFromProduct(product.measurementId, product.measurementName, catalog)
    : undefined
}

/**
 * Snap a size to its product's measurement, the only measurement it may carry, and fall a
 * now-invalid unit back to a valid one for it. Returns the same reference when nothing needs
 * to change, so a reconcile pass is idempotent and cannot loop a subscribing effect.
 *
 * A size is never reconciled against a catalog that has not loaded — the validation guard,
 * not this, is what rejects a mismatch that survives (see `expectedMeasurementFor`).
 */
export function reconcileSkuToProductMeasurement(
  sku: DraftSku,
  product: ProductMeasurement,
  catalog: MeasurementCatalog,
): DraftSku {
  const measurementType = expectedMeasurementFor(product, catalog)
  if (!measurementType) return sku
  const { unit, quantity } = reconcileSizeForMeasurement(measurementType, sku, catalog)
  if (sku.measurementType === measurementType && sku.unit === unit && sku.quantity === quantity) return sku
  return { ...sku, measurementType, unit, quantity }
}

/** A human label for any measurement type code: `SERVICE_UNIT` reads as "Service unit". */
export function measurementLabel(type: MeasurementType): string {
  const words = type.replaceAll('_', ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
