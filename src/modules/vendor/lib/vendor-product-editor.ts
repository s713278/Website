import type { ProductDetailsSource, ProductEditorCopy } from '@/modules/vendor/components/ProductDetailsEditor'
import { vendorImagesService, vendorProductsService } from '@/shared/api'

/** The product editor's words on the vendor side: an edit changes this shop only. */
export const VENDOR_PRODUCT_EDITOR_COPY: ProductEditorCopy = {
  photoAlt: (productName) => `Your photo of ${productName}`,
  photoEmptyTitle: 'Add your own photo',
  photoEmptyNote: 'Until then, customers see the catalog photo, if there is one.',
  photoCropNote: 'Your shop trims photo edges, so keep the product in the middle. ',
  descriptionHint: 'Say what makes yours worth buying: freshness, source, how it is packed.',
  descriptionPlaceholder: 'e.g. Fresh stock every week, cleaned and packed in our shop.',
  descriptionFilledNote: 'Clear the box to show the catalog description instead.',
  descriptionEmptyNote: 'Left empty, your shop shows the catalog description.',
  featuresHint: 'Short facts, such as Brand: Nandini. Remove every feature to show the catalog features instead.',
}

/** The product editor's calls on the vendor side: one vendor's own vendor products. */
export function vendorProductDetailsSource(vendorId: string): ProductDetailsSource {
  return {
    readDetails: (productId, config) => vendorProductsService.getProductDetails(vendorId, productId, config),
    readPhoto: (productId, config) => vendorImagesService.getProductImage(vendorId, productId, config),
    uploadPhoto: (productId, file) => vendorImagesService.uploadProductImage(vendorId, productId, file),
    saveDetails: (productId, changes) => vendorProductsService.updateProductDetails(vendorId, productId, changes),
  }
}
