// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  platformCategoriesService,
  platformProductsService,
  type PlatformCategory,
  type PlatformPage,
  type PlatformProductDetails,
  type PlatformProductRow,
  type PlatformProductStats,
} from '@/shared/api'
import { AdminProductsPage } from './AdminProductsPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const CATEGORIES: PlatformCategory[] = [
  { id: 12, name: 'Dairy', businessType: 'Grocery', businessTypeId: 3, imageUrl: null, description: null },
  { id: 14, name: 'Spices', businessType: 'Grocery', businessTypeId: 3, imageUrl: null, description: null },
]

function row(id: number, name: string, extra: Partial<PlatformProductRow> = {}): PlatformProductRow {
  return { id, name, categoryName: 'Dairy', imageUrl: null, needsPhoto: false, needsFeatures: false, ...extra }
}

function pageOf(items: PlatformProductRow[], extra: Partial<PlatformPage<PlatformProductRow>> = {}): PlatformPage<PlatformProductRow> {
  return { items, page: 0, pageSize: 10, totalElements: items.length, totalPages: 1, ...extra }
}

const STATS: PlatformProductStats = { total: 18, needsPhoto: 6, needsFeatures: 5 }

let listProducts: MockInstance<typeof platformProductsService.list>
let getStats: MockInstance<typeof platformProductsService.getStats>

beforeEach(() => {
  vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue(CATEGORIES)
  listProducts = vi.spyOn(platformProductsService, 'list').mockResolvedValue(pageOf([
    row(1003, 'Whole Milk 1L', { imageUrl: 'https://cdn.example.test/milk.webp' }),
    row(1004, 'A2 Ghee 500ml', { needsPhoto: true, needsFeatures: true }),
  ], { totalElements: 18, totalPages: 2 }))
  getStats = vi.spyOn(platformProductsService, 'getStats').mockResolvedValue(STATS)
})

function renderPage(path = '/admin/products') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminProductsPage />
    </MemoryRouter>,
  )
}

function lastListQuery() {
  return listProducts.mock.lastCall?.[0]
}

describe('AdminProductsPage', () => {
  it('lists the first category’s products with their photo, category and need marks, and its counts', async () => {
    renderPage()

    const milk = await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    expect(within(milk).getByText('Dairy')).toBeTruthy()
    // Decorative: the row is already named by the product.
    expect(milk.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.test/milk.webp')
    expect(within(milk).queryByText('Needs photo')).toBeNull()

    const ghee = screen.getByRole('listitem', { name: 'A2 Ghee 500ml' })
    expect(within(ghee).getByText('Needs photo')).toBeTruthy()
    expect(within(ghee).getByText('Needs features')).toBeTruthy()

    expect(lastListQuery()).toEqual({ categoryId: 12, page: 0, pageSize: 10, keyword: '', needsPhoto: false, needsFeatures: false })
    expect(getStats).toHaveBeenLastCalledWith({ categoryId: 12 }, expect.anything())

    const counts = await screen.findByRole('list', { name: 'Dairy counts' })
    expect(within(counts).getByText('18').parentElement?.textContent).toMatch(/18\s*products/)
    expect(within(counts).getByText('6').parentElement?.textContent).toMatch(/6\s*need a photo/)
    expect(within(counts).getByText('5').parentElement?.textContent).toMatch(/5\s*need features/)
    // Badges: what still needs work reads as a warning, not in the brand green.
    expect(within(counts).getByText('18').closest('[data-slot="badge"]')?.getAttribute('data-variant')).toBe('success')
    expect(within(counts).getByText('6').closest('[data-slot="badge"]')?.getAttribute('data-variant')).toBe('warning')
    expect(within(counts).getByText('5').closest('[data-slot="badge"]')?.getAttribute('data-variant')).toBe('warning')
  })

  it('follows the chosen category with the list and the counts, from the first page', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastListQuery()?.page).toBe(1))

    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '14' } })

    await waitFor(() => expect(lastListQuery()).toMatchObject({ categoryId: 14, page: 0 }))
    expect(getStats).toHaveBeenLastCalledWith({ categoryId: 14 }, expect.anything())
  })

  it('says the list covers one category when a filter link names none, until one is chosen', async () => {
    renderPage('/admin/products?needsPhoto=1')
    await waitFor(() => expect(lastListQuery()).toMatchObject({ categoryId: 12, needsPhoto: true }))
    const note = await screen.findByText(/one category at a time/)
    expect(note.textContent).toContain('Dairy')

    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '14' } })

    await waitFor(() => expect(lastListQuery()).toMatchObject({ categoryId: 14, needsPhoto: true }))
    expect(screen.queryByText(/one category at a time/)).toBeNull()
  })

  it('adds no category note without a filter, or with a category named', async () => {
    renderPage('/admin/products?category=12&needsFeatures=1')
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    expect(screen.queryByText(/one category at a time/)).toBeNull()
    cleanup()

    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    expect(screen.queryByText(/one category at a time/)).toBeNull()
  })

  it('opens on the category named in the address', async () => {
    renderPage('/admin/products?category=14')
    await waitFor(() => expect(lastListQuery()).toMatchObject({ categoryId: 14 }))
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('14')
  })

  it('searches names and filters to products that need a photo or features', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search products' }), { target: { value: 'ghee' } })
    await waitFor(() => expect(lastListQuery()).toMatchObject({ keyword: 'ghee', page: 0 }))

    fireEvent.click(screen.getByRole('button', { name: 'Needs photo' }))
    await waitFor(() => expect(lastListQuery()).toMatchObject({ needsPhoto: true, needsFeatures: false }))
    expect(screen.getByRole('button', { name: 'Needs photo' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Needs features' }))
    await waitFor(() => expect(lastListQuery()).toMatchObject({ keyword: 'ghee', needsPhoto: true, needsFeatures: true }))
    // The counts describe the category, not the filtered list.
    expect(getStats).toHaveBeenLastCalledWith({ categoryId: 12 }, expect.anything())
  })

  it('pages through and changes how many rows a page shows', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastListQuery()).toMatchObject({ page: 1, pageSize: 10 }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '25' } })
    await waitFor(() => expect(lastListQuery()).toMatchObject({ page: 0, pageSize: 25 }))
  })

  it('says so when nothing matches', async () => {
    listProducts.mockResolvedValue(pageOf([]))
    renderPage()
    expect(await screen.findByText('No products match')).toBeTruthy()
  })

  it('shows a skeleton while loading, and a retryable error when the list fails', async () => {
    listProducts.mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading products' })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('listitem', { name: 'Whole Milk 1L' })).toBeTruthy()
  })

  it('shows a retryable error when the categories cannot be read', async () => {
    vi.mocked(platformCategoriesService.listAll).mockRejectedValueOnce(new Error('offline'))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('listitem', { name: 'Whole Milk 1L' })).toBeTruthy()
  })

  it('shows a need count only when some product needs it', async () => {
    getStats.mockResolvedValue({ total: 18, needsPhoto: 0, needsFeatures: 3 })
    renderPage()

    const counts = await screen.findByRole('list', { name: 'Dairy counts' })
    await waitFor(() => expect(counts.textContent).toMatch(/18\s*products/))
    expect(counts.textContent).toMatch(/3\s*need features/)
    expect(counts.textContent).not.toContain('need a photo')
  })

  it('keeps the list when the counts fail', async () => {
    getStats.mockRejectedValue(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('listitem', { name: 'Whole Milk 1L' })).toBeTruthy()
    expect(await screen.findByText('Counts unavailable')).toBeTruthy()
  })

  it('retries only the counts from their Retry', async () => {
    getStats.mockRejectedValueOnce(new Error('offline'))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Retry the counts' }))

    expect(await screen.findByRole('list', { name: 'Dairy counts' })).toBeTruthy()
    expect(getStats).toHaveBeenCalledTimes(2)
    expect(listProducts).toHaveBeenCalledTimes(1)
  })
})

describe('AdminProductsPage editor', () => {
  const MILK_PHOTO = 'https://cdn.example.test/milk.webp'
  const NEW_PHOTO = 'https://cdn.example.test/milk-new.webp'
  const MILK: PlatformProductDetails = {
    description: 'Fresh whole milk',
    imageUrl: MILK_PHOTO,
    features: [{ label: 'Brand', detail: 'MithraDirect' }],
  }

  let getDetails: MockInstance<typeof platformProductsService.getDetails>
  let uploadPhoto: MockInstance<typeof platformProductsService.uploadPhoto>
  let saveDetails: MockInstance<typeof platformProductsService.saveDetails>

  beforeEach(() => {
    getDetails = vi.spyOn(platformProductsService, 'getDetails').mockResolvedValue(MILK)
    uploadPhoto = vi.spyOn(platformProductsService, 'uploadPhoto').mockResolvedValue(NEW_PHOTO)
    saveDetails = vi.spyOn(platformProductsService, 'saveDetails').mockResolvedValue(undefined)
    // jsdom has no object URLs; the editor previews a chosen file with one.
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
  })

  async function openEditor(name = 'Whole Milk 1L') {
    renderPage()
    const opener = await screen.findByRole('button', { name: `Edit ${name}` })
    await act(async () => {
      fireEvent.click(opener)
      await Promise.resolve()
    })
    return screen.getByRole('dialog', { name })
  }

  async function settle() {
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
  }

  const description = (editor: HTMLElement) => within(editor).getByLabelText('Product description') as HTMLTextAreaElement
  const save = async (editor: HTMLElement) => {
    await act(async () => {
      fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
      await Promise.resolve()
    })
  }

  it('opens a row in the shared editor, loaded with its photo, description and features', async () => {
    const editor = await openEditor()
    await settle()

    expect(getDetails).toHaveBeenCalledWith(12, 1003, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(getDetails).toHaveBeenCalledTimes(1)
    expect(description(editor).value).toBe('Fresh whole milk')
    expect((within(editor).getByLabelText('Feature label 1') as HTMLInputElement).value).toBe('Brand')
    expect((within(editor).getByLabelText('Feature detail 1') as HTMLInputElement).value).toBe('MithraDirect')
    expect(within(editor).getByRole('button', { name: 'Change the photo of Whole Milk 1L' }).querySelector('img')?.getAttribute('src')).toBe(MILK_PHOTO)
    // The catalog default, and what it does not change.
    expect(editor.textContent).toMatch(/catalog default/i)
    expect(editor.textContent).toMatch(/keep/i)
  })

  it('shows a retryable message when the product cannot be loaded', async () => {
    getDetails.mockRejectedValueOnce(new Error('offline'))
    const editor = await openEditor()
    await settle()

    expect(editor.textContent).toContain("Could not load this product's details.")
    await act(async () => {
      fireEvent.click(within(editor).getByRole('button', { name: 'Try again' }))
      await Promise.resolve()
    })
    await settle()
    expect(description(editor).value).toBe('Fresh whole milk')
    // The retry reads the details, which carry the photo, once.
    expect(getDetails).toHaveBeenCalledTimes(2)
  })

  it('previews a chosen photo and uploads it only with Save, then confirms and refreshes the row and counts', async () => {
    const editor = await openEditor('A2 Ghee 500ml')
    await settle()
    const listCalls = listProducts.mock.calls.length
    const statsCalls = getStats.mock.calls.length
    const file = new File(['x'], 'ghee.png', { type: 'image/png' })

    fireEvent.change(editor.querySelector('input[type="file"]')!, { target: { files: [file] } })
    await settle()
    expect(uploadPhoto).not.toHaveBeenCalled()
    expect(editor.textContent).toMatch(/ghee\.png · Not\ssaved\syet/)

    await save(editor)
    await settle()

    expect(uploadPhoto).toHaveBeenCalledWith(1004, file)
    expect(saveDetails).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('A2 Ghee 500ml details saved.')
    await waitFor(() => expect(listProducts.mock.calls.length).toBeGreaterThan(listCalls))
    expect(getStats.mock.calls.length).toBeGreaterThan(statsCalls)
  })

  it('keeps the previous photo and the choice, and says why, when the upload fails', async () => {
    uploadPhoto.mockRejectedValueOnce(new Error('The file is not a supported image.'))
    const editor = await openEditor()
    await settle()

    fireEvent.change(editor.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    await save(editor)
    await settle()

    expect(within(editor).getByRole('alert').textContent).toContain('The file is not a supported image.')
    expect(within(editor).getByRole('button', { name: 'Undo photo change' })).toBeTruthy()
    fireEvent.click(within(editor).getByRole('button', { name: 'Undo photo change' }))
    expect(within(editor).getByRole('button', { name: 'Change the photo of Whole Milk 1L' }).querySelector('img')?.getAttribute('src')).toBe(MILK_PHOTO)
  })

  it('refuses a wrong file type before uploading', async () => {
    const editor = await openEditor()
    await settle()

    fireEvent.change(editor.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.bmp', { type: 'image/bmp' })] } })

    expect(within(editor).getByRole('alert').textContent).toContain('Choose a JPEG, PNG, WebP or GIF photo.')
    expect(uploadPhoto).not.toHaveBeenCalled()
  })

  it('saves only the changed description, confirms it and refreshes the row and counts', async () => {
    const editor = await openEditor()
    await settle()
    const statsCalls = getStats.mock.calls.length

    fireEvent.change(description(editor), { target: { value: 'Fresh whole milk from local farms' } })
    await save(editor)
    await settle()

    expect(saveDetails).toHaveBeenCalledWith(12, 1003, { description: 'Fresh whole milk from local farms' })
    expect(uploadPhoto).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Whole Milk 1L details saved.')
    await waitFor(() => expect(getStats.mock.calls.length).toBeGreaterThan(statsCalls))
  })

  it('clears every feature with an empty set', async () => {
    const editor = await openEditor()
    await settle()

    fireEvent.click(within(editor).getByRole('button', { name: 'Remove feature 1' }))
    await save(editor)

    expect(saveDetails).toHaveBeenCalledWith(12, 1003, { features: [] })
  })

  it('holds the feature rules: a label needs a detail, and labels do not repeat', async () => {
    const editor = await openEditor()
    await settle()

    fireEvent.click(within(editor).getByRole('button', { name: 'Add feature' }))
    fireEvent.change(within(editor).getByLabelText('Feature label 2'), { target: { value: 'brand' } })
    fireEvent.change(within(editor).getByLabelText('Feature detail 2'), { target: { value: 'Other' } })
    await save(editor)
    expect(saveDetails).not.toHaveBeenCalled()
    expect(within(editor).getByRole('alert').textContent).toContain('Fix the features above')

    fireEvent.change(within(editor).getByLabelText('Feature label 2'), { target: { value: 'Storage' } })
    fireEvent.change(within(editor).getByLabelText('Feature detail 2'), { target: { value: '' } })
    await save(editor)
    expect(saveDetails).not.toHaveBeenCalled()

    fireEvent.change(within(editor).getByLabelText('Feature detail 2'), { target: { value: 'Refrigerate' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Add feature' }))
    await save(editor)
    // The blank third row is dropped.
    expect(saveDetails).toHaveBeenCalledWith(12, 1003, {
      features: [
        { label: 'Brand', detail: 'MithraDirect' },
        { label: 'Storage', detail: 'Refrigerate' },
      ],
    })
  })

  it('opens list-shaped features as rows that must be labelled before saving', async () => {
    getDetails.mockResolvedValue({ description: '', imageUrl: null, features: [{ label: '', detail: 'Stone-ground' }] })
    const editor = await openEditor()
    await settle()

    expect((within(editor).getByLabelText('Feature detail 1') as HTMLInputElement).value).toBe('Stone-ground')
    fireEvent.change(within(editor).getByLabelText('Feature detail 1'), { target: { value: 'Stone-ground spices' } })
    await save(editor)
    expect(saveDetails).not.toHaveBeenCalled()

    fireEvent.change(within(editor).getByLabelText('Feature label 1'), { target: { value: 'Process' } })
    await save(editor)
    expect(saveDetails).toHaveBeenCalledWith(12, 1003, { features: [{ label: 'Process', detail: 'Stone-ground spices' }] })
  })

  it('says why a save failed and keeps the edit', async () => {
    saveDetails.mockRejectedValueOnce(new Error('Features are too large.'))
    const editor = await openEditor()
    await settle()

    fireEvent.change(description(editor), { target: { value: 'New text' } })
    await save(editor)
    await settle()

    expect(within(editor).getByRole('alert').textContent).toContain('Features are too large.')
    expect(description(editor).value).toBe('New text')
  })

  it('brings the counts and list up to date when the photo saved but the text did not', async () => {
    saveDetails.mockRejectedValueOnce(new Error('Features are too large.'))
    const editor = await openEditor('A2 Ghee 500ml')
    await settle()
    const listCalls = listProducts.mock.calls.length
    const statsCalls = getStats.mock.calls.length

    fireEvent.change(editor.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'ghee.png', { type: 'image/png' })] } })
    fireEvent.change(description(editor), { target: { value: 'Pure A2 ghee' } })
    await save(editor)
    await settle()
    expect(uploadPhoto).toHaveBeenCalledTimes(1)
    expect(within(editor).getByRole('alert').textContent).toContain('Features are too large.')

    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))
    fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).getByRole('button', { name: 'Discard' }))

    await waitFor(() => expect(getStats.mock.calls.length).toBe(statsCalls + 1))
    expect(listProducts.mock.calls.length).toBe(listCalls + 1)
  })

  it('asks before closing with unsaved changes', async () => {
    const editor = await openEditor()
    await settle()

    fireEvent.change(description(editor), { target: { value: 'New text' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))

    expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeTruthy()
  })
})
