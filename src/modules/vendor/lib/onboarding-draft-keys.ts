/**
 * Storage keys for the vendor onboarding browser draft, and the one operation that
 * needs them without the rest of the persistence layer.
 *
 * Kept as a leaf module so app-level wiring (sign-out cleanup) does not pull the
 * draft validators into the initial bundle for every visitor.
 */
export const ONBOARDING_DRAFT_STORAGE_KEY = 'md-vendor-onboarding-draft-v3'

/**
 * Superseded keys, removed rather than migrated: an earlier draft shape that held no owner, so
 * a draft under it cannot be attributed to a vendor, and the record of a locked business type.
 */
export const LEGACY_DRAFT_STORAGE_KEYS = [
  'md-vendor-onboarding-draft-v2',
  'md-vendor-onboarding-saved-type-v1',
] as const

/** Delete what superseded keys still hold. Runs at startup rather than from a read. */
export function purgeLegacyOnboardingDrafts(): void {
  if (typeof window === 'undefined') return
  try {
    for (const key of LEGACY_DRAFT_STORAGE_KEYS) window.localStorage.removeItem(key)
  } catch {
    /* a browser that refuses storage has nothing to purge */
  }
}

/** Remove this browser's onboarding draft, including anything under a superseded key. */
export function clearOnboardingDraft(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ONBOARDING_DRAFT_STORAGE_KEY)
    for (const key of LEGACY_DRAFT_STORAGE_KEYS) window.localStorage.removeItem(key)
  } catch {
    /* a browser that refuses storage has nothing to clear */
  }
}
