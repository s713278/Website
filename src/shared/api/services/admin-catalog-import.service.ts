import { adminService, ApiError, vendorsService } from '@mithra/api-client'
import { findDemoPlatformVendor } from '../fixtures/platform-vendors'
import {
  extractStructuredCatalogImportError,
  mapAdminCatalogImportOutcome,
  mapAdminCatalogImportVendor,
  type AdminCatalogImportDetail,
  type AdminCatalogImportOutcome,
  type AdminCatalogImportRowError,
  type AdminCatalogImportVendor,
} from '../mappers/admin-catalog-import'
import { isRecord, readText } from '../mappers/wire-primitives'
import { isLiveApi } from '../mode'
import type { RequestOptions } from '../types'
import { demoDelay } from './demo-delay'

const TEMPLATE_PATH = '/v1/admin/vendors/catalog-import/template'
const UTF8_BOM = '\uFEFF'

export const CATALOG_IMPORT_TEMPLATE_FILENAME = 'vendor-catalog-import-template.csv'

const DEMO_CATALOG_TEMPLATE_CSV = [
  'category,product,qty,unit,price,mrp,description,sku_code',
  'Pickles & Podi,Amla Pickle,500,gr,200,220,Homemade amla pickle,AML-500',
  'Pickles & Podi,Gunpowder,250,gr,140,150,Homemade podi,GUN-250',
  'Breakfast Items,Idli,2,pcs,30,30,Soft steamed rice cakes,IDL-2PC',
].join('\n')

const DEMO_VALID_UNITS = [
  'Acre',
  'dozen',
  'gr',
  'kg',
  'L',
  'ml',
  'pcs',
  'Per Visit',
  'Per Wash',
  'sqft',
  'Time Slot',
] as const

const DEMO_UNIT_BY_LOWER = new Map(DEMO_VALID_UNITS.map((unit) => [unit.toLowerCase(), unit]))

const DEMO_CATEGORIES = [
  'Pickles & Podi',
  'Breakfast Items',
  'Fresh vegetables',
  'Dairy',
  'Bakery',
  'Pooja',
  'Staples',
  'Personal care',
  'Beverages',
  'Snacks',
  'Sweets',
] as const

const DEMO_CATEGORY_BY_LOWER = new Map(DEMO_CATEGORIES.map((name) => [name.toLowerCase(), name]))

const HEADER_ALIASES: Record<string, string> = {
  category: 'category',
  category_name: 'category',
  product: 'product',
  product_name: 'product',
  qty: 'qty',
  quantity: 'qty',
  quantity_value: 'qty',
  unit: 'unit',
  price: 'price',
  selling_price: 'price',
  sale_price: 'price',
  mrp: 'mrp',
  list_price: 'mrp',
  description: 'description',
  sku_code: 'sku_code',
}

const REQUIRED_COLUMNS = ['category', 'product', 'qty', 'unit', 'price'] as const

type DemoVendorImportState = {
  categories: Set<string>
  products: Set<string>
  skus: Set<string>
}

const demoVendorImports = new Map<string, DemoVendorImportState>()

/** Clears in-memory Demo mode catalog imports (used between tests). */
export function resetDemoCatalogImports(): void {
  demoVendorImports.clear()
}

function getDemoVendorState(vendorKey: string): DemoVendorImportState {
  let state = demoVendorImports.get(vendorKey)
  if (!state) {
    state = { categories: new Set(), products: new Set(), skus: new Set() }
    demoVendorImports.set(vendorKey, state)
  }
  return state
}

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[i + 1] === '\n') i += 1
      row.push(field)
      field = ''
      if (row.some((cell) => cell.trim() !== '')) rows.push(row)
      row = []
    } else {
      field += char
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field)
    if (row.some((cell) => cell.trim() !== '')) rows.push(row)
  }
  return rows
}

function parseDemoPrice(raw: string): number | null {
  const cleaned = raw.replace(/₹/g, '').replace(/\bRs\.?/gi, '').replace(/,/g, '').trim()
  if (!cleaned) return null
  const value = Number(cleaned)
  return Number.isFinite(value) && value >= 0 ? value : null
}

function parseDemoQty(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!cleaned) return null
  const value = Number(cleaned)
  return Number.isFinite(value) && value > 0 ? value : null
}

function buildDemoOutcome(payload: {
  vendorId: number
  vendorName: string
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED'
  message: string
  summary: string
  categoriesCreated?: number
  categoriesExisting?: number
  productsCreated?: number
  productsExisting?: number
  skusCreated?: number
  skusExisting?: number
  priceEntriesCreated?: number
  rowsFailed?: number
  errors?: AdminCatalogImportRowError[]
  skuCountByProduct?: Record<string, number>
  details?: AdminCatalogImportDetail[]
}): AdminCatalogImportOutcome {
  const data = {
    vendor_id: payload.vendorId,
    vendor_name: payload.vendorName,
    status: payload.status,
    message: payload.message,
    categories_created: payload.categoriesCreated ?? 0,
    categories_existing: payload.categoriesExisting ?? 0,
    products_created: payload.productsCreated ?? 0,
    products_existing: payload.productsExisting ?? 0,
    total_skus_created: payload.skusCreated ?? 0,
    skus_existing: payload.skusExisting ?? 0,
    price_entries_created: payload.priceEntriesCreated ?? 0,
    subscription_plan_entries_created: 0,
    rows_failed: payload.rowsFailed ?? 0,
    errors: payload.errors ?? [],
    sku_count_by_product: payload.skuCountByProduct ?? {},
    details: payload.details ?? [],
    summary: payload.summary,
  }
  const raw = {
    success: payload.status !== 'FAILED',
    status: payload.status === 'FAILED' ? 400 : 200,
    data,
  }
  return mapAdminCatalogImportOutcome(raw)!
}

async function simulateDemoImport(input: AdminCatalogImportCsvInput): Promise<AdminCatalogImportOutcome> {
  await demoDelay(input.signal)
  const path = `/v1/admin/vendors/${input.vendorId}/catalog-import`
  const fixture = findDemoPlatformVendor(input.vendorId)
  if (!fixture) {
    throw new ApiError('No vendor has this id.', 404, null, path, 'not_found')
  }

  const vendorId = fixture.vendor_id
  const vendorName = fixture.business_name
  const text = (await input.file.text()).replace(/^\uFEFF/, '')
  const rows = parseCsvRows(text)

  if (rows.length === 0) {
    return buildDemoOutcome({
      vendorId,
      vendorName,
      status: 'FAILED',
      message: 'The uploaded CSV file is empty.',
      summary: 'Import failed: empty file',
    })
  }

  const rawHeaders = rows[0].map((header) => header.trim().toLowerCase())
  const headerIndex = new Map<string, number>()
  rawHeaders.forEach((header, index) => {
    const canonical = HEADER_ALIASES[header]
    if (canonical && !headerIndex.has(canonical)) {
      headerIndex.set(canonical, index)
    }
  })

  const missingColumns = REQUIRED_COLUMNS.filter((col) => !headerIndex.has(col))
  if (missingColumns.length > 0) {
    return buildDemoOutcome({
      vendorId,
      vendorName,
      status: 'FAILED',
      message: `Missing required columns: ${missingColumns.join(', ')}.`,
      summary: `Import failed: missing required columns (${missingColumns.join(', ')})`,
    })
  }

  const state = getDemoVendorState(String(vendorId))
  const errors: AdminCatalogImportRowError[] = []
  const details: AdminCatalogImportDetail[] = []
  const skuCountByProduct: Record<string, number> = {}

  let categoriesCreated = 0
  let categoriesExisting = 0
  let productsCreated = 0
  let productsExisting = 0
  let skusCreated = 0
  let skusExisting = 0
  let priceEntriesCreated = 0

  const validCategoriesLabel = DEMO_CATEGORIES.join(', ')
  const validUnitsLabel = DEMO_VALID_UNITS.join(', ')

  for (let i = 1; i < rows.length; i += 1) {
    const lineNumber = i + 1
    const cols = rows[i]
    if (cols.length !== rawHeaders.length) {
      errors.push({
        row: lineNumber,
        field: 'row',
        value: cols.join(','),
        message: `Expected ${rawHeaders.length} columns but found ${cols.length}. Wrap fields containing commas in double quotes.`,
      })
      continue
    }

    const get = (name: string) => {
      const idx = headerIndex.get(name)
      return idx === undefined ? '' : (cols[idx] ?? '').trim()
    }

    const categoryRaw = get('category')
    const productRaw = get('product')
    const qtyRaw = get('qty')
    const unitRaw = get('unit')
    const priceRaw = get('price')
    const mrpRaw = get('mrp')

    if (!categoryRaw) {
      errors.push({ row: lineNumber, field: 'category', value: '', message: 'Category is required.' })
      continue
    }
    const categoryName = DEMO_CATEGORY_BY_LOWER.get(categoryRaw.toLowerCase())
    if (!categoryName) {
      errors.push({
        row: lineNumber,
        field: 'category',
        value: categoryRaw,
        message: `Unknown category '${categoryRaw}'. Valid categories: ${validCategoriesLabel}`,
      })
      continue
    }

    if (!productRaw) {
      errors.push({ row: lineNumber, field: 'product', value: '', message: 'Product is required.' })
      continue
    }

    const qty = parseDemoQty(qtyRaw)
    if (qty === null) {
      errors.push({
        row: lineNumber,
        field: 'qty',
        value: qtyRaw,
        message: `Invalid qty '${qtyRaw}'. Must be a positive number.`,
      })
      continue
    }

    const canonicalUnit = DEMO_UNIT_BY_LOWER.get(unitRaw.toLowerCase())
    if (!canonicalUnit) {
      errors.push({
        row: lineNumber,
        field: 'unit',
        value: unitRaw,
        message: `Invalid unit '${unitRaw}'. Valid units: ${validUnitsLabel}`,
      })
      continue
    }

    const price = parseDemoPrice(priceRaw)
    if (price === null) {
      errors.push({
        row: lineNumber,
        field: 'price',
        value: priceRaw,
        message: `Invalid price '${priceRaw}'. Enter a valid number.`,
      })
      continue
    }

    if (mrpRaw && parseDemoPrice(mrpRaw) === null) {
      errors.push({
        row: lineNumber,
        field: 'mrp',
        value: mrpRaw,
        message: `Invalid mrp '${mrpRaw}'. Enter a valid number.`,
      })
      continue
    }

    const categoryKey = categoryName.toLowerCase()
    if (state.categories.has(categoryKey)) {
      categoriesExisting += 1
    } else {
      state.categories.add(categoryKey)
      categoriesCreated += 1
    }

    const productKey = `${categoryKey}::${productRaw.toLowerCase()}`
    if (state.products.has(productKey)) {
      productsExisting += 1
    } else {
      state.products.add(productKey)
      productsCreated += 1
    }

    const skuKey = `${productRaw.toLowerCase()}::${qty}::${canonicalUnit.toLowerCase()}`
    skuCountByProduct[productRaw] = (skuCountByProduct[productRaw] ?? 0) + 1

    if (state.skus.has(skuKey)) {
      skusExisting += 1
      details.push({
        type: 'SKU',
        name: `${productRaw} ${qty} ${canonicalUnit}`,
        action: 'SKIPPED',
        id: null,
        message: 'Already exists for this vendor',
      })
    } else {
      state.skus.add(skuKey)
      skusCreated += 1
      priceEntriesCreated += 1
      details.push({
        type: 'SKU',
        name: `${productRaw} ${qty} ${canonicalUnit}`,
        action: 'CREATED',
        id: state.skus.size,
        message: `Priced at ₹${price}`,
      })
    }
  }

  const rowsFailed = errors.length
  const status: 'SUCCESS' | 'PARTIAL' | 'FAILED' =
    rowsFailed > 0 && (skusCreated > 0 || skusExisting > 0)
      ? 'PARTIAL'
      : rowsFailed > 0
        ? 'FAILED'
        : 'SUCCESS'

  const message =
    status === 'SUCCESS'
      ? 'Import completed successfully.'
      : status === 'PARTIAL'
        ? 'Import completed with row errors - see errors list'
        : 'Import failed with row errors - see errors list'

  const summary =
    status === 'FAILED'
      ? `Import failed: 0 SKUs created, ${rowsFailed} rows failed`
      : `Import ${status.toLowerCase()}: ${skusCreated} SKUs created, ${skusExisting} existing skipped, ${rowsFailed} rows failed`

  return buildDemoOutcome({
    vendorId,
    vendorName,
    status,
    message,
    summary,
    categoriesCreated,
    categoriesExisting,
    productsCreated,
    productsExisting,
    skusCreated,
    skusExisting,
    priceEntriesCreated,
    rowsFailed,
    errors,
    skuCountByProduct,
    details,
  })
}

function ensureUtf8Bom(csv: string): string {
  return csv.startsWith(UTF8_BOM) ? csv : `${UTF8_BOM}${csv}`
}

/** Downloads the UTF-8 CSV template for admin catalog import. */
async function downloadTemplate(config: RequestOptions = {}): Promise<string> {
  if (!isLiveApi()) {
    await demoDelay(config.signal)
    return ensureUtf8Bom(DEMO_CATALOG_TEMPLATE_CSV)
  }

  const raw = await adminService.downloadCatalogTemplate(config)
  if (typeof raw !== 'string') {
    throw new ApiError(
      'The catalog template could not be read. Please try again.',
      502,
      raw,
      TEMPLATE_PATH,
      'server',
    )
  }
  if (!raw.replace(/^\uFEFF/, '').trim()) {
    throw new ApiError(
      'The catalog template was empty. Please try again.',
      502,
      raw,
      TEMPLATE_PATH,
      'server',
    )
  }
  return ensureUtf8Bom(raw)
}

/** Looks up a vendor by numeric ID so the admin can confirm store name and mobile before upload. */
async function lookupVendor(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<AdminCatalogImportVendor> {
  const path = `/v1/vendors/${vendorId}`
  if (!isLiveApi()) {
    await demoDelay(config.signal)
    const fixture = findDemoPlatformVendor(vendorId)
    if (!fixture) {
      throw new ApiError('No vendor has this id.', 404, null, path, 'not_found')
    }
    return {
      id: fixture.vendor_id,
      name: fixture.business_name,
      phone: fixture.contact_number,
    }
  }

  const raw = await vendorsService.getById(vendorId, config)
  const vendor = mapAdminCatalogImportVendor(raw)
  if (!vendor) {
    throw new ApiError(
      'The vendor profile could not be read. Please try again.',
      502,
      raw,
      path,
      'server',
    )
  }
  return vendor
}

export type AdminCatalogImportCsvInput = {
  vendorId: number | string
  vendorName?: string
  file: File
  signal?: AbortSignal
}

/** Uploads a catalog CSV for an existing vendor. Never attaches the mobile number to the request. */
async function importCsv(input: AdminCatalogImportCsvInput): Promise<AdminCatalogImportOutcome> {
  if (!isLiveApi()) {
    return simulateDemoImport(input)
  }

  const path = `/v1/admin/vendors/${input.vendorId}/catalog-import`
  const numericVendorId = /^\d+$/.test(String(input.vendorId).trim())
    ? Number(String(input.vendorId).trim())
    : undefined

  const formData = new FormData()
  formData.append('file', input.file)

  try {
    const raw = await adminService.importCatalogCsv(input.vendorId, formData, {
      signal: input.signal,
    })
    const mapped = mapAdminCatalogImportOutcome(raw, {
      vendorId: numericVendorId,
      vendorName: input.vendorName,
    })
    if (!mapped) {
      throw new ApiError(
        'The catalog import response could not be read. Please try again.',
        502,
        raw,
        path,
        'server',
      )
    }
    return mapped
  } catch (error) {
    const structured = extractStructuredCatalogImportError(error)
    if (structured) return structured
    if (error instanceof ApiError && error.status === 400 && isRecord(error.body)) {
      const failureReason = readText(error.body.failure_reason)
      if (failureReason) {
        throw new ApiError(failureReason, error.status, error.body, error.path, error.kind)
      }
    }
    throw error
  }
}

export const adminCatalogImportService = { downloadTemplate, lookupVendor, importCsv }
