/**
 * Security headers for every response. `vercel.json` and `public/_headers` repeat them for the
 * responses the worker never sees; `src/worker.test.ts` fails if the three drift.
 */

const API_ORIGINS = ['https://api.mithradirect.com', 'https://qa-api.mithradirect.com']

function originOf(url: string | undefined): string | null {
  if (!url) return null
  try {
    const { protocol, origin } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' ? origin : null
  } catch {
    return null
  }
}

function contentSecurityPolicy(apiBaseUrl: string | undefined): string {
  const connect = [
    "'self'",
    ...API_ORIGINS,
    'https://maps.googleapis.com',
    'https://*.razorpay.com',
    // Reverse geocoding and place search for the customer's location.
    'https://photon.komoot.io',
    'https://api.bigdatacloud.net',
    // The share panel reads its generated QR code back with `fetch`.
    'data:',
  ]
  const configured = originOf(apiBaseUrl)
  if (configured && !connect.includes(configured)) connect.push(configured)

  return [
    "default-src 'self'",
    "script-src 'self' https://checkout.razorpay.com https://maps.googleapis.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' https: data: blob:",
    `connect-src ${connect.join(' ')}`,
    // The Google hosts serve the store's embedded map.
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://maps.google.com https://www.google.com",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

/** A copy of `response` carrying the security headers; asset and upstream headers can be immutable. */
export function withSecurityHeaders(response: Response, apiBaseUrl?: string): Response {
  const headers = new Headers(response.headers)
  headers.set('content-security-policy', contentSecurityPolicy(apiBaseUrl))
  headers.set('x-content-type-options', 'nosniff')
  headers.set('referrer-policy', 'strict-origin-when-cross-origin')
  headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=(self)')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
