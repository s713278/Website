import { SAMPLE_STORE_PATHS, absoluteUrl, PREFERRED_SITE_ORIGIN } from './site'

export const STATIC_SITEMAP_PATHS = [
  '/',
  '/about',
  '/features',
  '/pricing',
  '/contact',
  '/faq',
  '/stores',
  '/demo-stores',
  ...SAMPLE_STORE_PATHS,
] as const

export function sitemapXml(paths: string[], origin = PREFERRED_SITE_ORIGIN) {
  const unique = [...new Set(paths.map((path) => (path.startsWith('/') ? path : `/${path}`)))]
  const urls = unique
    .map(
      (path) => `  <url>
    <loc>${escapeXml(absoluteUrl(path, origin))}</loc>
  </url>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`
}

function escapeXml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
}

type ShopRow = Record<string, unknown>

export async function collectSitemapPaths(apiBase: string): Promise<string[]> {
  const paths: string[] = [...STATIC_SITEMAP_PATHS]
  const stores = await listPublicStores(apiBase)
  for (const store of stores) {
    const id = storeId(store)
    if (!id) continue
    paths.push(`/stores/${id}`)
    const products = await listStoreProductIds(apiBase, id)
    for (const productId of products) paths.push(`/stores/${id}/products/${productId}`)
  }
  return paths
}

async function listPublicStores(apiBase: string): Promise<ShopRow[]> {
  const base = apiBase.replace(/\/+$/, '')
  const rows: ShopRow[] = []
  const shops = await readJson(`${base}/v1/vendors/shops?delivers_here=false&taking_orders=true&sort=name`)
  rows.push(...collectionRows(shops))
  const home = await readJson(`${base}/v1/home`)
  const homeData = home && typeof home === 'object' ? (home as Record<string, unknown>).data : null
  if (homeData && typeof homeData === 'object' && !Array.isArray(homeData)) {
    const vendors = (homeData as Record<string, unknown>).new_vendors
    if (Array.isArray(vendors)) rows.push(...vendors.filter(isRecord))
  }
  const seen = new Set<string>()
  return rows.filter((row) => {
    const id = storeId(row)
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

async function listStoreProductIds(apiBase: string, storeId: string) {
  const base = apiBase.replace(/\/+$/, '')
  const ids: string[] = []
  for (let page = 0; page < 10; page += 1) {
    const payload = await readJson(
      `${base}/v1/vendors/${encodeURIComponent(storeId)}/storefront/products?page_number=${page}&page_size=50`,
    )
    const data = unwrap(payload)
    const result = Array.isArray(data)
      ? data
      : data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).result)
        ? ((data as Record<string, unknown>).result as unknown[])
        : []
    for (const row of result) {
      if (!isRecord(row)) continue
      if (row.active === false || row.is_active === false) continue
      const id = row.vendor_product_id ?? row.product_id ?? row.id
      if (id != null) ids.push(String(id))
    }
    const lastPage =
      data && typeof data === 'object' && !Array.isArray(data)
        ? (data as Record<string, unknown>).last_page
        : true
    if (lastPage !== false) break
  }
  return ids
}

async function readJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

function unwrap(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') return payload
  const data = (payload as Record<string, unknown>).data
  return data === undefined ? payload : data
}

function collectionRows(payload: unknown): ShopRow[] {
  const data = unwrap(payload)
  if (Array.isArray(data)) return data.filter(isRecord)
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    for (const key of ['result', 'content', 'shops', 'vendors']) {
      const value = record[key]
      if (Array.isArray(value)) return value.filter(isRecord)
    }
  }
  return []
}

function storeId(row: ShopRow) {
  const slug = text(row.store_identifier) || text(row.slug_name) || text(row.slug)
  if (slug) return slug
  const id = row.vendor_id ?? row.id
  return id == null ? '' : String(id)
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function isRecord(value: unknown): value is ShopRow {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
