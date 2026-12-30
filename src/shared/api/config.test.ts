import axios, { type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureApiClient, getClientConfig, getHttp } from '@/shared/api'

const guard = axios.defaults.adapter
const onUnauthorized = vi.fn()
const onForbidden = vi.fn()

beforeEach(() => {
  configureApiClient({ onUnauthorized, onForbidden })
})

afterEach(() => {
  axios.defaults.adapter = guard
  configureApiClient({ useApi: undefined, onUnauthorized: undefined, onForbidden: undefined })
})

/** Sends through the app's client and returns the timeout axios was given. */
async function timeoutFor(body: unknown): Promise<number | undefined> {
  let sent: InternalAxiosRequestConfig | undefined
  axios.defaults.adapter = async (config) => {
    sent = config
    return { status: 200, statusText: 'OK', data: {}, headers: {}, config }
  }
  configureApiClient({})
  await getHttp().post('/v1/anything', body, { skipAuth: true } as object)
  return sent?.timeout
}

describe('configureApiClient', () => {
  it('keeps the timeout when only the handlers are set', () => {
    expect(getClientConfig().timeoutMs).toBe(15_000)
    expect(getHttp().defaults.timeout).toBe(15_000)
  })

  it('keeps the timeout and handlers when only the mode is set', () => {
    configureApiClient({ useApi: true })
    expect(getClientConfig()).toMatchObject({ timeoutMs: 15_000, onUnauthorized, onForbidden })
  })

  it('keeps the current timeout and base URL when they are passed as undefined', () => {
    const { baseURL } = getClientConfig()
    configureApiClient({ timeoutMs: undefined, baseURL: undefined })
    expect(getClientConfig()).toMatchObject({ baseURL, timeoutMs: 15_000 })
  })

  it('clears a handler passed as undefined', () => {
    configureApiClient({ onUnauthorized: undefined })
    expect(getClientConfig().onUnauthorized).toBeUndefined()
    expect(getClientConfig().onForbidden).toBe(onForbidden)
  })
})

describe('request timeouts', () => {
  it('allows 15 s for an ordinary request and 60 s for a file upload', async () => {
    expect(await timeoutFor({ name: 'Pickle' })).toBe(15_000)
    expect(await timeoutFor(new FormData())).toBe(60_000)
  })
})
