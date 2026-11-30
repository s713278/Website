// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import {
  ProductDetailsEditor,
  type EditedProduct,
  type ProductDetailsSource,
  type ProductEditorCopy,
} from './ProductDetailsEditor'

/** Vitest globals are off, so Testing Library's automatic cleanup never registers itself. */
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** Copy no side uses, so the test sees the caller's words and not built-in ones. */
const copy: ProductEditorCopy = {
  photoAlt: (name) => `Default photo of ${name}`,
  photoEmptyTitle: 'Add the default photo',
  photoEmptyNote: 'Every store starts with this photo.',
  photoCropNote: 'Stores trim photo edges. ',
  descriptionHint: 'What every store shows by default.',
  descriptionPlaceholder: 'e.g. Sourced from local farms.',
  descriptionFilledNote: 'Stores without their own text show this.',
  descriptionEmptyNote: 'Left empty, stores show no description.',
  featuresHint: 'Facts every store starts with.',
}

function sourceWith(overrides: Partial<ProductDetailsSource> = {}): ProductDetailsSource {
  return {
    readDetails: vi.fn(async () => ({ description: 'Fresh every morning.', features: [] })),
    readPhoto: vi.fn(async () => null),
    uploadPhoto: vi.fn(async () => 'https://images.example.test/new.webp'),
    saveDetails: vi.fn(async () => undefined),
    ...overrides,
  }
}

const product: EditedProduct = { productId: 'platform-7', name: 'Milk', photoUrl: undefined, onPhotoSaved: () => {} }

async function openWith(
  source: ProductDetailsSource,
  onSaved = vi.fn(),
  options: { copy?: ProductEditorCopy; product?: EditedProduct; uploadOnPick?: boolean } = {},
) {
  render(
    <ProductDetailsEditor
      source={source}
      copy={options.copy ?? copy}
      product={options.product ?? product}
      uploadOnPick={options.uploadOnPick}
      onClose={() => {}}
      onSaved={onSaved}
    />,
  )
  await act(async () => {
    await Promise.resolve()
  })
  return screen.getByRole('dialog', { name: 'Milk' })
}

describe('ProductDetailsEditor', () => {
  it("reads through the caller's source and shows the caller's copy", async () => {
    const source = sourceWith()
    const editor = await openWith(source)

    expect(source.readDetails).toHaveBeenCalledWith('platform-7', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(source.readPhoto).toHaveBeenCalledWith('platform-7', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect((within(editor).getByLabelText('Product description') as HTMLTextAreaElement).value).toBe('Fresh every morning.')
    for (const text of [
      'Add the default photo',
      'Every store starts with this photo.',
      'What every store shows by default.',
      'Stores without their own text show this.',
      'Facts every store starts with.',
    ]) {
      expect(editor.textContent).toContain(text)
    }
    expect(within(editor).getByPlaceholderText('e.g. Sourced from local farms.')).toBeTruthy()
  })

  it('saves only the changed description through the source', async () => {
    const source = sourceWith()
    const onSaved = vi.fn()
    const editor = await openWith(source, onSaved)

    fireEvent.change(within(editor).getByLabelText('Product description'), { target: { value: 'Delivered cold.' } })
    await act(async () => {
      fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
      await Promise.resolve()
    })

    expect(source.saveDetails).toHaveBeenCalledWith('platform-7', { description: 'Delivered cold.' })
    expect(source.uploadPhoto).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledWith('Milk')
  })

  it("shows the side's note about what its edits change, when it has one", async () => {
    const editor = await openWith(sourceWith(), vi.fn(), { copy: { ...copy, overrideNote: 'Stores with their own photo keep it.' } })
    expect(editor.textContent).toContain('Stores with their own photo keep it.')
  })

  describe('uploading on choose', () => {
    const OLD = 'https://images.example.test/old.webp'
    const NEW = 'https://images.example.test/new.webp'

    // jsdom has no object URLs; the editor previews a chosen file with one.
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:preview')
      URL.revokeObjectURL = vi.fn()
    })

    function choose(editor: HTMLElement, file: File) {
      fireEvent.change(editor.querySelector('input[type="file"]')!, { target: { files: [file] } })
    }

    it('uploads a chosen photo at once and shows it as saved, with nothing left to save', async () => {
      let finish: (url: string) => void = () => {}
      const source = sourceWith({
        readPhoto: vi.fn(async () => OLD),
        uploadPhoto: vi.fn(() => new Promise<string>((resolve) => { finish = resolve })),
      })
      const onPhotoSaved = vi.fn()
      const editor = await openWith(source, vi.fn(), { uploadOnPick: true, product: { ...product, onPhotoSaved } })
      const file = new File(['x'], 'milk.png', { type: 'image/png' })

      choose(editor, file)

      expect(source.uploadPhoto).toHaveBeenCalledWith('platform-7', file)
      expect(editor.textContent).toContain('Uploading')
      expect(within(editor).queryByRole('button', { name: 'Undo photo change' })).toBeNull()
      expect((within(editor).getByRole('button', { name: 'Close' }) as HTMLButtonElement).disabled).toBe(true)

      await act(async () => {
        finish(NEW)
        await Promise.resolve()
      })

      expect(onPhotoSaved).toHaveBeenCalledWith(NEW)
      expect(within(editor).getByRole('button', { name: 'Change the photo of Milk' }).querySelector('img')?.getAttribute('src')).toBe(NEW)
      expect(within(editor).getByText('Saved photo')).toBeTruthy()
      expect((within(editor).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    })

    it('keeps the previous photo and says why when the upload fails', async () => {
      const source = sourceWith({
        readPhoto: vi.fn(async () => OLD),
        uploadPhoto: vi.fn(async () => { throw new Error('The file is not a supported image.') }),
      })
      const onPhotoSaved = vi.fn()
      const editor = await openWith(source, vi.fn(), { uploadOnPick: true, product: { ...product, onPhotoSaved } })

      await act(async () => {
        choose(editor, new File(['x'], 'milk.png', { type: 'image/png' }))
        await Promise.resolve()
      })

      expect(within(editor).getByRole('alert').textContent).toContain('The file is not a supported image.')
      expect(within(editor).getByRole('button', { name: 'Change the photo of Milk' }).querySelector('img')?.getAttribute('src')).toBe(OLD)
      expect(onPhotoSaved).not.toHaveBeenCalled()
      expect((within(editor).getByRole('button', { name: 'Close' }) as HTMLButtonElement).disabled).toBe(false)
    })

    it('refuses a file of the wrong type or over 3 MB before uploading', async () => {
      const source = sourceWith()
      const editor = await openWith(source, vi.fn(), { uploadOnPick: true })

      choose(editor, new File(['x'], 'milk.bmp', { type: 'image/bmp' }))
      expect(within(editor).getByRole('alert').textContent).toContain('Choose a JPEG, PNG, WebP or GIF photo.')

      const big = new File(['x'], 'milk.png', { type: 'image/png' })
      Object.defineProperty(big, 'size', { value: 3 * 1024 * 1024 + 1 })
      choose(editor, big)
      expect(within(editor).getByRole('alert').textContent).toContain('Choose a photo of 3 MB or smaller.')

      expect(source.uploadPhoto).not.toHaveBeenCalled()
    })
  })

  it('offers no way to remove the photo', async () => {
    const editor = await openWith(sourceWith({ readPhoto: vi.fn(async () => 'https://images.example.test/milk.webp') }))

    expect(within(editor).getByRole('button', { name: 'Change the photo of Milk' })).toBeTruthy()
    expect(within(editor).queryByRole('button', { name: /remove.*photo|delete.*photo/i })).toBeNull()
  })
})
