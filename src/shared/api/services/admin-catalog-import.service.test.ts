import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getHttp } from '@mithra/api-client'
import {
  extractStructuredCatalogImportError,
  isValidCatalogImportMobile,
  mapAdminCatalogImportOutcome,
  mapAdminCatalogImportVendor,
  normalizeVendorMobileInput,
} from '../mappers/admin-catalog-import'
import {
  adminCatalogImportService,
  CATALOG_IMPORT_TEMPLATE_FILENAME,
  resetDemoCatalogImports,
} from './admin-catalog-import.service'

const TEMPLATE_PATH = '/v1/admin/vendors/catalog-import/template'
const SAMPLE_CSV_NO_BOM = [
  'category,product,qty,unit,price,mrp,description,sku_code',
  'Pickles & Podi,Amla Pickle,500,gr,200,220,Homemade amla pickle,AML-500',
  'Pickles & Podi,Gunpowder,250,gr,140,150,Homemade podi,GUN-250',
  'Breakfast Items,Idli,2,pcs,30,30,Soft steamed rice cakes,IDL-2PC',
].join('\n')

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))

beforeEach(() => {
  live = true
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function axiosError(status: number, data: unknown, url = TEMPLATE_PATH) {
  return {
    isAxiosError: true,
    message: `Request failed with status code ${status}`,
    config: { url },
    response: { status, data },
  }
}

describe('adminCatalogImportService.downloadTemplate (live)', () => {
  it('requests the template CSV with Accept: text/csv, responseType text, signal, and auth', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue({ data: SAMPLE_CSV_NO_BOM })
    const controller = new AbortController()

    const csv = await adminCatalogImportService.downloadTemplate({ signal: controller.signal })

    expect(CATALOG_IMPORT_TEMPLATE_FILENAME).toBe('vendor-catalog-import-template.csv')
    expect(csv).toBe(`\uFEFF${SAMPLE_CSV_NO_BOM}`)
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith(
      TEMPLATE_PATH,
      expect.objectContaining({
        headers: { Accept: 'text/csv' },
        responseType: 'text',
        signal: controller.signal,
      }),
    )
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('adds a UTF-8 BOM only when the backend response does not already start with one', async () => {
    const get = vi.spyOn(getHttp(), 'get')
      .mockResolvedValueOnce({ data: SAMPLE_CSV_NO_BOM })
      .mockResolvedValueOnce({ data: `\uFEFF${SAMPLE_CSV_NO_BOM}` })

    const withoutBom = await adminCatalogImportService.downloadTemplate()
    const withBom = await adminCatalogImportService.downloadTemplate()

    expect(withoutBom.startsWith('\uFEFF')).toBe(true)
    expect(withoutBom.startsWith('\uFEFF\uFEFF')).toBe(false)
    expect(withBom.startsWith('\uFEFF')).toBe(true)
    expect(withBom.startsWith('\uFEFF\uFEFF')).toBe(false)
    expect(withBom).toBe(withoutBom)
    expect(get).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['empty string', ''],
    ['whitespace only', '  \n\t '],
    ['BOM and whitespace only', '\uFEFF  \n'],
  ])('rejects %s payloads with an ApiError', async (_label, payload) => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue({ data: payload })

    await expect(adminCatalogImportService.downloadTemplate()).rejects.toSatisfy((error: unknown) => {
      return error instanceof ApiError && error.status === 502 && error.kind === 'server'
    })
  })

  it('rejects a non-string payload with an ApiError', async () => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue({ data: { unexpected: true } })

    await expect(adminCatalogImportService.downloadTemplate()).rejects.toSatisfy((error: unknown) => {
      return error instanceof ApiError && error.status === 502 && error.kind === 'server'
    })
  })

  it('parses a JSON string error body on 403 and prefers user_message over failure_reason', async () => {
    const body = JSON.stringify({
      status: 'FORBIDDEN',
      user_message: 'Only administrators can download the template.',
      failure_reason: 'MISSING_ADMIN_ROLE',
    })
    vi.spyOn(getHttp(), 'get').mockRejectedValue(axiosError(403, body))

    await expect(adminCatalogImportService.downloadTemplate()).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      kind: 'forbidden',
      message: 'Only administrators can download the template.',
    })
  })

  it('parses a JSON string error body on 500 and never surfaces raw JSON', async () => {
    const withReason = JSON.stringify({
      status: 500,
      failure_reason: 'Template storage is temporarily unavailable.',
    })
    const withoutMessage = JSON.stringify({ status: 500 })
    vi.spyOn(getHttp(), 'get')
      .mockRejectedValueOnce(axiosError(500, withReason))
      .mockRejectedValueOnce(axiosError(500, withoutMessage))

    await expect(adminCatalogImportService.downloadTemplate()).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      kind: 'server',
      message: 'Template storage is temporarily unavailable.',
    })

    await expect(adminCatalogImportService.downloadTemplate()).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof ApiError
        && error.status === 500
        && error.kind === 'server'
        && !error.message.includes('{')
        && !error.message.includes('"status"')
      )
    })
  })

  it('rejects HTTP 200 with a JSON string envelope having success: false', async () => {
    const envelope = JSON.stringify({
      success: false,
      status: 'FORBIDDEN',
      user_message: 'Access denied for catalog template.',
    })
    vi.spyOn(getHttp(), 'get').mockResolvedValue({ data: envelope })

    await expect(adminCatalogImportService.downloadTemplate()).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      kind: 'forbidden',
      message: 'Access denied for catalog template.',
    })
  })
})

describe('adminCatalogImportService.downloadTemplate (demo)', () => {
  beforeEach(() => {
    live = false
  })

  it('returns the BOM-prefixed 8-column starter CSV with 3 rows without calling HTTP', async () => {
    const get = vi.spyOn(getHttp(), 'get')

    const csv = await adminCatalogImportService.downloadTemplate()

    expect(get).not.toHaveBeenCalled()
    expect(csv).toBe(`\uFEFF${SAMPLE_CSV_NO_BOM}`)
    const lines = csv.slice(1).split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe('category,product,qty,unit,price,mrp,description,sku_code')
  })

  it('rejects immediately when signal is already aborted', async () => {
    const get = vi.spyOn(getHttp(), 'get')
    const controller = new AbortController()
    controller.abort(new DOMException('Already aborted', 'AbortError'))

    await expect(adminCatalogImportService.downloadTemplate({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(get).not.toHaveBeenCalled()
  })

  it('rejects when signal aborts mid-delay', async () => {
    vi.useFakeTimers()
    const get = vi.spyOn(getHttp(), 'get')
    const controller = new AbortController()

    const pending = adminCatalogImportService.downloadTemplate({ signal: controller.signal })
    await vi.advanceTimersByTimeAsync(50)
    controller.abort(new DOMException('Cancelled mid-flight', 'AbortError'))

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
  })
})

describe('admin catalog import phone helpers', () => {
  it('strips non-digits, drops leading 91 on 12-digit numbers, and caps at 10 digits', () => {
    expect(normalizeVendorMobileInput('+91 98765 43210')).toBe('9876543210')
    expect(normalizeVendorMobileInput('919876543210')).toBe('9876543210')
    expect(normalizeVendorMobileInput('91-555-000-0101')).toBe('5550000101')
    expect(normalizeVendorMobileInput('9876543210999')).toBe('9876543210')
    expect(normalizeVendorMobileInput('9123456789')).toBe('9123456789')
  })

  it('validates Indian mobiles strictly in live mode and also accepts 555 numbers in demo mode', () => {
    expect(isValidCatalogImportMobile('9876543210')).toBe(true)
    expect(isValidCatalogImportMobile('6000000000')).toBe(true)
    expect(isValidCatalogImportMobile('5550000101')).toBe(false)
    expect(isValidCatalogImportMobile('5550000101', { demo: false })).toBe(false)
    expect(isValidCatalogImportMobile('5550000101', { demo: true })).toBe(true)
    expect(isValidCatalogImportMobile('9876543210', { demo: true })).toBe(true)
    expect(isValidCatalogImportMobile('1234567890', { demo: true })).toBe(false)
    expect(isValidCatalogImportMobile('98765', { demo: true })).toBe(false)
  })
})

describe('admin catalog import mappers', () => {
  it('maps vendor payloads from wrapped envelopes using vendor_id or id', () => {
    expect(
      mapAdminCatalogImportVendor({
        success: true,
        data: { vendor_id: 42, business_name: 'SVADA Foods', contact_number: '+91 98765 43210' },
      }),
    ).toEqual({ id: 42, name: 'SVADA Foods', phone: '+91 98765 43210' })

    expect(
      mapAdminCatalogImportVendor({ id: 7, business_name: 'Corner Mart', contact_number: '9988776655' }),
    ).toEqual({ id: 7, name: 'Corner Mart', phone: '9988776655' })

    expect(mapAdminCatalogImportVendor({ data: { business_name: 'No Id' } })).toBeNull()
  })

  it('maps wrapped and bare VendorBulkImportResponse while preserving raw payload', () => {
    const bare = {
      vendor_id: 12,
      vendor_name: 'SVADA Traditional Foods',
      status: 'PARTIAL',
      message: 'Import completed with row errors - see errors list',
      categories_created: 1,
      categories_existing: 2,
      products_created: 4,
      products_existing: 10,
      total_skus_created: 14,
      skus_existing: 3,
      price_entries_created: 14,
      subscription_plan_entries_created: 0,
      rows_failed: 1,
      errors: [{ row: 12, field: 'category', value: 'Pickels', message: 'Unknown category' }],
      sku_count_by_product: { 'Amla Pickle': 2 },
      details: [{ type: 'SKU', name: 'Amla Pickle 500gr', action: 'CREATED', id: 99, message: 'ok' }],
      summary: 'Import partial: 14 SKUs created, 1 rows failed',
    }
    const wrapped = { status: true, statusCode: 200, data: bare }

    const fromWrapped = mapAdminCatalogImportOutcome(wrapped)
    expect(fromWrapped?.raw).toBe(wrapped)
    expect(fromWrapped?.result).toEqual({
      vendorId: 12,
      vendorName: 'SVADA Traditional Foods',
      status: 'PARTIAL',
      message: 'Import completed with row errors - see errors list',
      summary: 'Import partial: 14 SKUs created, 1 rows failed',
      categoriesCreated: 1,
      categoriesExisting: 2,
      productsCreated: 4,
      productsExisting: 10,
      skusCreated: 14,
      skusExisting: 3,
      priceEntriesCreated: 14,
      subscriptionPlanEntriesCreated: 0,
      rowsFailed: 1,
      errors: [{ row: 12, field: 'category', value: 'Pickels', message: 'Unknown category' }],
      skuCountByProduct: { 'Amla Pickle': 2 },
      details: [{ type: 'SKU', name: 'Amla Pickle 500gr', action: 'CREATED', id: 99, message: 'ok' }],
    })

    const fromBare = mapAdminCatalogImportOutcome(bare)
    expect(fromBare?.raw).toBe(bare)
    expect(fromBare?.result.status).toBe('PARTIAL')
    expect(fromBare?.result.skusCreated).toBe(14)
  })

  it('extracts structured HTTP 400 ApiError bodies as FAILED outcomes and ignores unstructured errors', () => {
    const body = {
      success: false,
      status: 400,
      data: {
        vendor_id: 12,
        vendor_name: 'SVADA Traditional Foods',
        status: 'FAILED',
        message: 'Import failed with validation errors',
        rows_failed: 2,
        errors: [
          { row: 2, field: 'unit', value: 'g', message: 'Invalid unit' },
        ],
        summary: '0 SKUs created, 2 rows failed',
      },
    }
    const structuredError = new ApiError('Import failed', 400, body, '/v1/admin/vendors/12/catalog-import', 'validation')
    const outcome = extractStructuredCatalogImportError(structuredError)
    expect(outcome?.raw).toBe(body)
    expect(outcome?.result.status).toBe('FAILED')
    expect(outcome?.result.rowsFailed).toBe(2)
    expect(outcome?.result.errors).toEqual([{ row: 2, field: 'unit', value: 'g', message: 'Invalid unit' }])

    const unstructured400 = new ApiError('Bad request', 400, { message: 'Malformed request' }, '/x', 'validation')
    expect(extractStructuredCatalogImportError(unstructured400)).toBeNull()

    const server500 = new ApiError('Server error', 500, body, '/x', 'server')
    expect(extractStructuredCatalogImportError(server500)).toBeNull()
  })
})

describe('adminCatalogImportService.lookupVendor (live)', () => {
  it('calls GET /v1/vendors/{vendorId} with AbortSignal and returns { id, name, phone }', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue({
      data: {
        success: true,
        data: { vendor_id: 42, business_name: 'SVADA Foods', contact_number: '9876543210' },
      },
    })
    const controller = new AbortController()

    const vendor = await adminCatalogImportService.lookupVendor(42, { signal: controller.signal })

    expect(vendor).toEqual({ id: 42, name: 'SVADA Foods', phone: '9876543210' })
    expect(get).toHaveBeenCalledWith(
      '/v1/vendors/42',
      expect.objectContaining({ signal: controller.signal }),
    )
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('preserves normalized 404, 403, and 500 ApiError statuses', async () => {
    vi.spyOn(getHttp(), 'get')
      .mockRejectedValueOnce(axiosError(404, { message: 'Vendor not found' }, '/v1/vendors/999'))
      .mockRejectedValueOnce(axiosError(403, { message: 'Forbidden' }, '/v1/vendors/999'))
      .mockRejectedValueOnce(axiosError(500, { message: 'Server error' }, '/v1/vendors/999'))

    await expect(adminCatalogImportService.lookupVendor(999)).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      kind: 'not_found',
    })
    await expect(adminCatalogImportService.lookupVendor(999)).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      kind: 'forbidden',
    })
    await expect(adminCatalogImportService.lookupVendor(999)).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      kind: 'server',
    })
  })
})

describe('adminCatalogImportService.lookupVendor (demo)', () => {
  beforeEach(() => {
    live = false
  })

  it('returns fixture vendor after demo delay without HTTP and rejects missing vendor with 404', async () => {
    const get = vi.spyOn(getHttp(), 'get')

    const vendor = await adminCatalogImportService.lookupVendor(9001)

    expect(get).not.toHaveBeenCalled()
    expect(vendor).toEqual({ id: 9001, name: 'Sample Pickle House', phone: '5550000101' })

    await expect(adminCatalogImportService.lookupVendor(999999)).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      kind: 'not_found',
    })
  })

  it('honors AbortSignal during demo delay', async () => {
    const get = vi.spyOn(getHttp(), 'get')
    const controller = new AbortController()
    controller.abort(new DOMException('Cancelled', 'AbortError'))

    await expect(
      adminCatalogImportService.lookupVendor(9001, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
  })
})

function csvFile(content: string, name = 'catalog.csv') {
  return new File([content], name, { type: 'text/csv' })
}

describe('adminCatalogImportService.importCsv (live)', () => {
  it('posts FormData containing only file with AbortSignal and preserves raw wrapped response', async () => {
    const raw = {
      status: true,
      statusCode: 200,
      data: {
        vendor_id: 12,
        vendor_name: 'SVADA Foods',
        status: 'SUCCESS',
        message: 'Import completed',
        categories_created: 1,
        products_created: 2,
        total_skus_created: 2,
        price_entries_created: 2,
        rows_failed: 0,
        summary: '2 SKUs created',
      },
    }
    const post = vi.spyOn(getHttp(), 'post').mockResolvedValue({ data: raw })
    const controller = new AbortController()
    const file = csvFile(SAMPLE_CSV_NO_BOM)

    const outcome = await adminCatalogImportService.importCsv({
      vendorId: 12,
      vendorName: 'SVADA Foods',
      file,
      signal: controller.signal,
    })

    expect(post).toHaveBeenCalledTimes(1)
    const [url, body, config] = post.mock.calls[0]
    expect(url).toBe('/v1/admin/vendors/12/catalog-import')
    expect(body).toBeInstanceOf(FormData)
    const formData = body as FormData
    expect(Array.from(formData.keys())).toEqual(['file'])
    expect(formData.get('file')).toBe(file)
    expect(config).toEqual(expect.objectContaining({ signal: controller.signal }))
    expect(config).not.toHaveProperty('skipAuth', true)
    expect(outcome.raw).toBe(raw)
    expect(outcome.result.status).toBe('SUCCESS')
    expect(outcome.result.skusCreated).toBe(2)
  })

  it('converts a structured HTTP 400 response into a FAILED outcome keeping raw JSON', async () => {
    const raw = {
      success: false,
      status: 400,
      data: {
        vendor_id: 12,
        vendor_name: 'SVADA Foods',
        status: 'FAILED',
        message: 'All rows failed validation',
        rows_failed: 1,
        errors: [{ row: 2, field: 'unit', value: 'g', message: 'Invalid unit' }],
        summary: '0 SKUs created, 1 row failed',
      },
    }
    vi.spyOn(getHttp(), 'post').mockRejectedValue(
      axiosError(400, raw, '/v1/admin/vendors/12/catalog-import'),
    )

    const outcome = await adminCatalogImportService.importCsv({
      vendorId: 12,
      file: csvFile(SAMPLE_CSV_NO_BOM),
    })

    expect(outcome.raw).toBe(raw)
    expect(outcome.result.status).toBe('FAILED')
    expect(outcome.result.rowsFailed).toBe(1)
    expect(outcome.result.errors).toEqual([
      { row: 2, field: 'unit', value: 'g', message: 'Invalid unit' },
    ])
  })

  it('rejects a generic QA HTTP 400 error envelope carrying failure_reason instead of returning a blank FAILED panel', async () => {
    const failureReason =
      'CSV is missing required column(s) [qty, unit, price]. Expected format: category,product,qty,unit,price[,mrp][,description][,sku_code]. Found headers: [category, product]'
    const raw = {
      success: false,
      status: '400',
      timestamp: '2026-12-25T21:36:52.83505776',
      failure_reason: failureReason,
      user_message: 'Please check the input request and try again.',
      api_details: [],
      reason_code: '400',
    }
    vi.spyOn(getHttp(), 'post').mockRejectedValue(
      axiosError(400, raw, '/v1/admin/vendors/660/catalog-import'),
    )

    await expect(
      adminCatalogImportService.importCsv({
        vendorId: 660,
        file: csvFile('category,product\nBreakfast,Bad Row\n'),
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      kind: 'validation',
      message: failureReason,
    })
  })

  it('rethrows unstructured HTTP 400 and 500 errors as ApiError', async () => {
    vi.spyOn(getHttp(), 'post')
      .mockRejectedValueOnce(
        axiosError(400, { message: 'Missing file part' }, '/v1/admin/vendors/12/catalog-import'),
      )
      .mockRejectedValueOnce(
        axiosError(500, { message: 'Internal failure' }, '/v1/admin/vendors/12/catalog-import'),
      )

    await expect(
      adminCatalogImportService.importCsv({ vendorId: 12, file: csvFile(SAMPLE_CSV_NO_BOM) }),
    ).rejects.toMatchObject({ name: 'ApiError', status: 400 })

    await expect(
      adminCatalogImportService.importCsv({ vendorId: 12, file: csvFile(SAMPLE_CSV_NO_BOM) }),
    ).rejects.toMatchObject({ name: 'ApiError', status: 500 })
  })
})

describe('adminCatalogImportService.importCsv (demo)', () => {
  beforeEach(() => {
    live = false
    resetDemoCatalogImports()
  })

  it('rejects missing vendor with 404 without calling HTTP', async () => {
    const post = vi.spyOn(getHttp(), 'post')

    await expect(
      adminCatalogImportService.importCsv({ vendorId: 999999, file: csvFile(SAMPLE_CSV_NO_BOM) }),
    ).rejects.toMatchObject({ name: 'ApiError', status: 404, kind: 'not_found' })
    expect(post).not.toHaveBeenCalled()
  })

  it('simulates SUCCESS for the starter CSV with UTF-8 BOM and tracks skus_existing on re-upload', async () => {
    const post = vi.spyOn(getHttp(), 'post')
    const file = csvFile(`\uFEFF${SAMPLE_CSV_NO_BOM}`)

    const first = await adminCatalogImportService.importCsv({ vendorId: 9001, file })
    expect(post).not.toHaveBeenCalled()
    expect(first.result.status).toBe('SUCCESS')
    expect(first.result.vendorId).toBe(9001)
    expect(first.result.vendorName).toBe('Sample Pickle House')
    expect(first.result.skusCreated).toBe(3)
    expect(first.result.skusExisting).toBe(0)
    expect(first.result.rowsFailed).toBe(0)
    expect(first.result.errors).toEqual([])
    expect(first.raw).toBeTruthy()

    const second = await adminCatalogImportService.importCsv({ vendorId: 9001, file })
    expect(second.result.status).toBe('SUCCESS')
    expect(second.result.skusCreated).toBe(0)
    expect(second.result.skusExisting).toBe(3)
    expect(second.result.priceEntriesCreated).toBe(0)

    resetDemoCatalogImports()
    const afterReset = await adminCatalogImportService.importCsv({ vendorId: 9001, file })
    expect(afterReset.result.skusCreated).toBe(3)
    expect(afterReset.result.skusExisting).toBe(0)
  })

  it('handles RFC-4180 quoted commas, header aliases, case-insensitive units, and currency prices', async () => {
    const csv = [
      'category_name,product_name,quantity_value,unit,selling_price,list_price,description',
      'Pickles & Podi,"Mango Pickle, Spicy",250,GR,"₹1,200.50",Rs 1400,"Tangy, homemade"',
      'Dairy,Toned Milk,500,ml,Rs. 28,30,Fresh milk',
      'Staples,Sona Masoori,5,KG,350,400,Daily rice',
    ].join('\r\n')

    const outcome = await adminCatalogImportService.importCsv({
      vendorId: 9002,
      file: csvFile(csv),
    })

    expect(outcome.result.status).toBe('SUCCESS')
    expect(outcome.result.skusCreated).toBe(3)
    expect(outcome.result.rowsFailed).toBe(0)
    expect(outcome.result.skuCountByProduct).toEqual({
      'Mango Pickle, Spicy': 1,
      'Toned Milk': 1,
      'Sona Masoori': 1,
    })
  })

  it('returns FAILED with invalid unit g row errors listing all 11 valid units', async () => {
    const csv = [
      'category,product,qty,unit,price',
      'Pickles & Podi,Amla Pickle,500,g,200',
      'Pickles & Podi,Gunpowder,250,g,140',
    ].join('\n')

    const outcome = await adminCatalogImportService.importCsv({
      vendorId: 9001,
      file: csvFile(csv),
    })

    expect(outcome.result.status).toBe('FAILED')
    expect(outcome.result.skusCreated).toBe(0)
    expect(outcome.result.rowsFailed).toBe(2)
    expect(outcome.result.errors).toHaveLength(2)
    expect(outcome.result.errors[0]).toMatchObject({ row: 2, field: 'unit', value: 'g' })
    expect(outcome.result.errors[0].message).toContain('gr')
    expect(outcome.result.errors[0].message).toContain('Per Visit')
    expect(outcome.result.errors[0].message).toContain('Time Slot')
  })

  it('returns PARTIAL when some rows are valid and others have invalid category, qty, or price', async () => {
    const csv = [
      'category,product,qty,unit,price',
      'Dairy,Paneer,200,gr,120',
      'Unknown Cat,Magic Item,1,pcs,50',
      'Dairy,Curd,0,ml,30',
      'Dairy,Milk,1,L,abc',
    ].join('\n')

    const outcome = await adminCatalogImportService.importCsv({
      vendorId: 9003,
      file: csvFile(csv),
    })

    expect(outcome.result.status).toBe('PARTIAL')
    expect(outcome.result.skusCreated).toBe(1)
    expect(outcome.result.rowsFailed).toBe(3)
    expect(outcome.result.errors.map((e) => e.field)).toEqual(['category', 'qty', 'price'])
  })

  it('returns FAILED for empty files and missing required columns', async () => {
    const empty = await adminCatalogImportService.importCsv({
      vendorId: 9001,
      file: csvFile('   \n  '),
    })
    expect(empty.result.status).toBe('FAILED')
    expect(empty.result.message).toMatch(/empty/i)

    const missingCol = await adminCatalogImportService.importCsv({
      vendorId: 9001,
      file: csvFile('category,product,qty\nDairy,Milk,1'),
    })
    expect(missingCol.result.status).toBe('FAILED')
    expect(missingCol.result.message).toMatch(/unit/i)
    expect(missingCol.result.message).toMatch(/price/i)
  })
})
