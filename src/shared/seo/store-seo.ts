import type { Product, Store } from '@/modules/storefront/types'
import { isStoreClosedForSubscription } from '@/modules/storefront/lib/store-subscription'
import { productMetadata, storeMetadata, type SeoDocument } from './metadata'

export function seoFromStore(
  store: Store,
  options?: { contact?: boolean; search?: string; storeId?: string },
): SeoDocument {
  const image = store.heroImage || httpImage(store.image) || store.theme?.logoImage
  const id = options?.storeId || store.slug || store.id
  const doc = storeMetadata({
    id,
    name: store.name,
    category: store.category,
    location: store.location,
    description: store.description,
    tagline: store.tagline,
    image,
    productNames: store.products.map((product) => product.name).filter(Boolean),
    indexable:
      !isStoreClosedForSubscription(store.subscriptionStatus) &&
      Boolean(store.name.trim() && (store.description || store.tagline || store.category || store.location || store.products.length)),
  })
  if (options?.contact) {
    return {
      ...doc,
      title: `Contact ${store.name} | MithraDirect`,
      canonicalPath: `/stores/${id}/contact`,
      robots: 'noindex,follow',
    }
  }
  if (options?.search && /(?:\?|&)(q|query|search|keyword|category)=/.test(options.search)) {
    return { ...doc, robots: 'noindex,follow' }
  }
  return doc
}

export function seoFromProduct(store: Store, product: Product, storeId?: string): SeoDocument {
  const price = product.price > 0 ? product.price : product.startingAt
  return productMetadata({
    storeId: storeId || store.slug || store.id,
    storeName: store.name,
    productId: product.id,
    name: product.name,
    description: product.description,
    category: product.category,
    image: product.imageUrl,
    price,
    availability: product.inStock === false ? 'OutOfStock' : product.inStock === true ? 'InStock' : undefined,
    indexable:
      !isStoreClosedForSubscription(store.subscriptionStatus) &&
      Boolean(product.name.trim() && product.name !== 'Item' && (price || product.description || product.imageUrl)),
  })
}

function httpImage(value: string | undefined) {
  if (!value) return undefined
  if (/^https?:\/\//.test(value)) return value
  const painted = value.match(/url\("?(https?:\/\/[^")]+)"?\)/)
  return painted?.[1]
}
