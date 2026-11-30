import type { ProductDetailsSource, ProductEditorCopy } from '@/shared/components/ProductDetailsEditor'
import { platformProductsService, type PlatformProductDetails } from '@/shared/api'

/**
 * The product editor's words on the admin side: an edit sets the catalog default every store
 * inherits, and a store's own photo, description or features stay as they are.
 */
export const ADMIN_PRODUCT_EDITOR_COPY: ProductEditorCopy = {
  photoAlt: (productName) => `Catalog photo of ${productName}`,
  photoEmptyTitle: 'Add the catalog photo',
  photoEmptyNote: 'Every store selling this product shows it, unless the store adds its own.',
  photoCropNote: 'Shops trim photo edges, so keep the product in the middle. ',
  descriptionHint: 'What customers of every store read, until a store writes its own.',
  descriptionPlaceholder: 'e.g. Fresh whole milk from local farms, delivered chilled.',
  descriptionFilledNote: 'Stores without their own description show this one.',
  // The contract's ProductDTO: a blank description defaults to the product name.
  descriptionEmptyNote: 'Left empty, the product name stands in as the description.',
  featuresHint: 'Short facts every store starts with, such as Brand: Nandini. Remove every feature to clear them.',
  overrideNote:
    'You are editing the catalog default. Stores that set their own photo, description or features keep them.',
}

/**
 * The product editor's calls on the admin side: platform products of one platform category,
 * whose id the details read and the save need. The photo upload is keyed by product alone.
 */
export function platformProductDetailsSource(categoryId: number): ProductDetailsSource {
  // The details read carries the photo, so the editor's two reads of one load (same product,
  // same signal) share a single request.
  let shared: { productId: string; signal: AbortSignal; read: Promise<PlatformProductDetails> } | null = null
  const readOnce = (productId: string, config: { signal: AbortSignal }) => {
    if (shared?.productId !== productId || shared.signal !== config.signal) {
      shared = { productId, signal: config.signal, read: platformProductsService.getDetails(categoryId, Number(productId), config) }
    }
    return shared.read
  }
  return {
    readDetails: async (productId, config) => {
      const { description, features } = await readOnce(productId, config)
      return { description, features }
    },
    readPhoto: async (productId, config) => (await readOnce(productId, config)).imageUrl,
    uploadPhoto: (productId, file) => platformProductsService.uploadPhoto(Number(productId), file),
    saveDetails: (productId, changes) => platformProductsService.saveDetails(categoryId, Number(productId), changes),
  }
}
