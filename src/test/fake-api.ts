/**
 * The network seam for app service tests: the real transport runs, interceptors included, and an
 * axios adapter answers locally. Each method mock receives the request URL with its query string,
 * then the JSON body, and returns the response body.
 */
import { resetHttpClient, setTokens } from '@mithra/api-client'
import axios from 'axios'
import { vi } from 'vitest'
import { fakeAdapter, jwt, memoryStorage } from '../../packages/api-client/src/client/testing'

const guard = axios.defaults.adapter
const ACCESS_TOKEN = jwt({ exp: 4_000_000_000 })

export const BEARER = `Bearer ${ACCESS_TOKEN}`

export function installFakeApi() {
  const methods = { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }
  const server = fakeAdapter(async (config) => {
    const respond = methods[config.method as keyof typeof methods]
    const url = axios.getUri({ url: config.url, params: config.params })
    const body = typeof config.data === 'string' ? (JSON.parse(config.data) as unknown) : undefined
    return { status: 200, data: await (body === undefined ? respond(url) : respond(url, body)) }
  })

  vi.stubGlobal('localStorage', memoryStorage())
  axios.defaults.adapter = server.adapter
  resetHttpClient()

  return { ...methods, requests: server.requests }
}

export function signIn() {
  setTokens(ACCESS_TOKEN, 'refresh-token')
}

export function uninstallFakeApi() {
  axios.defaults.adapter = guard
  resetHttpClient()
}
