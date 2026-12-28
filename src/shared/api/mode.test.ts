import { afterEach, describe, expect, it, vi } from 'vitest'
import { configureApiClient } from './config'
import { isLiveApi } from './mode'

afterEach(() => {
  configureApiClient({ useApi: undefined })
  vi.unstubAllEnvs()
})

describe('isLiveApi', () => {
  it('can be switched off while VITE_USE_API is on', () => {
    vi.stubEnv('VITE_USE_API', 'true')
    configureApiClient({ useApi: false })
    expect(isLiveApi()).toBe(false)
  })

  it('can be switched on while VITE_USE_API is off', () => {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: true })
    expect(isLiveApi()).toBe(true)
  })

  it('keeps the chosen mode when other settings are configured', () => {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: true })
    configureApiClient({ onUnauthorized: () => {} })
    expect(isLiveApi()).toBe(true)
  })

  it('follows VITE_USE_API when nothing has overridden it, including after a reset', () => {
    vi.stubEnv('VITE_USE_API', 'true')
    expect(isLiveApi()).toBe(true)
    configureApiClient({ useApi: false })
    configureApiClient({ useApi: undefined })
    vi.stubEnv('VITE_USE_API', 'false')
    expect(isLiveApi()).toBe(false)
    vi.stubEnv('VITE_USE_API', 'true')
    expect(isLiveApi()).toBe(true)
  })
})
