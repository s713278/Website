// @vitest-environment jsdom

// Its own file: a page chunk is loaded once per module graph, so only a file's first visit to
// Store setup can find it still downloading.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { invalidateVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { configureApiClient } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { AppRouter } from './index'

const setupChunk = vi.hoisted(() => {
  let arrive!: () => void
  const arrived = new Promise<void>((resolve) => { arrive = resolve })
  return { arrived, arrive }
})
vi.mock('@/modules/admin/pages/ManagedSetupPage', async () => {
  await setupChunk.arrived
  return { ManagedSetupPage: () => <h2>Setup sections stub</h2> }
})

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'false'); configureApiClient({ useApi: false })
  window.history.pushState({}, '', '/admin/stores/9001/settings')
  invalidateVendorContext()
  useAuthStore.getState().applySession({
    token: 'test-token',
    refreshToken: null,
    user: {
      id: 'test-user', name: 'Test Admin', email: 'admin@example.test',
      role: 'admin', roles: ['admin'], vendors: [],
    },
  })
  useAuthStore.getState().setHydrated(true)
})

afterEach(() => {
  configureApiClient({ useApi: undefined })
  cleanup()
  invalidateVendorContext()
  useAuthStore.getState().clearSession()
  useAuthStore.getState().setHydrated(false)
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('managed store, first visit to Store setup', () => {
  it('leaves Settings at once and loads inside main while the page chunk has not arrived', async () => {
    render(<AppRouter />)
    expect(await screen.findByRole('link', { name: 'Edit store setup' })).toBeTruthy()

    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    await act(async () => { fireEvent.click(rail.getByRole('link', { name: 'Store setup' })) })

    expect(window.location.pathname).toBe('/admin/stores/9001/setup')
    expect(screen.queryByRole('link', { name: 'Edit store setup' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Store setup' })).toBeTruthy()
    expect(within(screen.getByRole('main')).getByRole('status', { name: 'Loading' })).toBeTruthy()

    await act(async () => setupChunk.arrive())

    expect(await screen.findByRole('heading', { name: 'Setup sections stub' })).toBeTruthy()
  })
})
