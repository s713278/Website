import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))

const { getVendorInsights, getVendorStoreProfile } = await import('./vendor.service')

let server: ReturnType<typeof installFakeApi>

beforeEach(() => {
  live = true
  server = installFakeApi()
  signIn()
})

afterEach(() => {
  uninstallFakeApi()
  vi.unstubAllGlobals()
})

describe('vendor service reads', () => {
  it('reads insights by user id with the bearer token', async () => {
    server.get.mockResolvedValue({ success: true, data: {} })

    await getVendorInsights(14752)

    expect(server.get).toHaveBeenCalledWith('/v1/users/14752/dashboard')
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })

  it('reads the store profile by vendor id with the bearer token', async () => {
    server.get.mockResolvedValue({ success: true, data: {} })

    await getVendorStoreProfile(262)

    expect(server.get).toHaveBeenCalledWith('/v1/vendors/262')
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })

  it('sends nothing in demo mode', async () => {
    live = false

    await getVendorInsights(14752)
    await getVendorStoreProfile('r1')

    expect(server.requests).toHaveLength(0)
  })
})
