import { useCallback, useLayoutEffect, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { MANAGED_SETUP_SECTIONS, type ManagedSetupSection } from '@/modules/admin/lib/managed-setup-sections'
import {
  createManagedSetupSession,
  type ManagedSetupAccount,
  type ManagedSetupSaveOutcome,
} from '@/modules/admin/lib/managed-setup-session'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import type { OnboardingStore } from '@/modules/vendor/store/onboarding-store'
import { getErrorMessage, type VendorImageKind } from '@/shared/api'

type LoadView = { sectionId: string; status: 'loading' | 'ready' } | { sectionId: string; status: 'failed'; error: string }

/** An image uploaded by a save that then failed counts too: the rest of that save is still to be made. */
const unsavedSections = (state: OnboardingStore, { unsentImages }: Pick<ManagedSetupAccount, 'unsentImages'>) =>
  MANAGED_SETUP_SECTIONS.filter((item) => item.isDirty(state) || (item.usesImages && unsentImages.length > 0))

/**
 * Managed Setup for the store in the managed shell: one session per mount, loading each section as
 * it opens. The caller must be keyed by store and administrator.
 */
export function useManagedSetup(section: ManagedSetupSection) {
  const { vendorId, context, refreshContext } = useVendorAccount()
  const [session] = useState(() => createManagedSetupSession(vendorId, refreshContext))
  const [view, setView] = useState<LoadView>({ sectionId: section.id, status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const locked = section.lock(context)
  const onlyImages = locked !== null && Boolean(section.onlyImagesWhileLocked)

  useLayoutEffect(() => {
    session.start()
    return () => session.end()
  }, [session])

  useLayoutEffect(() => session.applyContext(context), [session, context])

  // A layout effect, so a section already read this visit paints without a loader frame.
  useLayoutEffect(() => {
    if (session.open(section)) {
      setView({ sectionId: section.id, status: 'ready' })
      return
    }
    let cancelled = false
    setView({ sectionId: section.id, status: 'loading' })
    session.load(section).then(
      () => {
        if (!cancelled) setView({ sectionId: section.id, status: 'ready' })
      },
      (error: unknown) => {
        if (cancelled) return
        const message = getErrorMessage(error, `Could not load ${section.label.toLowerCase()}.`)
        setView({ sectionId: section.id, status: 'failed', error: message })
      },
    )
    return () => {
      cancelled = true
    }
  }, [session, section, attempt, onlyImages])

  const imageStates = useStore(session.account, (state) => state.images)
  const unsentImages = useStore(session.account, (state) => state.unsentImages)
  const dirtySections = useStore(session.store, useShallow((state) =>
    unsavedSections(state, { unsentImages }).map((item) => item.id)))

  const imageChosen = useStore(session.store, ({ runtime }) => Boolean(runtime.logoFile || runtime.bannerFile))
  const checkoutSaved = useStore(session.account, (state) => state.checkoutSaved)

  const retry = useCallback(() => setAttempt((current) => current + 1), [])

  const retryImage = useCallback((kind: VendorImageKind) => session.retryImage(kind), [session])

  const save = async (): Promise<ManagedSetupSaveOutcome | null> => {
    if (saving) return null
    setSaving(true)
    try {
      return await session.save(section)
    } finally {
      setSaving(false)
    }
  }

  /**
   * Put every section with unsaved edits back to its saved copy, on the way out of the open one.
   * A section whose saved copy is uncertain is read again when it next opens.
   */
  const discardAll = useCallback(() => {
    for (const item of unsavedSections(session.store.getState(), session.account.getState())) session.discard(item)
  }, [session])

  return {
    store: session.store,
    /** Why the section cannot be edited, or `null`. */
    locked,
    /** Locked except for its images, which can still be changed and saved. */
    onlyImages,
    /** Whether an image is chosen and not uploaded yet. */
    imageChosen,
    // The effect above has not seen a newly opened section yet on its first render.
    load: view.sectionId === section.id ? view : { sectionId: section.id, status: 'loading' as const },
    retry,
    imageStates,
    retryImage,
    /** Ids of the sections holding unsaved edits; a starter row nobody filled in is not one. */
    dirtySections,
    /** `false` once a read finds the store has no checkout saved, until one is. */
    checkoutSaved,
    saving,
    save,
    discardAll,
  }
}
