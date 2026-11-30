// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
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

async function openWith(source: ProductDetailsSource, onSaved = vi.fn()) {
  render(<ProductDetailsEditor source={source} copy={copy} product={product} onClose={() => {}} onSaved={onSaved} />)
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

  it('offers no way to remove the photo', async () => {
    const editor = await openWith(sourceWith({ readPhoto: vi.fn(async () => 'https://images.example.test/milk.webp') }))

    expect(within(editor).getByRole('button', { name: 'Change the photo of Milk' })).toBeTruthy()
    expect(within(editor).queryByRole('button', { name: /remove.*photo|delete.*photo/i })).toBeNull()
  })
})
