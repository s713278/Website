/**
 * Demo mode answers instantly in tests but keeps a beat in the browser.
 *
 * Shared so the dashboard services cannot drift apart on how a demo read feels — the
 * point of the delay is that demo and live mode exercise the same loading states, and
 * three separate constants made that a coincidence rather than a guarantee.
 */
const DEMO_LATENCY_MS = 150

function abortReason(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException('Aborted', 'AbortError')
}

export function demoDelay(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(abortReason(signal))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortReason(signal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, DEMO_LATENCY_MS)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
