import { useMemo } from 'react'
import { savedCatalog, type CatalogLists } from '../lib/onboarding-saved-catalog'
import { useContextOnboardingStore } from '../store/onboarding-store-context'

/** The saved catalog (`savedCatalog`), recomputed only when what it reads changes. */
export function useSavedCatalog(): CatalogLists {
  const draft = useContextOnboardingStore((state) => state.draft)
  const editedSteps = useContextOnboardingStore((state) => state.editedSteps)
  const fieldEdits = useContextOnboardingStore((state) => state.fieldEdits)
  const savedBaselines = useContextOnboardingStore((state) => state.savedBaselines)
  const accountCatalog = useContextOnboardingStore((state) => state.accountCatalog)
  return useMemo(
    () => savedCatalog({ draft, editedSteps, fieldEdits, savedBaselines, accountCatalog }),
    [draft, editedSteps, fieldEdits, savedBaselines, accountCatalog],
  )
}
