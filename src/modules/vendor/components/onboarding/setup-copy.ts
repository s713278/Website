import { createContext, useContext } from 'react'
import type { VendorImageKind } from '@/shared/api'

/** The step copy that depends on who is setting the store up, how they move between steps and how they save. */
export type SetupCopy = {
  chooseCategoriesFirst: string
  chooseProductsFirst: string
  /** A saved product was pressed, which cannot remove it. */
  productSaved: (name: string) => string
  productLimitReached: (limit: number) => string
  sizeLimitReached: string
  storePickup: string
  /** What happens to typed payment details, or `null` to say nothing. */
  paymentDetailsNote: string | null
  /** Draft wording for a chosen UPI QR. */
  upiQrNote: string
  savedUpiQrLoadFailed: string
  /** A saved bank transfer, which setup does not offer but a managed save keeps. A vendor's setup never holds one. */
  paymentKept: (method: string, isDefault: boolean) => string
  taglineInUse: (tagline: string) => string
  logoFit: string
  savedImageLoadFailed: (kind: VendorImageKind) => string
  /** Words a refused image choice for whoever is setting the store up. */
  imageProblem: (message: string) => string
  /** The action that saves Store details. */
  saveStoreDetails: (savesInPlace: boolean) => string
}

const VENDOR_COPY: SetupCopy = {
  chooseCategoriesFirst: 'Return to Step 4 to select at least one category.',
  chooseProductsFirst: 'Return to Step 5 to build your starting catalog.',
  productSaved: (name) => `${name} is saved. Set inactive in the next step.`,
  productLimitReached: (limit) => `You've reached your plan's limit of ${limit} products, counting those already saved to your store.`,
  sizeLimitReached: 'You’ve reached your plan’s limit, counting sizes already saved to your store.',
  storePickup: 'Customers collect from your store.',
  paymentDetailsNote: 'Payment details stay only in this tab during prototype mode.',
  upiQrNote: 'The chosen QR is a draft in this tab until Continue or Save payments. Customers will scan the saved QR at checkout. MithraDirect does not collect the payment.',
  savedUpiQrLoadFailed: 'Could not load your saved QR. You can still edit the UPI ID.',
  paymentKept: (method, isDefault) => `Your ${method} is kept${isDefault ? ' as your default' : ''} and can’t be changed here.`,
  taglineInUse: (tagline) => `“${tagline}” is your tagline`,
  logoFit: 'Your whole logo fits inside the square.',
  savedImageLoadFailed: (kind) => `Could not load your saved ${kind}. You can continue without its preview.`,
  imageProblem: (message) => message,
  saveStoreDetails: (savesInPlace) => savesInPlace ? 'Save changes' : 'Continue',
}

/** A vendor's own setup unless a host provides its own wording. */
export const SetupCopyContext = createContext<SetupCopy>(VENDOR_COPY)

export function useSetupCopy(): SetupCopy {
  return useContext(SetupCopyContext)
}
