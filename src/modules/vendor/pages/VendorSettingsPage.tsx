import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { StoreImagesPanel } from '@/modules/vendor/components/StoreImagesPanel'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { useStartedLiveBilling } from '@/modules/vendor/store/live-billing'
import type { VendorStoreProfile } from '@/modules/vendor/types/dashboard'
import { getErrorMessage, liveBillingService, mapLivePlanName, usesLiveBilling, vendorService } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button, LoadError, Skeleton, Spinner } from '@/shared/components'

/**
 * One detail, as term and value.
 *
 * A fixed 8rem term column, from `design-reference/dashboard.css` — `.dash-settings`.
 * Spread across the full width of the console with `justify-between`, "Store name" and
 * "My Store" end up a canyon apart and the eye has to travel the whole line to pair them.
 * The pair reads at a glance when every value starts on the same vertical.
 *
 * Below `sm` the two stack, because 8rem of term beside a wrapping address is neither.
 */
function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid gap-0.5 border-b border-[var(--vc-rule)] pb-2.5 last:border-0 last:pb-0 sm:grid-cols-[8rem_1fr] sm:gap-2">
      <dt className="vc-label sm:pt-0.5">{label}</dt>
      <dd className="vc-num min-w-0 text-sm font-semibold">{value ?? 'Not set'}</dd>
    </div>
  )
}

/** The store panel's one control. It needs no data, so it is there while the details load. */
function EditSetupLink() {
  const { mode, basePath, storeState } = useVendorAccount()
  const managed = mode === 'managed'
  // Store details is locked until the store is open, so any other store starts at Delivery.
  const section = storeState === 'OPEN' ? 'store-details' : 'delivery'
  return (
    <Link to={managed ? `${basePath}/setup?section=${section}` : '/onboarding'}>
      <Button size="sm" variant="outline" className="rounded-full">
        {managed ? 'Edit store setup' : 'Edit setup'}
      </Button>
    </Link>
  )
}

/**
 * Store details, read-only.
 *
 * Read-only because the editor is not built yet, **not** because the backend refuses.
 * `PUT /v1/vendors/{id}` was verified working on both a gone-live and a never-submitted
 * store, for the business name, contact fields and the structured address.
 *
 * When it does get built, two measured behaviors constrain it: the write is a partial merge
 * that silently ignores `null`, so no field can be cleared, and `assign_categories` need
 * not be echoed despite being declared required.
 *
 * Until then the panel's one control sends the vendor to the wizard that *can* change these
 * — the same "Edit setup" the shared design puts here — and an administrator to Store setup.
 */
function StoreSettings({
  profile,
  planName,
  managed,
}: {
  profile: VendorStoreProfile
  planName: ReactNode
  managed: boolean
}) {
  return (
    <DashboardPanel title="Store settings" action={<EditSetupLink />}>
      <dl className="grid gap-2.5">
        <Row label="Store name" value={profile.businessName} />
        <Row label="What you sell" value={profile.businessType} />
        <Row label="Description" value={profile.description} />
        <Row label="Owner" value={profile.ownerName} />
        <Row label="Contact" value={profile.contactPerson} />
        <Row label="Phone" value={profile.contactNumber} />
        <Row label="Email" value={profile.email} />
        <Row label="Address" value={profile.address} />
        <Row label="Plan" value={planName} />
      </dl>
      {/*
        The previous copy told vendors the backend had no working update and to contact
        support. It does have one. Say only what is true: editing is not built here yet.
      */}
      {!managed ? (
        <p className="mt-4 text-xs text-[var(--md-muted)]">
          Changes made in setup show up here. Editing them on this screen is coming.
        </p>
      ) : null}
    </DashboardPanel>
  )
}

/** `StoreSettings` while its details load: the same frame, one placeholder pair per `Row`. */
function StoreSettingsSkeleton({ managed }: { managed: boolean }) {
  const label = managed ? 'Loading store details' : 'Loading your details'
  return (
    <DashboardPanel title="Store settings" action={<EditSetupLink />}>
      <span role="status" aria-label={label} className="sr-only">
        {label}
      </span>
      <div className="grid gap-2.5">
        {Array.from({ length: 9 }, (_, i) => (
          <div
            key={i}
            className="grid gap-0.5 border-b border-[var(--vc-rule)] pb-2.5 last:border-0 last:pb-0 sm:grid-cols-[8rem_1fr] sm:gap-2"
          >
            <Skeleton className="h-[0.84rem] w-20 sm:mt-0.5" />
            <Skeleton className="h-5 w-40 max-w-full" />
          </div>
        ))}
      </div>
      {!managed ? <Skeleton className="mt-4 h-4 w-72 max-w-full" /> : null}
    </DashboardPanel>
  )
}

/**
 * The live API's plan name, from the subscription read the console chrome shares: the vendor
 * context no longer carries the plan. "Not set" only once the read has landed without one.
 */
function LivePlanName() {
  const { vendorId } = useVendorAccount()
  const { view, planName, error } = useStartedLiveBilling(vendorId)
  if (planName) return planName
  return view || error ? 'Not set' : <Spinner label="Loading plan name" className="align-middle" />
}

/**
 * Read-only plan name for an administrator-managed store.
 *
 * Reads `liveBillingService.readSubscription` directly with an effect-local abort signal
 * instead of the shared vendor billing store (`useStartedLiveBilling`), so it never checks
 * `auth-store.user.vendorId` or overwrites a dual-role administrator's own vendor billing cache.
 * Any failure (including 403 or unavailable billing) degrades quietly to `Not set`.
 */
function ManagedPlanName({ vendorId }: { vendorId: string }) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; name: string | null }>({
    status: 'loading',
  })

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setState({ status: 'loading' })

    void liveBillingService
      .readSubscription(vendorId, { signal: controller.signal })
      .then((read) => {
        if (!cancelled) setState({ status: 'ready', name: mapLivePlanName(read) })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'ready', name: null })
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [vendorId])

  if (state.status === 'loading') {
    return <Spinner label="Loading plan name" className="align-middle" />
  }
  return state.name ?? 'Not set'
}

/**
 * Who is signed in, and the way out.
 *
 * In the vendor console, Sign out lives here rather than in a header menu, following the shared
 * design. That trades one tap for a screen that can say what signing out actually does — which
 * matters on a shared counter device, where the vendor's real question is whether their catalog
 * goes with them.
 */
function AccountPanel() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  // `role` is the wire enum, which is lower case. It is a label here, not a value.
  const role = user?.role ? user.role[0].toUpperCase() + user.role.slice(1) : null

  return (
    <DashboardPanel
      title="Account"
      action={
        <span className="rounded-full border border-[var(--vc-tint-line)] bg-[var(--vc-tint)] px-2.5 py-0.5 text-[0.7rem] font-bold tracking-wide uppercase text-[var(--vc-tint-ink)]">
          {role ?? 'Signed in'}
        </span>
      }
    >
      <dl className="grid gap-2.5">
        <Row label="Signed in" value={user?.phone ?? user?.email ?? user?.name ?? 'Not set'} />
        <Row label="Role" value={role ?? 'Not set'} />
      </dl>

      <p className="mt-4 max-w-[68ch] text-xs text-[var(--md-muted)]">
        Logging out ends this session on this device only. Your store and catalog stay exactly
        as they are.
      </p>

      <Button
        variant="outline"
        className="mt-3.5 w-full max-w-64 rounded-full border-red-200 text-[var(--md-danger)] hover:border-red-400 hover:bg-red-50 hover:text-red-800"
        onClick={() => void logout()}
      >
        Sign out
      </Button>
    </DashboardPanel>
  )
}

export function VendorSettingsPage() {
  const { vendorId, mode, plan } = useVendorAccount()
  const managed = mode === 'managed'
  const [profile, setProfile] = useState<VendorStoreProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    setProfile(null)
    setLoading(true)
    setError('')

    void vendorService
      .getStoreProfile(vendorId)
      .then((data) => {
        if (!cancelled) setProfile(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            getErrorMessage(
              err,
              managed ? 'Could not load store details' : 'Could not load your store details',
            ),
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [vendorId, managed, reloadToken])

  return (
    <div className="grid gap-4">
      {error ? <LoadError message={error} onRetry={() => setReloadToken((token) => token + 1)} /> : null}
      {loading ? <StoreSettingsSkeleton managed={managed} /> : null}

      {!loading && profile ? (
        <StoreSettings
          profile={profile}
          managed={managed}
          planName={
            usesLiveBilling()
              ? managed
                ? <ManagedPlanName vendorId={vendorId} />
                : <LivePlanName />
              : plan.name ?? plan.code ?? 'Not set'
          }
        />
      ) : null}

      {/* An administrator changes a managed store's logo and banner in Store setup. */}
      {!managed ? <StoreImagesPanel vendorId={vendorId} /> : null}

      {/*
        Rendered whatever happens to the store read in vendor mode. A vendor who cannot load
        their details must still be able to sign out — that is often exactly why they came here.
        Hidden in managed mode so administrator session controls stay on admin chrome.
      */}
      {!managed ? <AccountPanel /> : null}
    </div>
  )
}
