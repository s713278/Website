import { vendorsService } from '@mithra/api-client'
import { DEMO_PLATFORM_VENDORS } from '../fixtures/platform-vendors'
import { mapPlatformTotal, type PlatformPage } from '../mappers/platform-catalog'
import { mapPlatformVendorPage, type PlatformVendorRow } from '../mappers/platform-vendors'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'
import { demoPage, type PlatformRequestConfig } from './platform-request'

export type PlatformVendorQuery = {
  /** Zero-based. */
  page: number
  pageSize: number
  /** Business name, phone number or vendor id. */
  searchKey?: string
}

/** The demo's stand-in for the backend search: name contains, phone contains, or the exact id. */
function demoMatches(searchKey: string | undefined) {
  if (!searchKey) return DEMO_PLATFORM_VENDORS
  const key = searchKey.toLowerCase()
  return DEMO_PLATFORM_VENDORS.filter((vendor) =>
    vendor.business_name.toLowerCase().includes(key) ||
    vendor.contact_number.includes(key) ||
    String(vendor.vendor_id) === key)
}

async function read(query: PlatformVendorQuery, config: PlatformRequestConfig): Promise<unknown> {
  const searchKey = query.searchKey?.trim() || undefined
  if (!isLiveApi()) {
    await demoDelay()
    return demoPage(demoMatches(searchKey), query)
  }
  // `name_only` defaults to true, which answers names and ids only.
  return vendorsService.list({
    pageNumber: query.page,
    pageSize: query.pageSize,
    name_only: false,
    ...(searchKey ? { search_key: searchKey } : {}),
  }, config)
}

/** One page of every vendor on the platform, as GET /v1/vendors/ answers it. */
async function list(query: PlatformVendorQuery, config: PlatformRequestConfig = {}): Promise<PlatformPage<PlatformVendorRow>> {
  return mapPlatformVendorPage(await read(query, config), { page: query.page, pageSize: query.pageSize })
}

/** How many vendors the platform has (the list's total), or `null` when the response omits it. */
async function getTotal(config: PlatformRequestConfig = {}): Promise<number | null> {
  return mapPlatformTotal(await read({ page: 0, pageSize: 1 }, config))
}

export const platformVendorsService = { list, getTotal }
