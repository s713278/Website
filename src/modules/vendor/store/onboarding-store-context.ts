import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import { useOnboardingStore, type OnboardingStore, type OnboardingStoreApi } from './onboarding-store'

/**
 * The setup store the catalog, delivery, payment and Store details steps read and write. Without
 * a provider it is the vendor's own setup; a host that edits another store provides a `memory` one.
 */
export const OnboardingStoreContext = createContext<OnboardingStoreApi>(useOnboardingStore)

/** The store itself, for reading the latest state outside render. */
export function useOnboardingStoreApi(): OnboardingStoreApi {
  return useContext(OnboardingStoreContext)
}

/** Subscribe to the setup store in context, as `useOnboardingStore` does to the shared one. */
export function useContextOnboardingStore<T>(selector: (state: OnboardingStore) => T): T {
  return useStore(useOnboardingStoreApi(), selector)
}
