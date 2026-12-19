import { createContext, useContext } from 'react'

/** The step copy that depends on who is setting the store up and how they move between steps. */
export type SetupCopy = {
  chooseCategoriesFirst: string
  chooseProductsFirst: string
  /** A saved product was pressed, which cannot remove it. */
  productSaved: (name: string) => string
  productLimitReached: (limit: number) => string
  sizeLimitReached: string
}

const VENDOR_COPY: SetupCopy = {
  chooseCategoriesFirst: 'Return to Step 4 to select at least one category.',
  chooseProductsFirst: 'Return to Step 5 to build your starting catalog.',
  productSaved: (name) => `${name} is saved. Set inactive in the next step.`,
  productLimitReached: (limit) => `You've reached your plan's limit of ${limit} products, counting those already saved to your store.`,
  sizeLimitReached: 'You’ve reached your plan’s limit, counting sizes already saved to your store.',
}

/** A vendor's own setup unless a host provides its own wording. */
export const SetupCopyContext = createContext<SetupCopy>(VENDOR_COPY)

export function useSetupCopy(): SetupCopy {
  return useContext(SetupCopyContext)
}
