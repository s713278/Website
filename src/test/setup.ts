/**
 * Loaded before every test file. A request no test stubbed fails here instead of reaching a real
 * backend.
 *
 * Plain assignment, not `vi.spyOn` / `vi.stubGlobal`: `restoreAllMocks()` and `unstubAllGlobals()`
 * then restore back to these guards rather than to real network access.
 */
import axios from 'axios'

function escaped(method: string, url: string): Error {
  return new Error(`Unstubbed network request: ${method.toUpperCase()} ${url}. Stub it in the test.`)
}

globalThis.fetch = async (input, init) => {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null
  throw escaped(init?.method ?? request?.method ?? 'GET', request?.url ?? String(input))
}

axios.defaults.adapter = async (config) => {
  throw escaped(config.method ?? 'GET', axios.getUri(config))
}
