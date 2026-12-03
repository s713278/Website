// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  platformCategoriesService,
  type PlatformCategory,
  type PlatformCategoryDetails,
} from '@/shared/api'
import { AdminCategoriesPage } from './AdminCategoriesPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function category(id: number, name: string, extra: Partial<PlatformCategory> = {}): PlatformCategory {
  return { id, name, businessType: 'Grocery', businessTypeId: 3, imageUrl: null, description: null, ...extra }
}

const DAIRY = category(12, 'Dairy', { imageUrl: 'https://cdn.example.test/c/12.webp', description: 'Milk and more' })
const BAKERY = category(13, 'Bakery')
const DAIRY_DETAILS: PlatformCategoryDetails = { ...DAIRY, icon: 'dairy-icon' }

let list: MockInstance<typeof platformCategoriesService.listAll>
let get: MockInstance<typeof platformCategoriesService.get>
let upload: MockInstance<typeof platformCategoriesService.uploadImage>
let save: MockInstance<typeof platformCategoriesService.saveDescription>

beforeEach(() => {
  vi.spyOn(platformCategoriesService, 'listBusinessTypes').mockResolvedValue([
    { id: 1, name: 'Home Foods' },
    { id: 3, name: 'Grocery' },
  ])
  list = vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue([DAIRY, BAKERY])
  get = vi.spyOn(platformCategoriesService, 'get').mockResolvedValue(DAIRY_DETAILS)
  upload = vi.spyOn(platformCategoriesService, 'uploadImage').mockRejectedValue(new Error('Unexpected upload'))
  save = vi.spyOn(platformCategoriesService, 'saveDescription').mockRejectedValue(new Error('Unexpected save'))
  // jsdom has no object URLs.
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

function renderPage(path = '/admin/categories') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminCategoriesPage />
    </MemoryRouter>,
  )
}


async function openDairy() {
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: /^Dairy/ }))
  const editor = await screen.findByRole('dialog', { name: 'Dairy' })
  await within(editor).findByLabelText('Category description')
  return editor
}

function chooseImage(editor: HTMLElement, file: File) {
  fireEvent.change(within(editor).getByLabelText('Choose an image'), { target: { files: [file] } })
}

/** Twelve categories: every one has an image and a description except as named. */
function twelve() {
  return [DAIRY, BAKERY, ...Array.from({ length: 10 }, (_, index) =>
    category(100 + index, `Shelf ${index + 1}`, { imageUrl: `https://cdn.example.test/c/${index}.webp`, description: 'Stocked' }))]
}

function chip(name: RegExp) {
  return within(screen.getByRole('list', { name: 'Category counts' })).getByText(name)
}

describe('AdminCategoriesPage list', () => {
  it('lists every category with its image, name, business type and missing marks, from one read', async () => {
    renderPage()

    const dairy = await screen.findByRole('listitem', { name: 'Dairy' })
    expect(dairy.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.test/c/12.webp')
    expect(within(dairy).getByText('Grocery')).toBeTruthy()
    expect(within(dairy).queryByText('Needs image')).toBeNull()
    expect(within(dairy).queryByText('Needs description')).toBeNull()

    const bakery = screen.getByRole('listitem', { name: 'Bakery' })
    expect(within(bakery).getByText('Needs image')).toBeTruthy()
    expect(within(bakery).getByText('Needs description')).toBeTruthy()

    expect(screen.getByText('Set the one image and the description every store starts with.')).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(1)
    expect(list.mock.lastCall?.[0]).toEqual({})
  })

  it('counts the categories and those that need an image or a description', async () => {
    list.mockResolvedValue(twelve())
    renderPage()
    await screen.findByRole('listitem', { name: 'Dairy' })

    expect(chip(/categories$/).textContent).toBe('12 categories')
    expect(chip(/image$/).textContent).toBe('1 need an image')
    expect(chip(/description$/).textContent).toBe('1 need a description')
  })

  it('filters to the categories that need an image, from a count, without reading again', async () => {
    list.mockResolvedValue([DAIRY, BAKERY, category(14, 'Snacks', { description: 'Crunchy' })])
    renderPage()
    await screen.findByRole('listitem', { name: 'Dairy' })

    const needImage = screen.getByRole('button', { name: '2 need an image' })
    fireEvent.click(needImage)
    expect(needImage.getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('listitem', { name: 'Dairy' })).toBeNull()
    expect(screen.getByRole('listitem', { name: 'Snacks' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '1 need a description' }))
    expect(screen.queryByRole('listitem', { name: 'Snacks' })).toBeNull()
    expect(screen.getByRole('listitem', { name: 'Bakery' })).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('filters by business type from the business types list, reading that type only', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Dairy' })

    const filter = screen.getByLabelText('Business type')
    await within(filter).findByRole('option', { name: 'Home Foods' })
    fireEvent.change(filter, { target: { value: '1' } })

    await waitFor(() => expect(list.mock.lastCall?.[0]).toEqual({ businessTypeId: 1 }))
  })

  it('opens on the business type named in the address', async () => {
    renderPage('/admin/categories?businessType=3')
    await waitFor(() => expect(list.mock.lastCall?.[0]).toEqual({ businessTypeId: 3 }))
    await waitFor(() => expect((screen.getByLabelText('Business type') as HTMLSelectElement).value).toBe('3'))
  })

  it('searches every category by name or business type without reading again', async () => {
    list.mockResolvedValue(twelve())
    renderPage()
    await screen.findByRole('listitem', { name: 'Dairy' })

    const search = screen.getByRole('searchbox', { name: 'Search categories' }) as HTMLInputElement
    expect(search.placeholder).toBe('Dairy or grocery')
    // The visible "Search" label belongs to the field.
    expect(screen.getByLabelText('Search')).toBe(search)
    fireEvent.change(search, { target: { value: 'shelf 10' } })

    expect(screen.queryByRole('listitem', { name: 'Dairy' })).toBeNull()
    expect(screen.getByRole('listitem', { name: 'Shelf 10' })).toBeTruthy()

    fireEvent.change(search, { target: { value: 'grocery' } })
    expect(screen.getAllByRole('listitem').filter((item) => item.closest('ul.vc-rows'))).toHaveLength(10)
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('pages through and changes how many rows a page shows, in the browser', async () => {
    list.mockResolvedValue(twelve())
    renderPage()
    await screen.findByRole('listitem', { name: 'Dairy' })
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('listitem', { name: 'Shelf 10' })).toBeTruthy()
    expect(screen.queryByRole('listitem', { name: 'Dairy' })).toBeNull()

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '25' } })
    expect(screen.getByText('Page 1 of 1')).toBeTruthy()
    expect(screen.getByRole('listitem', { name: 'Dairy' })).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('shows a skeleton while loading, and a retryable error when the list fails', async () => {
    list.mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading categories' })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('listitem', { name: 'Dairy' })).toBeTruthy()
  })

  it('still lists every category when the business types cannot be read', async () => {
    vi.mocked(platformCategoriesService.listBusinessTypes).mockRejectedValue(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('listitem', { name: 'Dairy' })).toBeTruthy()
    expect(await screen.findByText('Business types unavailable')).toBeTruthy()
  })

  it('retries the business types from their Retry', async () => {
    vi.mocked(platformCategoriesService.listBusinessTypes).mockRejectedValueOnce(new Error('offline'))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Retry the business types' }))

    expect(await screen.findByRole('option', { name: 'Grocery' })).toBeTruthy()
    expect(screen.queryByText('Business types unavailable')).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Business type' })).toBeTruthy()
  })
})

describe('AdminCategoriesPage editor', () => {
  it('opens a category with its stored image and description', async () => {
    const editor = await openDairy()
    expect(get).toHaveBeenCalledWith(12, expect.anything())
    expect(within(editor).getByRole('img', { name: 'Dairy category image' }).getAttribute('src')).toBe('https://cdn.example.test/c/12.webp')
    expect((within(editor).getByLabelText('Category description') as HTMLTextAreaElement).value).toBe('Milk and more')
  })

  it('shows the headings, hints and the row’s image while the category reads', async () => {
    get.mockReturnValueOnce(new Promise(() => {}))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /^Dairy/ }))
    const editor = await screen.findByRole('dialog', { name: 'Dairy' })

    expect(within(editor).getByRole('status', { name: 'Loading category details' })).toBeTruthy()
    expect(within(editor).getByRole('heading', { name: 'Category description' })).toBeTruthy()
    expect(within(editor).getByText('What customers read about this category in every store.')).toBeTruthy()
    expect(within(editor).getByRole('img', { name: 'Dairy category image' }).getAttribute('src')).toBe('https://cdn.example.test/c/12.webp')
  })

  it('names the image control as the product photo’s is: change, or add when there is none', async () => {
    const editor = await openDairy()
    expect(within(editor).getByRole('button', { name: 'Change the image of Dairy' })).toBeTruthy()
  })

  it('recommends a square 1000 × 1000 image', async () => {
    const editor = await openDairy()
    // Matched with spaces collapsed: the hint keeps its numbers and units together with no-break spaces.
    expect(within(editor).getByText('Square, 1000 × 1000 px. JPEG, PNG, WebP or GIF, up to 1 MB.')).toBeTruthy()
  })

  it('offers Generate with AI as a later release that writes nothing', async () => {
    const editor = await openDairy()
    // Says it is not available before it is pressed, not only in a hover title.
    expect(within(editor).getByRole('button', { name: /Generate with AI/, description: 'Not available yet. It writes nothing.' })).toBeTruthy()
    fireEvent.click(within(editor).getByRole('button', { name: /Generate with AI/ }))

    expect(within(editor).getByRole('status').textContent).toBe('Generate with AI is for a later release. Write the description for now.')
    expect((within(editor).getByLabelText('Category description') as HTMLTextAreaElement).value).toBe('Milk and more')
    expect(within(editor).getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true)
  })

  it('shows a retryable error when the category cannot be read', async () => {
    get.mockRejectedValueOnce(new Error('offline'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /^Dairy/ }))
    const editor = await screen.findByRole('dialog', { name: 'Dairy' })

    fireEvent.click(await within(editor).findByRole('button', { name: 'Try again' }))

    expect(await within(editor).findByLabelText('Category description')).toBeTruthy()
  })

  it('previews a chosen image that can be chosen again or undone, with no upload', async () => {
    const editor = await openDairy()

    chooseImage(editor, new File(['x'], 'dairy.png', { type: 'image/png' }))
    expect(within(editor).getByRole('img', { name: 'New image preview' }).getAttribute('src')).toBe('blob:preview')
    expect(editor.textContent).toMatch(/dairy\.png · Not\ssaved\syet/)
    expect((within(editor).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false)

    chooseImage(editor, new File(['x'], 'dairy-2.png', { type: 'image/png' }))
    expect(editor.textContent).toContain('dairy-2.png')

    fireEvent.click(within(editor).getByRole('button', { name: 'Undo image change' }))
    expect(within(editor).getByRole('img', { name: 'Dairy category image' }).getAttribute('src')).toBe('https://cdn.example.test/c/12.webp')
    expect((within(editor).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expect(upload).not.toHaveBeenCalled()
  })

  it('uploads the chosen image with Save, shows it on the row and confirms it', async () => {
    upload.mockResolvedValueOnce('https://cdn.example.test/c/12/new.webp')
    const editor = await openDairy()
    const file = new File(['x'], 'dairy.png', { type: 'image/png' })

    chooseImage(editor, file)
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(upload).toHaveBeenCalledWith(12, file))
    expect(save).not.toHaveBeenCalled()
    expect(await screen.findByText('Dairy details saved.')).toBeTruthy()
    const row = screen.getByRole('listitem', { name: 'Dairy', hidden: true })
    expect(row.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.test/c/12/new.webp')
  })

  it('refuses an image of the wrong type or over 1 MB before uploading', async () => {
    const editor = await openDairy()

    chooseImage(editor, new File(['x'], 'dairy.svg', { type: 'image/svg+xml' }))
    expect(within(editor).getByText('Choose a JPEG, PNG, WebP or GIF image.')).toBeTruthy()

    chooseImage(editor, new File([new Uint8Array(1024 * 1024 + 1)], 'dairy.jpg', { type: 'image/jpeg' }))
    expect(within(editor).getByText('Choose an image of 1 MB or smaller.')).toBeTruthy()

    expect(upload).not.toHaveBeenCalled()
  })

  it('keeps the previous image and the choice when the upload fails', async () => {
    upload.mockRejectedValueOnce(new Error('Too large for the server'))
    const editor = await openDairy()

    chooseImage(editor, new File(['x'], 'dairy.png', { type: 'image/png' }))
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(await within(editor).findByText('Your image did not save. Too large for the server')).toBeTruthy()
    fireEvent.click(within(editor).getByRole('button', { name: 'Undo image change' }))
    expect(within(editor).getByRole('img', { name: 'Dairy category image' }).getAttribute('src')).toBe('https://cdn.example.test/c/12.webp')
  })

  it('says when the image saved but the description did not', async () => {
    upload.mockResolvedValueOnce('https://cdn.example.test/c/12/new.webp')
    save.mockRejectedValueOnce(new Error('Name is required.'))
    const editor = await openDairy()

    chooseImage(editor, new File(['x'], 'dairy.png', { type: 'image/png' }))
    fireEvent.change(within(editor).getByLabelText('Category description'), { target: { value: 'Milk' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect((await within(editor).findByRole('alert')).textContent).toBe('Your image is saved, but the description is not. Name is required.')
    expect(within(editor).queryByRole('button', { name: 'Undo image change' })).toBeNull()
  })

  it('asks before closing with unsaved changes', async () => {
    const editor = await openDairy()
    chooseImage(editor, new File(['x'], 'dairy.png', { type: 'image/png' }))

    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Discard your changes?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('dialog', { name: 'Dairy' })).toBeTruthy()

    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))
    fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dairy' })).toBeNull())
    expect(upload).not.toHaveBeenCalled()
  })

  it('saves the description with the loaded category, then confirms it', async () => {
    save.mockResolvedValueOnce(undefined)
    const editor = await openDairy()
    const saveButton = within(editor).getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(saveButton.disabled).toBe(true)

    fireEvent.change(within(editor).getByLabelText('Category description'), { target: { value: 'Milk, curd and ghee' } })
    fireEvent.click(saveButton)

    await waitFor(() => expect(save).toHaveBeenCalledWith(DAIRY_DETAILS, 'Milk, curd and ghee'))
    expect(await screen.findByText('Dairy details saved.')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dairy' })).toBeNull())
  })

  it('keeps the editor open with the reason when the description does not save', async () => {
    save.mockRejectedValueOnce(new Error('Name is required.'))
    const editor = await openDairy()

    fireEvent.change(within(editor).getByLabelText('Category description'), { target: { value: 'Milk' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect((await within(editor).findByRole('alert')).textContent).toBe('Name is required.')
    expect((within(editor).getByLabelText('Category description') as HTMLTextAreaElement).value).toBe('Milk')
  })
})

describe('AdminCategoriesPage editor focus and dismissal', () => {
  async function openDairyFromRow() {
    renderPage()
    const row = await screen.findByRole('button', { name: /^Dairy/ })
    // A click in jsdom moves no focus; a real tap or Enter on the row would.
    row.focus()
    fireEvent.click(row)
    const editor = await screen.findByRole('dialog', { name: 'Dairy' })
    await within(editor).findByLabelText('Category description')
    return { row, editor }
  }

  it('returns focus to the category row when the editor closes', async () => {
    const { row, editor } = await openDairyFromRow()

    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dairy' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(row))
  })

  it('returns focus to the category row after a save', async () => {
    save.mockResolvedValueOnce(undefined)
    const { row, editor } = await openDairyFromRow()

    fireEvent.change(within(editor).getByLabelText('Category description'), { target: { value: 'Milk, curd and ghee' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dairy' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(row))
  })

  it('keeps the editor and returns focus into it on Keep editing', async () => {
    const { editor } = await openDairyFromRow()
    const description = within(editor).getByLabelText('Category description')
    fireEvent.change(description, { target: { value: 'Milk, curd and ghee' } })
    description.focus()

    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Discard your changes?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep editing' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Dairy' })).toBe(editor)
    await waitFor(() => expect(document.activeElement).toBe(description))
  })

  it('puts a sheet swiped toward closing back in place while it asks about unsaved changes', async () => {
    const { editor } = await openDairyFromRow()
    fireEvent.change(within(editor).getByLabelText('Category description'), { target: { value: 'Milk, curd and ghee' } })
    // Where a swipe past vaul's threshold leaves the sheet and its overlay.
    const overlay = document.querySelector<HTMLElement>('[data-vaul-overlay]')!
    editor.style.transform = 'translate3d(0, 400px, 0)'
    overlay.style.opacity = '0.2'

    fireEvent.keyDown(editor, { key: 'Escape' })

    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeTruthy()
    expect(editor.style.transform).toBe('')
    expect(overlay.style.opacity).toBe('1')
    fireEvent.transitionEnd(overlay)
    expect(overlay.style.opacity).toBe('')
  })
})
