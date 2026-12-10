import { vendorsService } from '@mithra/api-client'
import { DEMO_VENDOR_CUSTOMERS } from '../fixtures/vendor-customers'
import {
  mapVendorCustomerPage,
  type VendorCustomerPage,
} from '../mappers/vendor-customers'
import { isLiveApi } from '../mode'
import type { RequestOptions } from '../types'
import { demoDelay } from './demo-delay'
import { demoPage } from './platform-request'

/** Default page size on the shared Customers screen (matches 5/20 paging). */
const DEFAULT_PAGE_SIZE = 20

export type VendorCustomersQuery = {
  /** Zero-based page index. */
  page?: number
  /** Rows per page (5 or 20; defaults to 20). */
  pageSize?: number
  /** Optional customer mobile number filter. */
  mobile?: string | null
}

/** One page of a store's customers from `GET /v1/vendors/{vendor_id}/customers`. */
export async function listVendorCustomers(
  vendorId: string | number,
  query: VendorCustomersQuery = {},
  config: RequestOptions = {},
): Promise<VendorCustomerPage> {
  const page = query.page ?? 0
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE
  const mobile = query.mobile?.replace(/\D/g, '') || undefined

  if (!isLiveApi()) {
    await demoDelay()
    const matches = mobile
      ? DEMO_VENDOR_CUSTOMERS.filter((customer) => customer.mobile_number.includes(mobile))
      : DEMO_VENDOR_CUSTOMERS
    return mapVendorCustomerPage(demoPage(matches, { page, pageSize }), { page, pageSize })
  }

  const payload = await vendorsService.getCustomers(
    vendorId,
    {
      page_number: page,
      page_size: pageSize,
      ...(mobile ? { mobile } : {}),
    },
    config,
  )
  return mapVendorCustomerPage(payload, { page, pageSize })
}

export const vendorCustomersService = { list: listVendorCustomers }
