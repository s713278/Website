import type { SetupCopy } from '@/modules/vendor/components/onboarding/setup-copy'

/** Setup's shared checks speak to a vendor about their own plan, store and images. */
export function administratorMessage(message: string): string {
  return message
    .replace(/^Your plan/, 'This store’s plan')
    .replace('to your store', 'to this store')
    .replace('Your previous image', 'This store’s previous image')
}

/** Setup's shared steps, worded for an administrator, who sees sections instead of step numbers. */
export const ADMINISTRATOR_COPY: SetupCopy = {
  chooseCategoriesFirst: 'Save at least one category in Categories, then choose its products here.',
  chooseProductsFirst: 'Save at least one product in Products, then set its sizes here.',
  productSaved: (name) => `${name} is saved and can’t be removed here.`,
  productLimitReached: (limit) => `This store has reached its plan’s limit of ${limit} products, counting those already saved.`,
  sizeLimitReached: 'This store has reached its plan’s limit, counting sizes already saved.',
  storePickup: 'Customers collect from this store.',
  paymentDetailsNote: null,
  upiQrNote: 'The chosen QR stays a draft until Save payments. Customers will scan the saved QR at checkout. MithraDirect does not collect the payment.',
  savedUpiQrLoadFailed: 'Could not load this store’s saved QR. You can still edit the UPI ID.',
  paymentKept: (method, isDefault) => `This store’s ${method} is kept${isDefault ? ' as its default' : ''} and can’t be changed here.`,
  taglineInUse: (tagline) => `“${tagline}” is this store’s tagline`,
  logoFit: 'The whole logo fits inside the square.',
  savedImageLoadFailed: (kind) => `Could not load this store’s saved ${kind}. You can continue without its preview.`,
  imageProblem: administratorMessage,
  saveStoreDetails: () => 'Save store details',
}
