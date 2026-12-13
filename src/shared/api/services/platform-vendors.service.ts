import { vendorsService } from '@mithra/api-client'
import { DEMO_PLATFORM_VENDORS, type PlatformVendorWire } from '../fixtures/platform-vendors'
import { mapPlatformTotal, type PlatformPage } from '../mappers/platform-catalog'
import {
  classifyPlatformVendorBillingState,
  derivePlatformVendorStoreState,
  mapPlatformVendorPage,
  type PlatformVendorRow,
} from '../mappers/platform-vendors'
import { isLiveApi } from '../mode'
import type { RequestOptions } from '../types'
import { demoDelay } from './demo-delay'
import { demoPage } from './platform-request'

export type PlatformVendorQuery = {
  /** Zero-based. */
  page: number
  pageSize: number
  /** Business name, owner name, phone number or vendor id. */
  searchKey?: string
  /** Optional store state filter. Demo only: the Live contract has no such query parameter. */
  status?: string
  /** Optional billing state filter. Demo only: the Live contract has no such query parameter. */
  subscriptionStatus?: string
}

function matchesDemoStatus(vendor: PlatformVendorWire, statusFilter: string | undefined): boolean {
  if (!statusFilter) return true
  const target = statusFilter.toUpperCase()
  const storeState = derivePlatformVendorStoreState({
    vendorStatus: vendor.status,
    approvalStatus: vendor.approval_status,
  })
  return storeState === target || vendor.status.toUpperCase() === target
}

function matchesDemoBilling(vendor: PlatformVendorWire, billingFilter: string | undefined): boolean {
  if (!billingFilter) return true
  const target = billingFilter.toUpperCase()
  const raw = vendor.subscription_status?.toUpperCase() ?? null
  if (raw === target) return true
  const targetBucket = classifyPlatformVendorBillingState(target)
  const vendorBucket = classifyPlatformVendorBillingState(vendor.subscription_status)
  return targetBucket !== null && vendorBucket === targetBucket
}

/** The demo's stand-in for backend search & filtering: name/owner/phone/id, store state, billing state. */
function demoMatches(query: { searchKey?: string; status?: string; subscriptionStatus?: string }) {
  const key = query.searchKey?.toLowerCase()
  const keyDigits = key ? key.replace(/\D/g, '') : ''
  return DEMO_PLATFORM_VENDORS.filter((vendor) => {
    if (key) {
      const textHit = vendor.business_name.toLowerCase().includes(key)
        || vendor.owner_name.toLowerCase().includes(key)
        || vendor.contact_number.includes(key)
        || (keyDigits.length >= 3 && vendor.contact_number.includes(keyDigits))
        || String(vendor.vendor_id) === key
      if (!textHit) return false
    }
    if (!matchesDemoStatus(vendor, query.status)) return false
    if (!matchesDemoBilling(vendor, query.subscriptionStatus)) return false
    return true
  })
}

async function read(query: PlatformVendorQuery, config: RequestOptions): Promise<unknown> {
  const searchKey = query.searchKey?.trim() || undefined
  const status = query.status?.trim() || undefined
  const subscriptionStatus = query.subscriptionStatus?.trim() || undefined
  if (!isLiveApi()) {
    await demoDelay()
    return demoPage(demoMatches({ searchKey, status, subscriptionStatus }), query)
  }
  // `name_only` defaults to true, which answers names and ids only. The store-state and
  // billing-state filters are not in the contract (docs/API_GAPS.md), so they are never sent.
  return vendorsService.list({
    pageNumber: query.page,
    pageSize: query.pageSize,
    name_only: false,
    ...(searchKey ? { search_key: searchKey } : {}),
  }, config)
}

/** One page of every vendor on the platform, as GET /v1/vendors/ answers it. */
async function list(query: PlatformVendorQuery, config: RequestOptions = {}): Promise<PlatformPage<PlatformVendorRow>> {
  return mapPlatformVendorPage(await read(query, config), { page: query.page, pageSize: query.pageSize })
}

/** How many vendors the platform has (the list's total), or `null` when the response omits it. */
async function getTotal(config: RequestOptions = {}): Promise<number | null> {
  return mapPlatformTotal(await read({ page: 0, pageSize: 1 }, config))
}

/**
 * Whether the list can filter by store state and billing state. Only Demo can: the Live
 * `GET /v1/vendors/` has no such query parameters yet, so offering the filters there would
 * be controls that silently do nothing.
 */
function supportsStateFilters(): boolean {
  return !isLiveApi()
}

export const platformVendorsService = { list, getTotal, supportsStateFilters }
