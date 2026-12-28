import axios, { type AxiosAdapter } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('test harness', () => {
  it('starts in Demo Mode and UTC whatever the shell or .env say', () => {
    expect(import.meta.env.VITE_USE_API).toBe('false')
    expect(process.env.TZ).toBe('UTC')
  })

  it('rejects an unstubbed fetch, naming the method and URL', async () => {
    await expect(fetch('https://escaped.test/v1/a', { method: 'post' }))
      .rejects.toThrow('Unstubbed network request: POST https://escaped.test/v1/a')
    await expect(fetch(new Request('https://escaped.test/v1/b')))
      .rejects.toThrow('GET https://escaped.test/v1/b')
  })

  it('rejects an unstubbed axios request, naming the method and URL', async () => {
    await expect(axios.create({ baseURL: 'https://escaped.test/api' }).get('/v1/c'))
      .rejects.toThrow('Unstubbed network request: GET https://escaped.test/api/v1/c')
  })

  it('returns to the guard after a stub is restored', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok')))
    vi.spyOn(axios.defaults as { adapter: AxiosAdapter }, 'adapter').mockImplementation(vi.fn())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    await expect(fetch('https://escaped.test/again')).rejects.toThrow('Unstubbed network request')
    await expect(axios.get('https://escaped.test/again')).rejects.toThrow('Unstubbed network request')
  })
})
