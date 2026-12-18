import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AdminChromeFrame } from '@/modules/admin/components/AdminShell'
import { UnsavedChangesGuardProvider } from '@/modules/admin/components/UnsavedChangesGuardProvider'
import { useUnsavedChangesGuard } from '@/modules/admin/hooks/use-unsaved-changes-guard'
import {
  readAdminVendorsListState,
  type AdminVendorsListState,
} from '@/modules/admin/lib/vendor-list'
import { ManagedStoreStateNotice } from '@/modules/vendor/components/ManagedStoreStateNotice'
import {
  VendorAccountProvider,
  type VendorAccountErrorContext,
} from '@/modules/vendor/components/VendorAccountProvider'
import { ManagedShellNoticeContext, useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { buildVendorNav, vendorPageTitle } from '@/modules/vendor/lib/vendor-shell-nav'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { Button, DashboardShell, LoadError } from '@/shared/components'

const VALID_MANAGED_VENDOR_ID = /^[1-9]\d*$/

function isValidManagedVendorId(value: string | undefined): value is string {
  return Boolean(value && VALID_MANAGED_VENDOR_ID.test(value) && Number.isSafeInteger(Number(value)))
}

function ManagedStoreBanner({
  storeName,
  backState,
}: {
  storeName: string
  backState?: { vendorsList: AdminVendorsListState }
}) {
  const { guardLink } = useUnsavedChangesGuard()
  return (
    <div
      role="status"
      aria-label="Managed store"
      className="mx-[var(--vc-gutter)] mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--vc-radius)] border border-amber-300 bg-amber-50/80 px-4 py-3 text-sm text-[var(--badge-warning-fg)] dark:border-amber-800 dark:bg-amber-950/30"
    >
      <p className="min-w-0 flex-1 basis-56">
        <strong className="font-semibold">{storeName}</strong> · Editing this store
      </p>
      <Link
        to="/admin/vendors"
        state={backState}
        onClick={guardLink}
        className="rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-[var(--badge-warning-fg)] transition hover:bg-amber-50 dark:border-amber-700 dark:bg-amber-950/60"
      >
        Back to all stores
      </Link>
    </div>
  )
}

function ManagedRailFoot({ storeName }: { storeName: string }) {
  const { context, storeState } = useVendorAccount()
  const { guardLink } = useUnsavedChangesGuard()
  const identifier = context.storeIdentifier
  const isOpen = storeState === 'OPEN'

  return (
    <div className="mt-auto grid gap-2.5 border-t border-[var(--vc-edge)] px-2 pt-3">
      <p className="text-xs leading-relaxed text-[var(--md-muted)]">
        Editing {storeName}. Plan stays on the vendor&apos;s own sign-in.
      </p>

      {isOpen && identifier ? (
        <Link to={`/stores/${identifier}`} onClick={guardLink}>
          <Button variant="outline" size="sm" fullWidth className="rounded-full">
            View storefront
          </Button>
        </Link>
      ) : null}
    </div>
  )
}

function ManagedStoreErrorChrome({
  title,
  description,
  backState,
  onRetry,
}: {
  title: string
  description: string
  backState?: { vendorsList: AdminVendorsListState }
  onRetry?: () => void
}) {
  const backLink = (
    <Link to="/admin/vendors" state={backState}>
      <Button variant="outline" size="sm" className="rounded-full">
        Back to all stores
      </Button>
    </Link>
  )

  return (
    <AdminChromeFrame title="Vendors">
      <DashboardPanel title={title} className="max-w-[68ch]">
        {onRetry ? (
          <LoadError message={description} onRetry={onRetry}>
            {backLink}
          </LoadError>
        ) : (
          <div role="alert" className="grid gap-4">
            <p className="-mt-1 text-sm text-[var(--md-muted)]">{description}</p>
            <div className="flex flex-wrap items-center gap-2.5">{backLink}</div>
          </div>
        )}
      </DashboardPanel>
    </AdminChromeFrame>
  )
}

function managedErrorCopy(ctx: VendorAccountErrorContext): {
  title: string
  description: string
  retryable: boolean
} {
  if (ctx.status === 403) {
    return {
      title: 'Access denied',
      description: 'Your account does not have permission to open this store.',
      retryable: false,
    }
  }
  if (ctx.status === 404) {
    return {
      title: 'Store not found',
      description: 'We could not find a store with this ID.',
      retryable: false,
    }
  }
  return {
    title: 'Could not load this store',
    description: ctx.error || 'Something went wrong while loading this store. Please try again.',
    retryable: true,
  }
}

/**
 * The managed-store dashboard chrome: shared vendor navigation (minus Plan) wrapped in admin
 * identity chrome with the amber editing bar and non-blocking store-state notice.
 */
function ManagedStoreChrome({
  backState,
}: {
  backState?: { vendorsList: AdminVendorsListState }
}) {
  const { context, storeState, basePath } = useVendorAccount()
  const { guardLink } = useUnsavedChangesGuard()
  const { pathname } = useLocation()
  const storeName = context.businessName ?? 'Managed store'
  const nav = useMemo(() => buildVendorNav(basePath, 'managed'), [basePath])
  const mobileNav = useMemo(() => nav.slice(0, 4), [nav])

  return (
    <ManagedShellNoticeContext.Provider value={true}>
      <DashboardShell
        audience="Admin"
        nav={nav}
        mobileNav={mobileNav}
        title={vendorPageTitle(pathname, basePath)}
        subtitle={storeName}
        onLinkClick={guardLink}
        railFoot={<ManagedRailFoot storeName={storeName} />}
        banners={
          <>
            <ManagedStoreBanner storeName={storeName} backState={backState} />
            {storeState !== 'OPEN' ? (
              <ManagedStoreStateNotice
                state={storeState}
                className="mx-[var(--vc-gutter)] mt-3"
              />
            ) : null}
          </>
        }
      />
    </ManagedShellNoticeContext.Provider>
  )
}

/**
 * Administrator-managed store shell at `/admin/stores/:vendorId/*`.
 *
 * Scopes the shared vendor workspace strictly to the URL `:vendorId` without mutating
 * `auth-store`, the active `admin` role, or any vendor-owned session cache.
 */
export function ManagedStoreShell() {
  const { vendorId } = useParams<{ vendorId: string }>()
  const location = useLocation()
  const [vendorsList, setVendorsList] = useState<AdminVendorsListState | null>(() =>
    readAdminVendorsListState(location.state),
  )

  useEffect(() => {
    const incoming = readAdminVendorsListState(location.state)
    if (incoming) setVendorsList(incoming)
  }, [location.state])

  const backState = useMemo(
    () => (vendorsList ? { vendorsList } : undefined),
    [vendorsList],
  )

  if (!isValidManagedVendorId(vendorId)) {
    return (
      <ManagedStoreErrorChrome
        title="Invalid store ID"
        description="This link does not point to a valid store."
        backState={backState}
      />
    )
  }

  return (
    <VendorAccountProvider
      vendorId={vendorId}
      mode="managed"
      basePath={`/admin/stores/${vendorId}`}
      renderError={(ctx) => {
        const copy = managedErrorCopy(ctx)
        return (
          <ManagedStoreErrorChrome
            title={copy.title}
            description={copy.description}
            backState={backState}
            onRetry={copy.retryable ? ctx.reload : undefined}
          />
        )
      }}
    >
      <UnsavedChangesGuardProvider>
        <ManagedStoreChrome backState={backState} />
      </UnsavedChangesGuardProvider>
    </VendorAccountProvider>
  )
}

