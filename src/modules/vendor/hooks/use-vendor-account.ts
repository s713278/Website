import { createContext, useContext } from 'react'
import type { VendorContext } from '@/shared/api'
import type { StoreState, VendorPlan } from '@/modules/vendor/types/dashboard'

export type VendorWorkspaceMode = 'vendor' | 'managed'

/**
 * The vendor's account, read once for the whole dashboard.
 *
 * Every surface needs store state, plan limits and the business name. Reading the context
 * per page meant the same request three times over a single visit, on top of the read
 * login already performed.
 */
export type VendorAccount = {
  vendorId: string
  mode: VendorWorkspaceMode
  basePath: string
  context: VendorContext
  storeState: StoreState
  plan: VendorPlan
  contextStale: boolean
  /** Bypass the retained context after billing or another account change. */
  refreshContext: () => Promise<VendorContext>
  /** Re-read the account after something that changes it. */
  reload: () => void
}

export const VendorAccountContext = createContext<VendorAccount | null>(null)

/**
 * True inside `ManagedStoreShell`, which renders the non-blocking store-state notice in its
 * banner slot across every tab so individual pages do not duplicate it.
 */
export const ManagedShellNoticeContext = createContext(false)

export function useVendorAccount(): VendorAccount {
  const account = useContext(VendorAccountContext)
  if (!account) {
    throw new Error('useVendorAccount must be used inside the vendor dashboard shell')
  }
  return account
}
