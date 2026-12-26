import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getHttp } from '@mithra/api-client'
import {
  adminCatalogImportService,
  CATALOG_IMPORT_TEMPLATE_FILENAME,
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
