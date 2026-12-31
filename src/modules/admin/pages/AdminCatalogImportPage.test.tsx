// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import {
  adminCatalogImportService,
  ApiError,
  CATALOG_IMPORT_TEMPLATE_FILENAME,
  configureApiClient,
  isApiEnabled,
  type AdminCatalogImportOutcome,
  type AdminCatalogImportVendor,
} from '@/shared/api'
import { AdminCatalogImportPage } from './AdminCatalogImportPage'
import { deferred } from '@/test/deferred'

const SAMPLE_CSV = [
  '\uFEFFcategory,product,qty,unit,price,mrp,description,sku_code',
  'Pickles & Podi,Amla Pickle,500,gr,200,220,Homemade amla pickle,AML-500',
].join('\n')

let downloadTemplate: MockInstance<typeof adminCatalogImportService.downloadTemplate>
let lookupVendor: MockInstance<typeof adminCatalogImportService.lookupVendor>
let importCsv: MockInstance<typeof adminCatalogImportService.importCsv>
let createObjectURL: ReturnType<typeof vi.fn<(obj: Blob | MediaSource) => string>>
let revokeObjectURL: ReturnType<typeof vi.fn<(url: string) => void>>
let anchorClick: MockInstance<HTMLAnchorElement['click']>
let clickedAnchors: Array<{ href: string; download: string; rel: string }>
let originalCreateObjectURL: PropertyDescriptor | undefined
let originalRevokeObjectURL: PropertyDescriptor | undefined

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'false')
  configureApiClient({ useApi: false })
  downloadTemplate = vi.spyOn(adminCatalogImportService, 'downloadTemplate').mockResolvedValue(SAMPLE_CSV)
  lookupVendor = vi.spyOn(adminCatalogImportService, 'lookupVendor').mockResolvedValue({
    id: 9001,
    name: 'Sample Pickle House',
    phone: '5550000101',
  })
  importCsv = vi.spyOn(adminCatalogImportService, 'importCsv').mockResolvedValue({
    raw: { success: true, status: 200, data: { vendor_id: 9001, vendor_name: 'Sample Pickle House', status: 'SUCCESS' } },
    result: {
      vendorId: 9001,
      vendorName: 'Sample Pickle House',
      status: 'SUCCESS',
      message: 'Import completed successfully.',
      summary: 'Import success: 1 SKUs created, 0 existing skipped, 0 rows failed',
      categoriesCreated: 1,
      categoriesExisting: 0,
      productsCreated: 1,
      productsExisting: 0,
      skusCreated: 1,
      skusExisting: 0,
      priceEntriesCreated: 1,
      subscriptionPlanEntriesCreated: 0,
      rowsFailed: 0,
      errors: [],
      skuCountByProduct: { 'Amla Pickle': 1 },
      details: [{ type: 'SKU', name: 'Amla Pickle 500 gr', action: 'CREATED', id: 1, message: 'Priced at ₹200' }],
    },
  })
  createObjectURL = vi.fn<(obj: Blob | MediaSource) => string>(() => 'blob:mock-template-url')
  revokeObjectURL = vi.fn<(url: string) => void>()
  originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURL })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURL })

  clickedAnchors = []
  anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clickedAnchors.push({ href: this.href, download: this.download, rel: this.rel })
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  if (originalCreateObjectURL) {
    Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL)
  } else {
    Reflect.deleteProperty(URL, 'createObjectURL')
  }
  if (originalRevokeObjectURL) {
    Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL)
  } else {
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  }
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  configureApiClient({ useApi: isApiEnabled() })
})

function renderPage(initialEntry: string | { pathname: string; state?: unknown } = '/admin/vendors/catalog') {
  function LocationProbe() {
    const location = useLocation()
    return (
      <div className="sr-only">
        <span data-testid="current-path">{location.pathname}</span>
        <span data-testid="current-state">{JSON.stringify(location.state)}</span>
      </div>
    )
  }

  function VendorsTarget() {
    const location = useLocation()
    return (
      <div>
        <output aria-label="Target path">{location.pathname}</output>
        <output aria-label="Target state">{JSON.stringify(location.state)}</output>
      </div>
    )
  }

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/admin/vendors" element={<VendorsTarget />} />
        <Route path="/admin/stores/:vendorId/products" element={<VendorsTarget />} />
        <Route path="/admin/vendors/catalog" element={<><AdminCatalogImportPage /><LocationProbe /></>} />
        <Route path="/admin/vendors/catalog/:vendorId" element={<><AdminCatalogImportPage /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminCatalogImportPage', () => {
  it('shows catalog guidance matching OpenAPI alongside empty Vendor ID, Mobile inputs, 3-step strip, and CSV dropzone', () => {
    renderPage()

    expect(screen.getByRole('heading', { level: 2, name: 'Import catalog' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'All vendors' }).getAttribute('href')).toBe('/admin/vendors')

    const codeChips = Array.from(document.querySelectorAll('code'), (el) => el.textContent)
    for (const column of ['category', 'product', 'qty', 'unit', 'price', 'mrp', 'description', 'sku_code']) {
      expect(codeChips).toContain(column)
    }
    for (const unit of ['pcs', 'dozen', 'kg', 'gr', 'L', 'ml']) {
      expect(codeChips).toContain(unit)
    }
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/double quotes/i)
    expect(text).toMatch(/categories/i)
    expect(text).toMatch(/products/i)
    expect(text).toMatch(/sizes/i)

    const vendorIdInput = screen.getByLabelText('Vendor ID') as HTMLInputElement
    const mobileInput = screen.getByLabelText('Mobile number') as HTMLInputElement
    expect(vendorIdInput.value).toBe('')
    expect(vendorIdInput.inputMode).toBe('numeric')
    expect(vendorIdInput.getAttribute('autocomplete')).toBe('off')
    expect(mobileInput.value).toBe('')
    expect(mobileInput.inputMode).toBe('numeric')
    expect(mobileInput.getAttribute('autocomplete')).toBe('off')
    expect(lookupVendor).not.toHaveBeenCalled()

    const fileInput = screen.getByLabelText('Catalog CSV') as HTMLInputElement
    expect(fileInput.type).toBe('file')
    expect(fileInput.accept).toBe('.csv,text/csv')
    expect(screen.getByText('No file chosen')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove file' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Upload catalog' })).toBeTruthy()
  })

  it('prefills Vendor ID and normalized mobile from row state and skips initial lookup until Vendor ID is edited', async () => {
    vi.useFakeTimers()
    renderPage({
      pathname: '/admin/vendors/catalog/9001',
      state: {
        catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '+91 55500 00101' },
      },
    })

    expect((screen.getByLabelText('Vendor ID') as HTMLInputElement).value).toBe('9001')
    expect((screen.getByLabelText('Mobile number') as HTMLInputElement).value).toBe('5550000101')
    expect(screen.getByText('Store: Sample Pickle House')).toBeTruthy()

    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    expect(lookupVendor).not.toHaveBeenCalled()
  })

  it('prefills only Vendor ID on direct /admin/vendors/catalog/:vendorId visits and hides Store name until matching mobile is entered', async () => {
    vi.useFakeTimers()
    renderPage('/admin/vendors/catalog/9001')

    expect((screen.getByLabelText('Vendor ID') as HTMLInputElement).value).toBe('9001')
    expect((screen.getByLabelText('Mobile number') as HTMLInputElement).value).toBe('')

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })

    expect(lookupVendor).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Store: Sample Pickle House')).toBeNull()

    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '55500' } })
    expect(screen.queryByText('Store: Sample Pickle House')).toBeNull()

    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000101' } })
    expect(screen.getByText('Store: Sample Pickle House')).toBeTruthy()
  })

  it('syncs browser URL via replace between /admin/vendors/catalog and /admin/vendors/catalog/:vendorId while preserving vendorsList', async () => {
    const vendorsList = {
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      page: 1,
      pageSize: 20,
    }
    renderPage({ pathname: '/admin/vendors/catalog', state: { vendorsList } })

    const vendorIdInput = screen.getByLabelText('Vendor ID')
    fireEvent.change(vendorIdInput, { target: { value: '9001' } })

    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/admin/vendors/catalog/9001'))
    expect(JSON.parse(screen.getByTestId('current-state').textContent ?? 'null')).toEqual({ vendorsList })

    // Non-numeric ID collapses back to /admin/vendors/catalog while keeping vendorsList.
    fireEvent.change(vendorIdInput, { target: { value: '90a1' } })
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/admin/vendors/catalog'))
    expect(JSON.parse(screen.getByTestId('current-state').textContent ?? 'null')).toEqual({ vendorsList })

    // Valid ID syncs again; All vendors still restores original vendorsList.
    fireEvent.change(vendorIdInput, { target: { value: '9002' } })
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/admin/vendors/catalog/9002'))

    fireEvent.click(screen.getByRole('link', { name: 'All vendors' }))
    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toEqual({ vendorsList })
  })

  it('normalizes pasted +91 and 12-digit 91-prefixed mobile numbers and applies mode-aware validation', () => {
    renderPage()
    const mobileInput = screen.getByLabelText('Mobile number') as HTMLInputElement

    fireEvent.change(mobileInput, { target: { value: '+91 98765 43210' } })
    expect(mobileInput.value).toBe('9876543210')

    fireEvent.change(mobileInput, { target: { value: '919876543210' } })
    expect(mobileInput.value).toBe('9876543210')

    // Demo mode accepts 555-prefixed 10-digit fixture numbers.
    fireEvent.change(mobileInput, { target: { value: '5550000101' } })
    expect(mobileInput.value).toBe('5550000101')
    expect(mobileInput.getAttribute('aria-invalid')).toBeNull()

    cleanup()
    vi.stubEnv('VITE_USE_API', 'true')
    configureApiClient({ useApi: true })

    renderPage()
    const liveMobile = screen.getByLabelText('Mobile number') as HTMLInputElement
    fireEvent.change(liveMobile, { target: { value: '5550000101' } })
    expect(liveMobile.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(/valid 10-digit mobile number/i)).toBeTruthy()
  })

  it('debounces vendor lookup (~350ms), checks mobile match, and shows Store name on match', async () => {
    vi.useFakeTimers()
    const pending = deferred<AdminCatalogImportVendor>()
    lookupVendor.mockReturnValueOnce(pending.promise)

    renderPage()
    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9001' } })
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000101' } })

    // Not called before debounce settles.
    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(lookupVendor).not.toHaveBeenCalled()

    await act(async () => {
      vi.advanceTimersByTime(50)
    })
    expect(lookupVendor).toHaveBeenCalledTimes(1)
    expect(lookupVendor).toHaveBeenCalledWith('9001', { signal: expect.any(AbortSignal) })

    // Resolve lookup with matching mobile.
    await act(async () => {
      pending.resolve({ id: 9001, name: 'Sample Pickle House', phone: '+91 55500 00101' })
      await pending.promise
    })
    expect(screen.getByText('Store: Sample Pickle House')).toBeTruthy()

    // Changing mobile to a valid non-matching number shows mismatch error.
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000199' } })
    expect(screen.getByText('This mobile does not match vendor 9001.')).toBeTruthy()
    expect(screen.queryByText('Store: Sample Pickle House')).toBeNull()
  })

  it('shows "No vendor has this id." inline on 404 lookup failure', async () => {
    vi.useFakeTimers()
    lookupVendor.mockRejectedValueOnce(new ApiError('Not found', 404, null, '/v1/vendors/9999', 'not_found'))

    renderPage('/admin/vendors/catalog/9999')
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })

    expect(screen.getByText('No vendor has this id.')).toBeTruthy()
    expect((screen.getByLabelText('Vendor ID') as HTMLInputElement).getAttribute('aria-invalid')).toBe('true')
  })

  it('shows getErrorMessage inline alert on non-404 lookup failure instead of "No vendor has this id."', async () => {
    vi.useFakeTimers()
    lookupVendor.mockRejectedValueOnce(new ApiError('Vendor directory unavailable.', 503, null, '/v1/vendors/9001', 'server'))

    renderPage('/admin/vendors/catalog/9001')
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Vendor directory unavailable.')
    expect(screen.queryByText('No vendor has this id.')).toBeNull()
  })

  it('aborts an in-flight lookup on Vendor ID change and on unmount without stale state updates', async () => {
    vi.useFakeTimers()
    const first = deferred<AdminCatalogImportVendor>()
    const second = deferred<AdminCatalogImportVendor>()
    lookupVendor.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const { unmount } = renderPage()
    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9001' } })
    await act(async () => {
      vi.advanceTimersByTime(350)
    })
    const firstSignal = lookupVendor.mock.calls[0]?.[1]?.signal
    expect(firstSignal?.aborted).toBe(false)

    // Changing Vendor ID aborts the first lookup immediately.
    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9002' } })
    expect(firstSignal?.aborted).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(350)
    })
    const secondSignal = lookupVendor.mock.calls[1]?.[1]?.signal
    expect(secondSignal?.aborted).toBe(false)

    // Unmounting aborts the second lookup.
    unmount()
    expect(secondSignal?.aborted).toBe(true)

    // Late resolutions are ignored.
    await act(async () => {
      first.resolve({ id: 9001, name: 'Stale Store', phone: '5550000101' })
      second.resolve({ id: 9002, name: 'Late Store', phone: '5550000102' })
      await Promise.all([first.promise, second.promise])
    })
  })

  it('fills vendor id and mobile from a created profile and leaves both editable', async () => {
    renderPage({
      pathname: '/admin/vendors/catalog',
      state: { catalogVendor: { id: 647, name: 'SVADA Traditional Foods', mobile: '9912149001' } },
    })

    const vendorId = screen.getByLabelText('Vendor ID') as HTMLInputElement
    const mobile = screen.getByLabelText('Mobile number') as HTMLInputElement
    expect(vendorId.value).toBe('647')
    expect(mobile.value).toBe('9912149001')

    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/admin/vendors/catalog/647'))
    expect((screen.getByLabelText('Vendor ID') as HTMLInputElement).value).toBe('647')
    expect((screen.getByLabelText('Mobile number') as HTMLInputElement).value).toBe('9912149001')
    expect(screen.getByText('Store: SVADA Traditional Foods')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '648' } })
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9912149002' } })
    expect((screen.getByLabelText('Vendor ID') as HTMLInputElement).value).toBe('648')
    expect((screen.getByLabelText('Mobile number') as HTMLInputElement).value).toBe('9912149002')
  })

  it('downloads the UTF-8 sample CSV, shows confirmation, and supports repeat downloads', async () => {
    renderPage()

    const button = screen.getByRole('button', { name: 'Download sample CSV' }) as HTMLButtonElement
    fireEvent.click(button)

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sample CSV downloaded.'))
    expect(downloadTemplate).toHaveBeenCalledTimes(1)
    expect(downloadTemplate).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) })

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('text/csv;charset=utf-8')
    // Blob.text() strips a leading UTF-8 BOM per the Fetch/Encoding spec; decode with ignoreBOM to verify raw bytes.
    const rawCsv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await blob.arrayBuffer())
    expect(rawCsv).toBe(SAMPLE_CSV)

    expect(clickedAnchors).toEqual([
      {
        href: 'blob:mock-template-url',
        download: CATALOG_IMPORT_TEMPLATE_FILENAME,
        rel: 'noopener',
      },
    ])
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-template-url')
    expect(anchorClick).toHaveBeenCalledTimes(1)

    // Repeat download clears prior status while pending and completes again.
    const second = deferred<string>()
    downloadTemplate.mockReturnValueOnce(second.promise)
    fireEvent.click(button)

    expect(screen.queryByRole('status')).toBeNull()
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')

    await act(async () => {
      second.resolve(SAMPLE_CSV)
      await second.promise
    })

    expect(await screen.findByRole('status')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Sample CSV downloaded.')
    expect(createObjectURL).toHaveBeenCalledTimes(2)
    expect(revokeObjectURL).toHaveBeenCalledTimes(2)
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-busy')).toBeNull()
  })

  it('disables the button with aria-busy while pending and prevents concurrent requests', async () => {
    const pending = deferred<string>()
    downloadTemplate.mockReturnValueOnce(pending.promise)
    renderPage()

    const button = screen.getByRole('button', { name: 'Download sample CSV' }) as HTMLButtonElement
    fireEvent.click(button)
    fireEvent.click(button)

    expect(downloadTemplate).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
    // No extra visible loader text inside the button.
    expect(button.textContent).toBe('Download sample CSV')

    await act(async () => {
      pending.resolve(SAMPLE_CSV)
      await pending.promise
    })

    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-busy')).toBeNull()
  })

  it.each([
    [
      '403 permission error',
      new ApiError('You do not have permission to download this template.', 403, null, '/v1/admin/vendors/catalog-import/template', 'forbidden'),
      'You do not have permission to download this template.',
    ],
    [
      '500 server error',
      new ApiError('Template service unavailable.', 500, null, '/v1/admin/vendors/catalog-import/template', 'server'),
      'Template service unavailable.',
    ],
  ])('surfaces inline alert on %s and allows retry', async (_label, error, expectedMessage) => {
    downloadTemplate.mockRejectedValueOnce(error).mockResolvedValueOnce(SAMPLE_CSV)
    renderPage()

    const button = screen.getByRole('button', { name: 'Download sample CSV' }) as HTMLButtonElement
    fireEvent.click(button)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(expectedMessage)
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(button.disabled).toBe(false)

    fireEvent.click(button)

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sample CSV downloaded.'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
  })

  it('aborts an in-flight download on unmount and ignores late resolution', async () => {
    const pending = deferred<string>()
    downloadTemplate.mockReturnValueOnce(pending.promise)
    const { unmount } = renderPage()

    fireEvent.click(screen.getByRole('button', { name: 'Download sample CSV' }))
    const signal = downloadTemplate.mock.lastCall?.[0]?.signal
    expect(signal?.aborted).toBe(false)

    unmount()
    expect(signal?.aborted).toBe(true)

    await act(async () => {
      pending.resolve(SAMPLE_CSV)
      await pending.promise
    })

    expect(createObjectURL).not.toHaveBeenCalled()
    expect(revokeObjectURL).not.toHaveBeenCalled()
    expect(anchorClick).not.toHaveBeenCalled()
  })

  it('preserves vendorsList router state on All vendors link and falls back cleanly on cold load', async () => {
    const vendorsList = {
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      page: 1,
      pageSize: 20,
    }
    renderPage({ pathname: '/admin/vendors/catalog', state: { vendorsList } })
    fireEvent.click(screen.getByRole('link', { name: 'All vendors' }))

    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toEqual({ vendorsList })

    cleanup()

    renderPage('/admin/vendors/catalog')
    fireEvent.click(screen.getByRole('link', { name: 'All vendors' }))

    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toBeNull()
  })

  it('tracks progress across the 3-step strip as template is downloaded, file is selected, and upload finishes', async () => {
    renderPage({
      pathname: '/admin/vendors/catalog/9001',
      state: {
        catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
      },
    })

    const getSteps = () => Array.from(screen.getByRole('list', { name: 'Catalog import steps' }).querySelectorAll('li'))
    const step1 = () => getSteps()[0]
    const step2 = () => getSteps()[1]
    const step3 = () => getSteps()[2]

    expect(getSteps().map((li) => li.textContent)).toEqual([
      '1Download the template',
      '2Prepare the catalog',
      '3Upload the CSV',
    ])
    expect(step1().getAttribute('data-state')).toBe('current')
    expect(step2().getAttribute('data-state')).toBe('upcoming')
    expect(step3().getAttribute('data-state')).toBe('upcoming')

    fireEvent.click(screen.getByRole('button', { name: 'Download sample CSV' }))
    await waitFor(() => expect(step1().getAttribute('data-state')).toBe('done'))
    expect(step2().getAttribute('data-state')).toBe('current')
    expect(step3().getAttribute('data-state')).toBe('upcoming')

    const fileInput = screen.getByLabelText('Catalog CSV') as HTMLInputElement
    const file = new File([SAMPLE_CSV], 'catalog.csv', { type: 'text/csv' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    expect(step1().getAttribute('data-state')).toBe('done')
    expect(step2().getAttribute('data-state')).toBe('done')
    expect(step3().getAttribute('data-state')).toBe('current')

    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    await waitFor(() => expect(step3().getAttribute('data-state')).toBe('done'))
  })

  it('supports drag-and-drop selection, drag-over highlighting, and Remove file resetting input value', () => {
    renderPage()

    const fileInput = screen.getByLabelText('Catalog CSV') as HTMLInputElement
    const dropzone = fileInput.closest('[data-testid="csv-dropzone"]') as HTMLElement
    expect(dropzone).toBeTruthy()
    expect(dropzone.getAttribute('data-drag-over')).toBeNull()

    fireEvent.dragOver(dropzone, { dataTransfer: { files: [] } })
    expect(dropzone.getAttribute('data-drag-over')).toBe('true')

    fireEvent.dragLeave(dropzone)
    expect(dropzone.getAttribute('data-drag-over')).toBeNull()

    const droppedFile = new File([SAMPLE_CSV], 'dropped.csv', { type: 'text/csv' })
    fireEvent.dragOver(dropzone, { dataTransfer: { files: [droppedFile] } })
    expect(dropzone.getAttribute('data-drag-over')).toBe('true')
    fireEvent.drop(dropzone, { dataTransfer: { files: [droppedFile] } })

    expect(dropzone.getAttribute('data-drag-over')).toBeNull()
    expect(screen.getByText('dropped.csv')).toBeTruthy()

    const valueSetter = vi.spyOn(fileInput, 'value', 'set')
    fireEvent.click(screen.getByRole('button', { name: 'Remove file' }))
    expect(valueSetter).toHaveBeenCalledWith('')
    expect(screen.getByText('No file chosen')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove file' })).toBeNull()
  })

  it('clears the file input on drop so the previously picked file can be picked again', () => {
    renderPage()
    const fileInput = screen.getByLabelText('Catalog CSV') as HTMLInputElement
    const dropzone = screen.getByTestId('csv-dropzone')
    fireEvent.change(fileInput, { target: { files: [new File([SAMPLE_CSV], 'picked.csv')] } })

    const valueSetter = vi.spyOn(fileInput, 'value', 'set')
    fireEvent.drop(dropzone, { dataTransfer: { files: [new File([SAMPLE_CSV], 'dropped.csv')] } })

    expect(valueSetter).toHaveBeenCalledWith('')
    expect(screen.getByText('dropped.csv')).toBeTruthy()
  })

  it('does not mark the catalog prepared for a file that is not a .csv', () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('Catalog CSV'), {
      target: { files: [new File(['hello'], 'notes.txt', { type: 'text/plain' })] },
    })

    const steps = screen.getByRole('list', { name: 'Catalog import steps' }).querySelectorAll('li')
    expect(steps[1].getAttribute('data-state')).toBe('upcoming')
    expect(steps[2].getAttribute('data-state')).toBe('upcoming')
  })

  it('marks the template step done once a .csv is chosen without downloading it', () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('Catalog CSV'), {
      target: { files: [new File([SAMPLE_CSV], 'own.csv', { type: 'text/csv' })] },
    })

    const steps = screen.getByRole('list', { name: 'Catalog import steps' }).querySelectorAll('li')
    expect(Array.from(steps, (step) => step.getAttribute('data-state'))).toEqual(['done', 'done', 'current'])
  })

  it('clears the file error when Vendor ID is edited', async () => {
    renderPage({ pathname: '/admin/vendors/catalog/9001', state: {
      catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
    } })
    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    expect(await screen.findByText('Choose a CSV file.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9002' } })

    expect(screen.queryByText('Choose a CSV file.')).toBeNull()
  })

  it('links the Vendor ID and Mobile errors to their inputs', async () => {
    renderPage()
    const upload = screen.getByRole('button', { name: 'Upload catalog' })
    const describedText = (element: HTMLElement) =>
      document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent

    fireEvent.click(upload)
    expect(describedText(screen.getByLabelText('Vendor ID'))).toBe('Vendor id is required.')

    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9001' } })
    fireEvent.click(upload)
    expect(describedText(screen.getByLabelText('Mobile number'))).toBe('Mobile number is required.')
  })

  it('validates Vendor ID, Mobile, and file on Upload catalog and focuses the first invalid control', async () => {
    renderPage()
    const uploadButton = screen.getByRole('button', { name: 'Upload catalog' })
    const vendorIdInput = screen.getByLabelText('Vendor ID') as HTMLInputElement
    const mobileInput = screen.getByLabelText('Mobile number') as HTMLInputElement
    const fileInput = screen.getByLabelText('Catalog CSV') as HTMLInputElement

    // 1. Missing Vendor ID
    fireEvent.click(uploadButton)
    expect(screen.getByText('Vendor id is required.')).toBeTruthy()
    expect(document.activeElement).toBe(vendorIdInput)
    expect(importCsv).not.toHaveBeenCalled()

    // 2. Non-numeric Vendor ID
    fireEvent.change(vendorIdInput, { target: { value: 'abc' } })
    fireEvent.click(uploadButton)
    expect(screen.getByText('Enter the vendor id as a number.')).toBeTruthy()
    expect(document.activeElement).toBe(vendorIdInput)
    expect(importCsv).not.toHaveBeenCalled()

    // 3. Missing Mobile
    fireEvent.change(vendorIdInput, { target: { value: '9001' } })
    fireEvent.click(uploadButton)
    expect(screen.getByText('Mobile number is required.')).toBeTruthy()
    expect(document.activeElement).toBe(mobileInput)
    expect(importCsv).not.toHaveBeenCalled()

    // 4. Invalid Mobile format (too short)
    fireEvent.change(mobileInput, { target: { value: '12345' } })
    fireEvent.click(uploadButton)
    expect(screen.getByText('Enter a valid 10-digit mobile number.')).toBeTruthy()
    expect(document.activeElement).toBe(mobileInput)
    expect(importCsv).not.toHaveBeenCalled()

    // 5. Valid Vendor ID + Mobile matching lookup, missing file
    fireEvent.change(mobileInput, { target: { value: '5550000101' } })
    fireEvent.click(uploadButton)
    await waitFor(() => {
      expect(screen.getByText('Choose a CSV file.')).toBeTruthy()
      expect(document.activeElement).toBe(fileInput)
    })
    expect(importCsv).not.toHaveBeenCalled()

    // 6. Non-.csv file
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(fileInput, { target: { files: [badFile] } })
    fireEvent.click(uploadButton)
    await waitFor(() => expect(screen.getByText('Upload a .csv file.')).toBeTruthy())
    expect(document.activeElement).toBe(fileInput)
    expect(importCsv).not.toHaveBeenCalled()
  })

  it('re-runs vendor lookup on Upload catalog when missing/pending/errored and blocks on 404, non-404, or mismatch', async () => {
    const file = new File([SAMPLE_CSV], 'catalog.csv', { type: 'text/csv' })

    // 404 lookup failure blocks upload and focuses Vendor ID
    lookupVendor.mockRejectedValueOnce(new ApiError('Not found', 404, null, '/v1/vendors/9999', 'not_found'))
    renderPage('/admin/vendors/catalog/9999')
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000101' } })
    fireEvent.change(screen.getByLabelText('Catalog CSV'), { target: { files: [file] } })

    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    await waitFor(() => {
      expect(screen.getByText('No vendor has this id.')).toBeTruthy()
      expect(document.activeElement).toBe(screen.getByLabelText('Vendor ID'))
    })
    expect(importCsv).not.toHaveBeenCalled()

    cleanup()

    // Non-404 lookup error blocks upload and surfaces getErrorMessage alert
    lookupVendor.mockRejectedValueOnce(new ApiError('Service down.', 503, null, '/v1/vendors/9001', 'server'))
    renderPage('/admin/vendors/catalog/9001')
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000101' } })
    fireEvent.change(screen.getByLabelText('Catalog CSV'), { target: { files: [file] } })

    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Service down.'))
    expect(importCsv).not.toHaveBeenCalled()

    cleanup()

    // Mobile mismatch blocks upload and focuses Mobile
    lookupVendor.mockResolvedValueOnce({ id: 9001, name: 'Sample Pickle House', phone: '+91 55500 00101' })
    renderPage('/admin/vendors/catalog/9001')
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000199' } })
    fireEvent.change(screen.getByLabelText('Catalog CSV'), { target: { files: [file] } })

    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    await waitFor(() => {
      expect(screen.getByText('This mobile does not match vendor 9001.')).toBeTruthy()
      expect(document.activeElement).toBe(screen.getByLabelText('Mobile number'))
    })
    expect(importCsv).not.toHaveBeenCalled()
  })

  it('calls importCsv without mobile, locks inputs while pending, and aborts cleanly on unmount', async () => {
    const pendingUpload = deferred<AdminCatalogImportOutcome>()
    importCsv.mockReturnValueOnce(pendingUpload.promise)

    const { unmount } = renderPage({
      pathname: '/admin/vendors/catalog/9001',
      state: {
        catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
      },
    })

    const file = new File([SAMPLE_CSV], 'catalog.csv', { type: 'text/csv' })
    fireEvent.change(screen.getByLabelText('Catalog CSV'), { target: { files: [file] } })

    const uploadButton = screen.getByRole('button', { name: 'Upload catalog' }) as HTMLButtonElement
    fireEvent.click(uploadButton)

    await waitFor(() => expect(importCsv).toHaveBeenCalledTimes(1))
    const callArg = importCsv.mock.calls[0]?.[0]
    expect(callArg).toEqual({
      vendorId: '9001',
      vendorName: 'Sample Pickle House',
      file,
      signal: expect.any(AbortSignal),
    })
    expect('mobile' in (callArg ?? {})).toBe(false)

    expect(uploadButton.disabled).toBe(true)
    expect(uploadButton.getAttribute('aria-busy')).toBe('true')
    expect((screen.getByLabelText('Vendor ID') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Mobile number') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Catalog CSV') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Remove file' }) as HTMLButtonElement).disabled).toBe(true)

    const signal = callArg?.signal
    expect(signal?.aborted).toBe(false)

    unmount()
    expect(signal?.aborted).toBe(true)

    await act(async () => {
      pendingUpload.resolve({
        raw: {},
        result: {
          vendorId: 9001,
          vendorName: 'Sample Pickle House',
          status: 'SUCCESS',
          message: 'Done',
          summary: 'Done',
          categoriesCreated: 0,
          categoriesExisting: 0,
          productsCreated: 0,
          productsExisting: 0,
          skusCreated: 0,
          skusExisting: 0,
          priceEntriesCreated: 0,
          subscriptionPlanEntriesCreated: 0,
          rowsFailed: 0,
          errors: [],
          skuCountByProduct: {},
          details: [],
        },
      })
      await pendingUpload.promise
    })
  })

  it('renders SUCCESS result panel with Sizes labels, counts, Response JSON, scrollIntoView, and Open store catalog link', async () => {
    const scrollIntoView = vi.fn()
    const originalScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView

    const vendorsList = {
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      page: 1,
      pageSize: 20,
    }
    const raw = {
      success: true,
      status: 200,
      data: {
        vendor_id: 9001,
        vendor_name: 'Sample Pickle House',
        status: 'SUCCESS',
      },
    }
    importCsv.mockResolvedValueOnce({
      raw,
      result: {
        vendorId: 9001,
        vendorName: 'Sample Pickle House',
        status: 'SUCCESS',
        message: 'Import completed successfully.',
        summary: 'Import success: 2 SKUs created, 1 existing skipped, 0 rows failed',
        categoriesCreated: 1,
        categoriesExisting: 2,
        productsCreated: 3,
        productsExisting: 4,
        skusCreated: 5,
        skusExisting: 6,
        priceEntriesCreated: 7,
        subscriptionPlanEntriesCreated: 0,
        rowsFailed: 0,
        errors: [],
        skuCountByProduct: { 'Amla Pickle': 2 },
        details: [
          { type: 'SKU', name: 'Amla Pickle 500 gr', action: 'CREATED', id: 10, message: 'Priced at ₹200' },
        ],
      },
    })

    try {
      renderPage({
        pathname: '/admin/vendors/catalog/9001',
        state: {
          vendorsList,
          catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
        },
      })

      const file = new File([SAMPLE_CSV], 'catalog.csv', { type: 'text/csv' })
      fireEvent.change(screen.getByLabelText('Catalog CSV'), { target: { files: [file] } })
      fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))

      const statusPanel = await screen.findByRole('status')
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
      expect(statusPanel.textContent).toContain('SUCCESS')
      expect(statusPanel.textContent).toContain('Sample Pickle House · ID 9001')
      expect(statusPanel.textContent).toContain('Import completed successfully.')
      expect(statusPanel.textContent).toContain('Import success: 2 SKUs created, 1 existing skipped, 0 rows failed')

      for (const label of [
        'Categories created',
        'Categories existing',
        'Products created',
        'Products existing',
        'Sizes created',
        'Sizes existing',
        'Prices created',
        'Rows failed',
      ]) {
        expect(statusPanel.textContent).toContain(label)
      }

      expect(statusPanel.textContent).toContain('Sizes by product')
      expect(statusPanel.textContent).toContain('Amla Pickle')
      expect(statusPanel.textContent).toContain('Imported items')
      expect(statusPanel.textContent).toContain('Amla Pickle 500 gr')
      expect(statusPanel.textContent).toContain('CREATED')
      expect(statusPanel.textContent).not.toContain('Rows with errors')

      const detailsEl = statusPanel.querySelector('details')
      expect(detailsEl?.querySelector('summary')?.textContent).toBe('Response')
      expect(detailsEl?.textContent).toContain(JSON.stringify(raw, null, 2))

      const openCatalog = screen.getByRole('link', { name: 'Open store catalog' })
      expect(openCatalog.getAttribute('href')).toBe('/admin/stores/9001/products')
      fireEvent.click(openCatalog)
      expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/stores/9001/products')
      expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toEqual({ vendorsList })
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('renders PARTIAL result panel with role=alert, Rows with errors table, and Open store catalog link', async () => {
    importCsv.mockResolvedValueOnce({
      raw: { success: true, status: 200, data: { status: 'PARTIAL' } },
      result: {
        vendorId: 9001,
        vendorName: 'Sample Pickle House',
        status: 'PARTIAL',
        message: 'Import completed with row errors - see errors list',
        summary: 'Import partial: 1 SKUs created, 0 existing skipped, 1 rows failed',
        categoriesCreated: 1,
        categoriesExisting: 0,
        productsCreated: 1,
        productsExisting: 0,
        skusCreated: 1,
        skusExisting: 0,
        priceEntriesCreated: 1,
        subscriptionPlanEntriesCreated: 0,
        rowsFailed: 1,
        errors: [
          { row: 3, field: 'unit', value: 'g', message: "Invalid unit 'g'. Valid units: gr, kg" },
        ],
        skuCountByProduct: { 'Amla Pickle': 1 },
        details: [
          { type: 'SKU', name: 'Amla Pickle 500 gr', action: 'CREATED', id: 1, message: 'ok' },
        ],
      },
    })

    renderPage({
      pathname: '/admin/vendors/catalog/9001',
      state: {
        catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
      },
    })

    fireEvent.change(screen.getByLabelText('Catalog CSV'), {
      target: { files: [new File([SAMPLE_CSV], 'partial.csv', { type: 'text/csv' })] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))

    const alertPanel = await screen.findByRole('alert')
    expect(alertPanel.textContent).toContain('PARTIAL')
    expect(alertPanel.textContent).toContain('Rows with errors')
    expect(screen.getByRole('table')).toBeTruthy()
    expect(alertPanel.textContent).toContain("Invalid unit 'g'. Valid units: gr, kg")
    expect(screen.getByRole('link', { name: 'Open store catalog' }).getAttribute('href')).toBe(
      '/admin/stores/9001/products',
    )
  })

  it('renders FAILED / structured 400 outcome without Open store catalog link, and shows inline alert on unstructured error', async () => {
    const raw400 = {
      success: false,
      status: 400,
      data: {
        vendor_id: 9001,
        vendor_name: 'Sample Pickle House',
        status: 'FAILED',
        rows_failed: 1,
      },
    }
    importCsv.mockResolvedValueOnce({
      raw: raw400,
      result: {
        vendorId: 9001,
        vendorName: 'Sample Pickle House',
        status: 'FAILED',
        message: 'Import failed with row errors - see errors list',
        summary: 'Import failed: 0 SKUs created, 1 rows failed',
        categoriesCreated: 0,
        categoriesExisting: 0,
        productsCreated: 0,
        productsExisting: 0,
        skusCreated: 0,
        skusExisting: 0,
        priceEntriesCreated: 0,
        subscriptionPlanEntriesCreated: 0,
        rowsFailed: 1,
        errors: [
          { row: 2, field: 'unit', value: 'g', message: "Invalid unit 'g'." },
        ],
        skuCountByProduct: {},
        details: [],
      },
    })

    renderPage({
      pathname: '/admin/vendors/catalog/9001',
      state: {
        catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
      },
    })

    fireEvent.change(screen.getByLabelText('Catalog CSV'), {
      target: { files: [new File([SAMPLE_CSV], 'bad.csv', { type: 'text/csv' })] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))

    const failedPanel = await screen.findByRole('alert')
    expect(failedPanel.textContent).toContain('FAILED')
    expect(failedPanel.textContent).toContain("Invalid unit 'g'.")
    expect(failedPanel.textContent).toContain(JSON.stringify(raw400, null, 2))
    expect(screen.queryByRole('link', { name: 'Open store catalog' })).toBeNull()

    // Editing Mobile clears stale outcome while keeping the chosen file.
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000102' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('bad.csv')).toBeTruthy()

    // Restore matching mobile, trigger unstructured 500 error.
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '5550000101' } })
    importCsv.mockRejectedValueOnce(new ApiError('Gateway timeout.', 504, null, '/v1/admin/vendors/9001/catalog-import', 'server'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))

    const errorAlert = await screen.findByRole('alert')
    expect(errorAlert.textContent).toBe('Gateway timeout.')

    // Editing Vendor ID clears stale upload error while keeping the chosen file.
    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9002' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('bad.csv')).toBeTruthy()

    // Selecting a new file and removing a file both clear previous upload error.
    fireEvent.change(screen.getByLabelText('Vendor ID'), { target: { value: '9001' } })
    importCsv.mockRejectedValueOnce(new ApiError('Upload failed.', 500, null, '/v1/admin/vendors/9001/catalog-import', 'server'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Upload failed.'))

    fireEvent.change(screen.getByLabelText('Catalog CSV'), {
      target: { files: [new File([SAMPLE_CSV], 'next.csv', { type: 'text/csv' })] },
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('next.csv')).toBeTruthy()

    importCsv.mockRejectedValueOnce(new ApiError('Upload failed again.', 500, null, '/v1/admin/vendors/9001/catalog-import', 'server'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload catalog' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Upload failed again.'))

    fireEvent.click(screen.getByRole('button', { name: 'Remove file' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('No file chosen')).toBeTruthy()
  })
})
