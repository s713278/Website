import { vendorsService } from '@mithra/api-client'
import { DEMO_PLATFORM_VENDORS } from '../fixtures/platform-vendors'
import type { PlatformPage } from '../mappers/platform-catalog'
import { mapPlatformVendorPage, mapPlatformVendorTotal, type PlatformVendorRow } from '../mappers/platform-vendors'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'
import type { PlatformRequestConfig } from './platform-products.service'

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

function demoPayload(query: PlatformVendorQuery, searchKey: string | undefined) {
  const matches = demoMatches(searchKey)
  const start = query.page * query.pageSize
  return {
    result: matches.slice(start, start + query.pageSize),
    page_number: query.page,
    page_size: query.pageSize,
    total_elements: matches.length,
    total_pages: Math.max(1, Math.ceil(matches.length / query.pageSize)),
  }
}

async function read(query: PlatformVendorQuery, config: PlatformRequestConfig): Promise<unknown> {
  const searchKey = query.searchKey?.trim() || undefined
  if (!isLiveApi()) {
    await demoDelay()
    return demoPayload(query, searchKey)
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
  return mapPlatformVendorTotal(await read({ page: 0, pageSize: 1 }, config))
}

export const platformVendorsService = { list, getTotal }
