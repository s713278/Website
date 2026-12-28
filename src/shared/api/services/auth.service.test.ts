import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `verify-otp` refusals must not leave credentials behind.
 *
 * Verifying a code stores nothing: tokens reach `localStorage` only when `applySession()`
 * adopts a session this service has judged. A refusal also clears the tokens of a session
 * already signed in, so a vendor changing their number fails closed.
 */

vi.mock('../mode', () => ({ isLiveApi: () => true }))

vi.mock('@mithra/api-client', async () => {
  const actual = await vi.importActual<typeof import('@mithra/api-client')>('@mithra/api-client')
  return {
    ...actual,
    // Like the real package call, returns the response and writes nothing.
    verifyOtp: vi.fn(async () => verifyOtpResponse),
    requestOtp: vi.fn(async () => ({ success: true, status: 200, data: {} })),
  }
})

const ACCESS_TOKEN = 'aaa.bbb.ccc'
const REFRESH_TOKEN = 'ddd.eee.fff'

let verifyOtpResponse: unknown

function installLocalStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  })
}

function envelope(data: Record<string, unknown>) {
  return { success: true, status: 200, data: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, ...data } }
}

describe('verifyOtp credential handling', () => {
  beforeEach(() => {
    installLocalStorage()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('the package call itself stores no tokens', async () => {
    const actual = await vi.importActual<typeof import('@mithra/api-client')>('@mithra/api-client')
    const defaults = actual.getHttp().defaults
    const adapter = defaults.adapter
    defaults.adapter = async (config) => ({
      data: envelope({ mobile_verified: true, roles: ['VENDOR'] }),
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    })
    try {
      await actual.verifyOtp({ country_code: '+91', mobile_number: 9876543210, otp: '1234' })
    } finally {
      defaults.adapter = adapter
    }

    expect(actual.getAccessToken()).toBeNull()
    expect(actual.getRefreshToken()).toBeNull()
  })

  it('stores the tokens of an accepted session only when it is applied', async () => {
    const { authService } = await import('./auth.service')
    const { getAccessToken, getRefreshToken } = await import('@mithra/api-client')
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['VENDOR'], user_id: 7, vendors: [{ vendor_id: 42 }] })

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })

    expect(session.user.vendorId).toBe('42')
    expect(getAccessToken()).toBeNull()
    expect(getRefreshToken()).toBeNull()

    const { useAuthStore } = await import('@/shared/auth/store/auth-store')
    useAuthStore.getState().applySession(session)

    expect(getAccessToken()).toBe(ACCESS_TOKEN)
    expect(getRefreshToken()).toBe(REFRESH_TOKEN)
  })

  it('clears the tokens when the number is not verified', async () => {
    const { authService } = await import('./auth.service')
    const { getAccessToken, getRefreshToken } = await import('@mithra/api-client')
    verifyOtpResponse = envelope({ mobile_verified: false, roles: ['VENDOR'] })

    await expect(
      authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' }),
    ).rejects.toThrow(/not verified/i)

    expect(getAccessToken()).toBeNull()
    expect(getRefreshToken()).toBeNull()
  })

  it('clears the tokens when the requested role was not granted', async () => {
    const { authService } = await import('./auth.service')
    const { getAccessToken, getRefreshToken } = await import('@mithra/api-client')
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['USER'] })

    await expect(
      authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' }),
    ).rejects.toThrow(/not registered as a vendor/i)

    expect(getAccessToken()).toBeNull()
    expect(getRefreshToken()).toBeNull()
  })

  it('does not leave a second number’s tokens behind for the signed-in vendor', async () => {
    const { authService } = await import('./auth.service')
    const { getAccessToken, setTokens } = await import('@mithra/api-client')
    // Vendor A is signed in and is changing their number from inside the wizard.
    setTokens('vendor.a.token', 'vendor.a.refresh')
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['USER'] })

    await expect(
      authService.verifyOtp({ phone: '9876543211', otp: '1234', role: 'vendor' }),
    ).rejects.toThrow()

    // A refused number change signs vendor A out, and the refused token is never stored.
    expect(getAccessToken()).toBeNull()
  })
})

describe('credential-refusal cleanup is independent of any UI', () => {
  // The OTP screens return early when their request is stale or the component unmounted,
  // so cleanup cannot live there. It also has to cover post-response failures that are
  // not AuthSessionError, such as a success envelope with no usable token.
  beforeEach(() => {
    installLocalStorage()
  })

  it('fires on a role refusal, with no caller involved', async () => {
    const { authService, onCredentialsRefused } = await import('./auth.service')
    let fired = 0
    const off = onCredentialsRefused(() => { fired += 1 })
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['USER'] })

    await expect(
      authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' }),
    ).rejects.toThrow()

    expect(fired).toBe(1)
    off()
  })

  it('fires when a successful envelope carries no usable token', async () => {
    const { authService, onCredentialsRefused } = await import('./auth.service')
    const { setTokens } = await import('@mithra/api-client')
    let fired = 0
    const off = onCredentialsRefused(() => { fired += 1 })
    // A vendor already signed in gets an unusable payload back.
    setTokens(ACCESS_TOKEN, REFRESH_TOKEN)
    verifyOtpResponse = { success: true, status: 200, data: { mobile_verified: true, roles: ['VENDOR'] } }

    await expect(
      authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' }),
    ).rejects.toThrow(/access token/i)

    expect(fired).toBe(1)
    off()
  })

  it('does not fire when the session is accepted', async () => {
    const { authService, onCredentialsRefused } = await import('./auth.service')
    let fired = 0
    const off = onCredentialsRefused(() => { fired += 1 })
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['VENDOR'], user_id: 7, vendors: [{ vendor_id: 42 }] })

    await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })

    expect(fired).toBe(0)
    off()
  })
})

describe('verifyOtp sign-in snapshot of vendor memberships', () => {
  beforeEach(() => {
    installLocalStorage()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const verified = (vendors: unknown[]) =>
    envelope({ mobile_verified: true, roles: ['VENDOR'], user_id: 7, vendors })

  it('maps each membership’s status and onboarding into signInVendors', async () => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = verified([
      { vendor_id: 42, name: ' Green Bowl ', status: ' ACTIVE ', onboarding: { status: 'COMPLETED', description: 'Done', next_step: 11 } },
      { vendor_id: 43, status: 'SETTING_UP', onboarding: { status: 'IN_PROGRESS', next_step: '5' } },
    ])

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })

    expect(session.signInVendors).toEqual([
      { vendorId: '42', name: 'Green Bowl', status: 'ACTIVE', onboarding: { status: 'COMPLETED', description: 'Done', nextStep: 11 } },
      { vendorId: '43', name: undefined, status: 'SETTING_UP', onboarding: { status: 'IN_PROGRESS', description: null, nextStep: 5 } },
    ])
  })

  it('maps missing or garbage fields to null and UNKNOWN', async () => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = verified([
      { vendor_id: 1 },
      { vendor_id: 2, status: 7, onboarding: { status: 'WHATEVER', description: 3, next_step: 'soon' } },
      { vendor_id: 3, status: '  ', onboarding: 'nope' },
    ])

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })

    const unknown = { status: 'UNKNOWN', description: null, nextStep: null }
    expect(session.signInVendors?.map(({ vendorId, status, onboarding }) => ({ vendorId, status, onboarding }))).toEqual([
      { vendorId: '1', status: null, onboarding: unknown },
      { vendorId: '2', status: null, onboarding: unknown },
      { vendorId: '3', status: null, onboarding: unknown },
    ])
  })

  it('keeps only the id and name on the session user', async () => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = verified([
      { vendor_id: 42, name: 'Green Bowl', status: 'ACTIVE', onboarding: { status: 'COMPLETED', next_step: 11 } },
    ])

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })

    expect(session.user.vendors).toEqual([{ vendorId: '42', name: 'Green Bowl' }])
    expect(Object.keys(session.user.vendors![0]).sort()).toEqual(['name', 'vendorId'])
    expect(session.user.vendorId).toBe('42')
  })

  it('stores nothing of the snapshot when the session is applied', async () => {
    vi.resetModules()
    // zustand's persist middleware reads `window.localStorage` when the store is created.
    vi.stubGlobal('window', { localStorage: globalThis.localStorage })
    const { authService } = await import('./auth.service')
    const { useAuthStore } = await import('@/shared/auth/store/auth-store')
    verifyOtpResponse = verified([
      { vendor_id: 42, name: 'Green Bowl', status: 'ACTIVE', onboarding: { status: 'COMPLETED', description: 'Onboarding completed', next_step: 11 } },
    ])

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })
    expect(session.signInVendors).toHaveLength(1)
    useAuthStore.getState().applySession(session)

    const state = useAuthStore.getState()
    expect(state).not.toHaveProperty('signInVendors')
    expect(state.user?.vendors).toEqual([{ vendorId: '42', name: 'Green Bowl' }])
    const persisted = localStorage.getItem('md-auth') ?? ''
    expect(persisted).toContain('"vendorId":"42"')
    for (const leaked of ['signInVendors', 'onboarding', 'nextStep', 'next_step', 'ACTIVE', 'COMPLETED', 'Onboarding completed']) {
      expect(persisted).not.toContain(leaked)
      expect(JSON.stringify(state)).not.toContain(leaked)
    }
  })
})

describe('administrator sign-in', () => {
  beforeEach(() => {
    installLocalStorage()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps ADMIN, with or without ROLE_, and still drops CUSTOMER_CARE', async () => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['ROLE_ADMIN', 'CUSTOMER_CARE', 'VENDOR'], vendors: [{ vendor_id: 42 }] })
    const prefixed = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' })
    expect([...prefixed.user.roles].sort()).toEqual(['admin', 'vendor'])

    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['admin', 'ROLE_CUSTOMER_CARE'] })
    const bare = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'customer' })
    expect(bare.user.roles).toEqual(['admin'])
  })

  it.each(['customer', 'vendor'] as const)('accepts an admin-only identity on the %s screen as the admin', async (screenRole) => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['ADMIN'] })

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: screenRole })

    expect(session.user.role).toBe('admin')
    expect(session.user.roles).toEqual(['admin'])
  })

  it.each(['customer', 'vendor'] as const)('makes a vendor who is also an admin active as the admin on the %s screen', async (screenRole) => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = envelope({ mobile_verified: true, roles: ['VENDOR', 'ADMIN'], vendors: [{ vendor_id: 42 }] })

    const session = await authService.verifyOtp({ phone: '9876543210', otp: '1234', role: screenRole })

    expect(session.user.role).toBe('admin')
    expect(session.user.vendorId).toBe('42')
  })

  it('still refuses an admin whose number is not verified', async () => {
    const { authService } = await import('./auth.service')
    verifyOtpResponse = envelope({ mobile_verified: false, roles: ['ADMIN'] })

    await expect(
      authService.verifyOtp({ phone: '9876543210', otp: '1234', role: 'vendor' }),
    ).rejects.toThrow(/not verified/i)
  })
})

describe('signInRole', () => {
  it('is the screen role when granted, admin when ADMIN is granted, else null', async () => {
    const { signInRole } = await import('./auth.service')
    expect(signInRole(['customer', 'vendor'], 'vendor')).toBe('vendor')
    expect(signInRole(['customer'], 'customer')).toBe('customer')
    expect(signInRole(['vendor', 'admin'], 'customer')).toBe('admin')
    expect(signInRole(['customer'], 'vendor')).toBeNull()
    expect(signInRole([], 'customer')).toBeNull()
  })
})

describe('requestOtp', () => {
  it.each([
    ['customer', 'USER'],
    ['vendor', 'VENDOR'],
  ] as const)('sends the %s screen’s own role, never ADMIN', async (screenRole, wire) => {
    const api = await import('@mithra/api-client')
    const { authService } = await import('./auth.service')

    await authService.requestOtp({ phone: '9876543210', role: screenRole })

    expect(api.requestOtp).toHaveBeenLastCalledWith(expect.objectContaining({ user_role: wire }))
  })
})

describe('demo administrator', () => {
  it('signs in the reserved number on either screen as an administrator with no store', async () => {
    vi.resetModules()
    vi.doMock('../mode', () => ({ isLiveApi: () => false }))
    try {
      const { authService, DEMO_ADMIN_PHONE, DEMO_OTP, isValidMobile } = await import('./auth.service')
      expect(isValidMobile(DEMO_ADMIN_PHONE)).toBe(true)

      for (const role of ['vendor', 'customer'] as const) {
        const { user } = await authService.verifyOtp({ phone: DEMO_ADMIN_PHONE, otp: DEMO_OTP, role })
        expect(user).toMatchObject({ role: 'admin', roles: ['admin'], vendors: [] })
        expect(user.vendorId).toBeUndefined()
      }

      const vendor = await authService.verifyOtp({ phone: '9876543210', otp: DEMO_OTP, role: 'vendor' })
      expect(vendor.user.role).toBe('vendor')
      expect(vendor.user.roles).toEqual(['vendor'])
      expect(vendor.user.vendorId).toBeTruthy()

      const customer = await authService.verifyOtp({ phone: '9876543210', otp: DEMO_OTP, role: 'customer' })
      expect(customer.user.roles).toEqual(['customer'])
    } finally {
      vi.doMock('../mode', () => ({ isLiveApi: () => true }))
      vi.resetModules()
    }
  }, 10_000)

  it('is not a valid number against the live API', async () => {
    const { DEMO_ADMIN_PHONE, isValidMobile } = await import('./auth.service')
    expect(isValidMobile(DEMO_ADMIN_PHONE)).toBe(false)
  })
})

describe('sign-out and profile reach the backend in live mode only', () => {
  const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

  /** The service in one mode, with every HTTP call answered by `respond` instead of the network. */
  async function load(live: boolean, respond: () => Promise<unknown>) {
    vi.resetModules()
    vi.doMock('../mode', () => ({ isLiveApi: () => live }))
    installLocalStorage()
    const client = await import('@mithra/api-client')
    const calls = METHODS.map((method) => vi.spyOn(client.getHttp(), method).mockImplementation(respond as never))
    const { authService } = await import('./auth.service')
    client.setTokens(ACCESS_TOKEN, REFRESH_TOKEN)
    return { authService, client, calls }
  }

  afterEach(() => {
    vi.doMock('../mode', () => ({ isLiveApi: () => true }))
    vi.resetModules()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('clears demo tokens and answers the demo profile without a request', async () => {
    const { authService, client, calls } = await load(false, () => Promise.reject(new Error('Demo mode must not reach the backend.')))

    await expect(authService.getProfile()).resolves.toMatchObject({ success: true, status: 200 })
    await authService.signOut()

    for (const call of calls) expect(call).not.toHaveBeenCalled()
    expect(client.getAccessToken()).toBeNull()
    expect(client.getRefreshToken()).toBeNull()
  })

  it('sends the refresh token to the live sign-out and clears tokens when it fails', async () => {
    const { authService, client, calls } = await load(true, () => Promise.reject(new Error('Server down')))
    const post = calls[METHODS.indexOf('post')]

    await expect(authService.signOut()).rejects.toThrow()

    expect(post).toHaveBeenCalledWith('/v1/auth/signout', { refresh_token: REFRESH_TOKEN }, expect.objectContaining({ skipRefresh: true }))
    expect(client.getAccessToken()).toBeNull()
    expect(client.getRefreshToken()).toBeNull()
  })

  it('reads the live profile from the backend', async () => {
    const { authService, calls } = await load(true, () => Promise.resolve({ data: { success: true, data: { name: 'Asha' } } }))

    await expect(authService.getProfile()).resolves.toMatchObject({ data: { name: 'Asha' } })
    expect(vi.mocked(calls[METHODS.indexOf('get')]).mock.calls[0][0]).toBe('/v1/auth/profile')
  })
})
