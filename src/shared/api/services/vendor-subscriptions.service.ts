import { subscriptionsService } from '@mithra/api-client'
import type { SubscriptionFilterStatus } from '@/modules/vendor/lib/subscription-filters'
import type { VendorSubscriptionPage } from '@/modules/vendor/types/dashboard'
import { demoVendorSubscriptionsPage } from '../fixtures/vendor-dashboard'
import { mapVendorSubscriptionPage } from '../mappers/vendor-dashboard'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'

const PAGE_SIZE = 10

export type VendorSubscriptionQuery = {
  page?: number
  status?: SubscriptionFilterStatus | null
}

/** One server-filtered page of the signed-in vendor's recurring subscriptions. */
export async function listVendorSubscriptions(
  vendorId: string | number,
  query: VendorSubscriptionQuery = {},
): Promise<VendorSubscriptionPage> {
  const page = query.page ?? 0

  if (!isLiveApi()) {
    await demoDelay()
    return mapVendorSubscriptionPage(
      demoVendorSubscriptionsPage(page, PAGE_SIZE, { status: query.status ?? undefined }),
    )
  }

  return mapVendorSubscriptionPage(
    await subscriptionsService.listByVendor(vendorId, {
      page_number: page,
      page_size: PAGE_SIZE,
      ...(query.status ? { status: query.status } : {}),
    }),
  )
}

export const vendorSubscriptionsService = {
  list: listVendorSubscriptions,
}
