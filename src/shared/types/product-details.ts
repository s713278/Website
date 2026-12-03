/** One labelled fact about a product, such as Brand: Nandini. */
export type ProductFeature = { label: string; detail: string }

/** A product's description and features, as its details read returns them. */
export type ProductDetails = { description: string; features: ProductFeature[] }

/** Only the parts to send; an omitted part is left unchanged on the server. */
export type ProductDetailsChanges = { description?: string; features?: ProductFeature[] }
