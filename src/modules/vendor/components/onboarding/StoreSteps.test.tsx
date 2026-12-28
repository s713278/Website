// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createOnboardingStore, useOnboardingStore } from '../../store/onboarding-store'
import { OnboardingStoreContext } from '../../store/onboarding-store-context'
import { StoreImageLoadNotice } from './StoreImageInput'
import { StorefrontStep } from './StoreSteps'

const logo = new File(['logo'], 'logo.png', { type: 'image/png' })

beforeEach(() => {
  localStorage.clear()
  // jsdom has no object URLs.
  URL.createObjectURL = vi.fn(() => 'blob:logo')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  cleanup()
  useOnboardingStore.getState().abandonDraft()
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const choose = (file: File) => fireEvent.change(screen.getByLabelText('Choose logo image', { selector: 'input' }), { target: { files: [file] } })

describe('StorefrontStep on a provided setup store', () => {
  it('edits that store and leaves the vendor’s own setup and browser storage alone', () => {
    vi.useFakeTimers()
    const store = createOnboardingStore('memory')
    const vendorBefore = useOnboardingStore.getState()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    render(<OnboardingStoreContext value={store}><StorefrontStep issues={[]} /></OnboardingStoreContext>)

    type('Store name', 'Lakshmi Home Foods')
    type('Order WhatsApp', '9876543210')
    choose(logo)
    vi.runAllTimers()

    expect(screen.getByLabelText<HTMLInputElement>('Store name').value).toBe('Lakshmi Home Foods')
    expect(screen.getByAltText('Logo upload preview').getAttribute('src')).toBe('blob:logo')
    expect(store.getState().draft.storefront.storeName).toBe('Lakshmi Home Foods')
    expect(store.getState().runtime).toMatchObject({ orderWhatsapp: '9876543210', logoFile: logo })
    expect(useOnboardingStore.getState()).toBe(vendorBefore)
    expect(setItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove logo selection' }))
    expect(store.getState().runtime.logoFile).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:logo')
  })

  it('does not call a chosen image a preview when the host says saving reaches the store', () => {
    const store = createOnboardingStore('memory')
    store.setState((state) => ({ draft: { ...state.draft, catalogSource: 'sample' } }))
    render(<OnboardingStoreContext value={store}><StorefrontStep issues={[]} savesReachStore /></OnboardingStoreContext>)
    choose(logo)

    expect(screen.getByText('logo.png · Not saved yet')).toBeTruthy()
    expect(screen.queryByText(/preview only/i)).toBeNull()
  })
})

describe('StorefrontStep in a vendor’s own setup', () => {
  it('edits the vendor’s setup and keeps the preview and vendor wording', () => {
    useOnboardingStore.setState((state) => ({ draft: { ...state.draft, catalogSource: 'sample' } }))
    render(<><StorefrontStep issues={[]} /><StoreImageLoadNotice kind="banner" onRetry={() => undefined} /></>)
    type('Store name', 'Corner Bakery')
    choose(logo)

    expect(useOnboardingStore.getState().draft.storefront.storeName).toBe('Corner Bakery')
    expect(screen.getByText('logo.png · Preview only')).toBeTruthy()
    expect(screen.getByText(/stay in this tab for preview only/)).toBeTruthy()
    expect(screen.getByText(/Could not load your saved banner/)).toBeTruthy()

    choose(new File(['x'], 'logo.heic', { type: 'image/heic' }))
    expect(screen.getByText('Choose a JPEG, PNG, WebP or GIF image. Your previous image is unchanged.')).toBeTruthy()
  })
})
