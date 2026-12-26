// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import {
  adminCatalogImportService,
  ApiError,
  CATALOG_IMPORT_TEMPLATE_FILENAME,
} from '@/shared/api'
import { AdminCatalogImportPage } from './AdminCatalogImportPage'

const SAMPLE_CSV = [
  '\uFEFFcategory,product,qty,unit,price,mrp,description,sku_code',
  'Pickles & Podi,Amla Pickle,500,gr,200,220,Homemade amla pickle,AML-500',
].join('\n')

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let downloadTemplate: MockInstance<typeof adminCatalogImportService.downloadTemplate>
let createObjectURL: ReturnType<typeof vi.fn<(obj: Blob | MediaSource) => string>>
let revokeObjectURL: ReturnType<typeof vi.fn<(url: string) => void>>
let anchorClick: MockInstance<HTMLAnchorElement['click']>
let clickedAnchors: Array<{ href: string; download: string; rel: string }>
let originalCreateObjectURL: PropertyDescriptor | undefined
let originalRevokeObjectURL: PropertyDescriptor | undefined

beforeEach(() => {
  downloadTemplate = vi.spyOn(adminCatalogImportService, 'downloadTemplate').mockResolvedValue(SAMPLE_CSV)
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
})

function renderPage(initialEntry: string | { pathname: string; state?: unknown } = '/admin/vendors/catalog') {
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
        <Route path="/admin/vendors/catalog" element={<AdminCatalogImportPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminCatalogImportPage', () => {
  it('shows catalog guidance matching OpenAPI and exposes only template-download controls', () => {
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

    // No stubbed/disabled identity or upload controls in this slice.
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByLabelText(/vendor id/i)).toBeNull()
    expect(screen.queryByLabelText(/mobile/i)).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /upload/i })).toBeNull()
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
})
