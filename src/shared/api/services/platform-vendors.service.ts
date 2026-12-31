import { ApiError, vendorsService } from '@mithra/api-client'
import { DEMO_PLATFORM_VENDORS, type PlatformVendorWire } from '../fixtures/platform-vendors'
import { mapPlatformTotal, type PlatformPage } from '../mappers/platform-catalog'
import {
  mapPlatformVendorPage,
  type PlatformVendorRow,
} from '../mappers/platform-vendors'
import { mapCreatedVendorProfile, type CreatedVendorProfile } from '../mappers/vendor-profile-create'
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
  /** Optional vendor `status` filter: ACTIVE, INACTIVE or SUSPENDED. */
  status?: string
  /** Optional `subscription_status` filter (wire enum, or NONE for no subscription). */
  subscriptionStatus?: string
}

/**
 * A phone typed or pasted with spaces, hyphens or +91 (as the list shows it) → its 10 digits, so it
 * can match a stored number with or without the country code. Bare digits and any other search text
 * are unchanged.
 */
function toSearchKey(raw: string | undefined): string | undefined {
  const key = raw?.trim()
  if (!key) return undefined
  if (/^\d+$/.test(key) || !/^\+?[\d\s-]+$/.test(key)) return key
  const digits = key.replace(/\D/g, '')
  if (digits.length === 10) return digits
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return key
}

function matchesDemoStatus(vendor: PlatformVendorWire, statusFilter: string | undefined): boolean {
  if (!statusFilter) return true
  return vendor.status.toUpperCase() === statusFilter.toUpperCase()
}

function matchesDemoBilling(vendor: PlatformVendorWire, billingFilter: string | undefined): boolean {
  if (!billingFilter) return true
  const target = billingFilter.toUpperCase()
  const raw = vendor.subscription_status?.toUpperCase() ?? null
  if (target === 'NONE') return raw === null
  return raw === target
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
  const searchKey = toSearchKey(query.searchKey)
  const status = query.status?.trim() || undefined
  const subscriptionStatus = query.subscriptionStatus?.trim() || undefined
  if (!isLiveApi()) {
    await demoDelay()
    return demoPage(demoMatches({ searchKey, status, subscriptionStatus }), query)
  }
  // `name_only` defaults to true, which answers names and ids only.
  return vendorsService.list({
    pageNumber: query.page,
    pageSize: query.pageSize,
    name_only: false,
    ...(searchKey ? { search_key: searchKey } : {}),
    ...(status ? { status } : {}),
    ...(subscriptionStatus ? { subscription_status: subscriptionStatus } : {}),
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

const CREATE_PATH = '/v1/vendors/'

function demoPhone(value: string): string {
  return value.replace(/\D/g, '').slice(-10)
}

function duplicateProfile(mobile: string, profileId: number): ApiError {
  const body = {
    success: false,
    status: 400,
    failure_reason: `Vendor profile already existed for this mobile #${mobile} with profile ID #${profileId}`,
    user_message: 'Please check the input request and try again.',
    api_details: [],
    reason_code: '400',
  }
  return new ApiError(body.user_message, 400, body, CREATE_PATH, 'validation')
}

function nextDemoVendorId(): number {
  return DEMO_PLATFORM_VENDORS.reduce((max, vendor) => Math.max(max, vendor.vendor_id), 0) + 1
}

/**
 * Creates a vendor profile. `POST /v1/vendors/`.
 */
async function create(
  body: Record<string, unknown>,
  config: RequestOptions = {},
): Promise<CreatedVendorProfile> {
  if (!isLiveApi()) {
    await demoDelay(config.signal)
    const mobile = typeof body.contact_number === 'string' ? demoPhone(body.contact_number) : ''
    const existing = DEMO_PLATFORM_VENDORS.find((vendor) => demoPhone(vendor.contact_number) === mobile)
    if (existing) throw duplicateProfile(mobile, existing.vendor_id)
    const id = nextDemoVendorId()
    const now = new Date().toISOString().slice(0, 19)
    const zip = body.business_address && typeof body.business_address === 'object' && !Array.isArray(body.business_address)
      ? (body.business_address as { zipCode?: unknown }).zipCode
      : undefined
    DEMO_PLATFORM_VENDORS.unshift({
      vendor_id: id,
      business_name: typeof body.business_name === 'string' ? body.business_name : '',
      owner_name: typeof body.owner_name === 'string' ? body.owner_name : '',
      business_type: typeof body.business_type === 'string' ? body.business_type : '',
      contact_number: mobile,
      status: 'ACTIVE',
      approval_status: 'APPROVED',
      subscription_status: null,
      created_date: now,
      live_at_date: now,
      zip_codes: typeof zip === 'string' && zip.trim() ? [zip.trim()] : [],
    })
    return { id, message: 'Vendor profile created successfully.' }
  }

  return mapCreatedVendorProfile(await vendorsService.create(body, config))
}

export const platformVendorsService = { list, getTotal, create }
export type { CreatedVendorProfile }
