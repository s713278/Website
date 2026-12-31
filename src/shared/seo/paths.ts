const PRIVATE_PREFIXES = [
  '/admin',
  '/vendor',
  '/login',
  '/register',
  '/onboarding',
  '/cart',
  '/checkout',
  '/orders',
  '/dev',
  '/demo-frame',
]

const STORE_PRIVATE =
  /^\/stores\/[^/]+\/(cart|checkout|orders|location)(\/|$)/

const PUBLIC_EXACT = new Set([
  '/',
  '/about',
  '/features',
  '/pricing',
  '/contact',
  '/faq',
  '/stores',
  '/demo-stores',
])

export type PathKind =
  | 'home'
  | 'about'
  | 'features'
  | 'pricing'
  | 'contact'
  | 'faq'
  | 'marketplace'
  | 'demo-stores'
  | 'store'
  | 'store-contact'
  | 'product'
  | 'private'
  | 'unknown'

export function normalizePathname(pathname: string) {
  const path = pathname.split('?')[0]?.split('#')[0] ?? '/'
  if (path.length > 1 && path.endsWith('/')) return path.slice(0, -1)
  return path || '/'
}

export function classifyPath(pathname: string): PathKind {
  const path = normalizePathname(pathname)
  if (path === '/') return 'home'
  if (path === '/about') return 'about'
  if (path === '/features') return 'features'
  if (path === '/pricing') return 'pricing'
  if (path === '/contact') return 'contact'
  if (path === '/faq') return 'faq'
  if (path === '/stores') return 'marketplace'
  if (path === '/demo-stores') return 'demo-stores'
  if (/^\/stores\/[^/]+\/products\/[^/]+$/.test(path)) return 'product'
  if (/^\/stores\/[^/]+\/contact$/.test(path)) return 'store-contact'
  if (/^\/stores\/[^/]+$/.test(path)) return 'store'
  if (isPrivatePath(path)) return 'private'
  return 'unknown'
}

export function isPrivatePath(pathname: string) {
  const path = normalizePathname(pathname)
  if (STORE_PRIVATE.test(path)) return true
  return PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

export function isKnownAppPath(pathname: string) {
  const path = normalizePathname(pathname)
  if (PUBLIC_EXACT.has(path) || isPrivatePath(path)) return true
  return (
    /^\/stores\/[^/]+$/.test(path) ||
    /^\/stores\/[^/]+\/contact$/.test(path) ||
    /^\/stores\/[^/]+\/products\/[^/]+$/.test(path) ||
    /^\/onboarding\/preview\/[^/]+$/.test(path) ||
    /^\/admin\/stores\/[^/]+/.test(path)
  )
}

export function storeIdFromPublicPath(pathname: string) {
  const match = /^\/stores\/([^/]+)/.exec(normalizePathname(pathname))
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

export function productTargetFromPath(pathname: string) {
  const match = /^\/stores\/([^/]+)\/products\/([^/]+)$/.exec(normalizePathname(pathname))
  if (!match?.[1] || !match[2]) return null
  return { storeId: decodeURIComponent(match[1]), productId: decodeURIComponent(match[2]) }
}

export function hasDuplicateQuery(search: string) {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  return [...params.keys()].some((key) =>
    ['q', 'query', 'search', 'keyword', 'category', 'category_id', 'category_name', 'sort', 'page'].includes(
      key,
    ),
  )
}
