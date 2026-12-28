const PROFILE_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com'])
const PROFILE_PATH = /^\/[a-zA-Z0-9._]{1,30}\/?$/

/**
 * The clean profile URL behind an https Instagram link, or `null` when it is not one. Share links
 * carry `?igsh=…`, a fragment or the `m.` host, none of which the backend's `instagram_url` takes.
 */
export function instagramProfileUrl(value: string): string | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  // Reject non-https schemes, embedded credentials, and non-default ports.
  if (!url.href.startsWith(`https://${url.hostname}/`)) return null
  if (!PROFILE_HOSTS.has(url.hostname) || !PROFILE_PATH.test(url.pathname)) return null
  const host = url.hostname === 'm.instagram.com' ? 'www.instagram.com' : url.hostname
  return `https://${host}${url.pathname}`
}
