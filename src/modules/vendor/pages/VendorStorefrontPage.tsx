import { useContext } from 'react'
import { Link } from 'react-router-dom'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { ManagedStoreStateNotice } from '@/modules/vendor/components/ManagedStoreStateNotice'
import { StoreSharePanels } from '@/modules/vendor/components/StoreSharePanels'
import { StorefrontPreview } from '@/modules/vendor/components/onboarding/StorefrontPreview'
import { ManagedShellNoticeContext, useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { useOnboardingStore } from '@/modules/vendor/store/onboarding-store'
import type { StoreState } from '@/modules/vendor/types/dashboard'
import { Button, EmptyState } from '@/shared/components'

function managedShareMessage(storeState: StoreState): string {
  switch (storeState) {
    case 'SUSPENDED':
      return 'This store is suspended, so its public link and QR code are unavailable.'
    case 'REJECTED':
      return 'This store was not approved. The public link and QR code appear here once it is open.'
    case 'SETTING_UP':
      return 'This store has not finished setup yet. The public link and QR code appear here once it is open.'
    case 'UNDER_REVIEW':
      return 'This store is awaiting approval. The public link and QR code appear here once it is open.'
    case 'OPEN':
      return 'This store does not have a public link and QR code yet.'
  }
}

function ManagedUnpublishedStorefront({ storeState }: { storeState: StoreState }) {
  const shellShowsStateNotice = useContext(ManagedShellNoticeContext)

  return (
    <div className="grid gap-4">
      {storeState !== 'OPEN' && !shellShowsStateNotice ? (
        <ManagedStoreStateNotice state={storeState} />
      ) : null}
      <DashboardPanel title={storeState === 'OPEN' ? 'Store link unavailable' : 'This store is not public yet'}>
        <p className="max-w-[68ch] text-sm text-[var(--md-muted)]">
          {managedShareMessage(storeState)}
        </p>
      </DashboardPanel>
    </div>
  )
}

function VendorUnpublishedStorefront({
  storeState,
  vendorId,
}: {
  storeState: StoreState
  vendorId: string
}) {
  const draft = useOnboardingStore((s) => s.draft)
  const draftOwnerId = useOnboardingStore((s) => s.draftOwnerId)
  const draftBelongsHere = draftOwnerId != null && draftOwnerId === vendorId

  return (
    <div className="grid gap-4">
      <DashboardPanel title="Your store is not public yet">
        <p className="max-w-[68ch] text-sm text-[var(--md-muted)]">
          {storeState === 'SETTING_UP'
            ? 'Finish setup and send your store for review. Once it is accepted, customers can find it and this screen gives you the link and the QR code to share.'
            : 'Your store still has to be accepted before customers can find it. The link and the QR code appear here as soon as it is.'}
        </p>
        {storeState === 'SETTING_UP' ? (
          <div className="mt-4">
            <Link to="/onboarding">
              <Button size="sm" className="rounded-full">
                Continue setup
              </Button>
            </Link>
          </div>
        ) : null}
      </DashboardPanel>

      {draftBelongsHere ? (
        <DashboardPanel title="Your draft, on this device">
          <p className="mb-3.5 max-w-[68ch] text-sm text-[var(--md-muted)]">
            This is the draft saved in <strong>this browser</strong>. It is not your published
            store, and it will not appear on another device.
          </p>
          {/*
            Logo and banner are object URLs held only while the wizard is open, so a
            dashboard visit has neither. The preview falls back to its initials block,
            which is honest about what this browser actually still holds.
          */}
          <StorefrontPreview draft={draft} logoUrl={null} bannerUrl={null} />
        </DashboardPanel>
      ) : (
        <EmptyState
          title="No preview on this device"
          description="Your store's branding is saved to your account, but there is no read for it until the store is live — so a preview is only available in the browser where you set it up."
        />
      )}
    </div>
  )
}

/**
 * The vendor's own store: the link customers open, and the code they scan.
 *
 * Two sources, because there is only one public storefront read and it `404`s until the
 * store goes live — the vendor who most wants a preview is exactly the one who cannot have
 * the real one:
 *
 * - **Open:** the live link, the QR for it, and the two ways to put it in front of someone.
 * - **Before that:** in vendor mode, the draft held in this browser, clearly labelled as such;
 *   in managed mode, a non-blocking state notice without vendor-only setup actions or local drafts.
 */
export function VendorStorefrontPage() {
  const { mode, storeState, context } = useVendorAccount()

  const identifier = context.storeIdentifier
  const isOpen = storeState === 'OPEN'

  if (isOpen && identifier) {
    return (
      <StoreSharePanels
        identifier={identifier}
        storeName={context.businessName ?? (mode === 'managed' ? 'this store' : 'your shop')}
      />
    )
  }

  if (mode === 'managed') {
    return <ManagedUnpublishedStorefront storeState={storeState} />
  }

  return <VendorUnpublishedStorefront storeState={storeState} vendorId={context.vendorId} />
}
