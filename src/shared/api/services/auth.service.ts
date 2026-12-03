import {
  getProfile as apiGetProfile,
  refreshAccessToken,
  requestOtp as apiRequestOtp,
  unwrapData,
  verifyOtp as apiVerifyOtp,
} from '@mithra/api-client'
import type { SignInScreenRole, User, UserRole, VendorMembership } from '@/shared/types'
import {
  DEMO_CREDENTIALS,
  demoLogin,
  demoRegister,
  type AuthSession,
  type LoginInput,
  type RegisterInput,
} from '@/shared/auth/api/demo-auth'
import { apiPost } from '../client'
import { toApiError } from '../errors'
import { mapVendorOnboardingProgress, type VendorContext } from '../mappers/vendor-onboarding'
import { isLiveApi } from '../mode'
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  parseTokenResponse,
  setTokens,
} from '../tokens'

export type { LoginInput, RegisterInput, AuthSession }
export { DEMO_CREDENTIALS }

/** Ticket: public OTP auth always sends Web. */
export const AUTH_REG_PLATFORM = 'Web' as const

export const OTP_LENGTH = 4
export const OTP_RESEND_SECONDS = 30

/**
 * Demo mode has no backend. `.env.example` ships with VITE_USE_API=false, so the OTP
 * screens must stay usable there rather than failing with a network error.
 */
export const DEMO_OTP = '1234'
const DEMO_VENDOR_ID = 'r1'

/**
 * The demo administrator's number, accepted on the vendor screen in demo mode only.
 *
 * It starts with 5, which no Indian mobile number does, so it can never be someone's real
 * number, and `isValidMobile` refuses it against the live API.
 */
export const DEMO_ADMIN_PHONE = '5550000000'

function demoDelay(ms = 400) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function demoSession(input: OtpVerifyInput): AuthSession {
  const mobile = digitsPhone(input.phone)
  const isVendor = input.role === 'vendor'
  const roles: UserRole[] = isVendor && mobile === DEMO_ADMIN_PHONE ? ['vendor', 'admin'] : [input.role]
  const role = signInRole(roles, input.role) ?? input.role
  return {
    token: `demo-token-${mobile}`,
    refreshToken: null,
    user: {
      id: `u-${mobile}`,
      name: sessionDisplayName(role),
      email: `${mobile}@mithra.local`,
      role,
      roles,
      vendors: isVendor ? [{ vendorId: DEMO_VENDOR_ID, name: 'Demo Store' }] : [],
      vendorId: isVendor ? DEMO_VENDOR_ID : undefined,
    },
  }
}

export type OtpRequestInput = {
  phone: string
  role: SignInScreenRole
  countryCode?: string
}

export type OtpVerifyInput = {
  phone: string
  otp: string
  role: SignInScreenRole
  countryCode?: string
}

type VendorEntry = {
  vendor_id?: number | string
  vendorId?: number | string
  name?: string
  status?: unknown
  onboarding?: unknown
}

/**
 * A membership with the store's status and setup progress as `verify-otp` reported them.
 *
 * A sign-in snapshot: go-live and every saved setup step change it, so it decides only where
 * this sign-in lands and is never stored. The session user keeps the plain memberships, and
 * every later decision reads the vendor context instead.
 */
export type VendorSignInMembership = VendorMembership & {
  status: string | null
  onboarding: VendorContext['onboarding']
}

/** A verified session plus the sign-in snapshot of its memberships; only `session` is applied. */
export type OtpAuthSession = AuthSession & { signInVendors?: VendorSignInMembership[] }

type VerifyOtpData = {
  user_id?: number | string
  name?: string | null
  phoneNumber?: string
  roles?: string[]
  vendors?: VendorEntry[]
  mobile_verified?: boolean
}

/**
 * Why a verified session can still be refused. Callers map these to a specific screen
 * instead of a generic "login failed".
 */
export type AuthSessionProblem = 'mobile-unverified' | 'role-not-granted'

export class AuthSessionError extends Error {
  readonly problem: AuthSessionProblem

  constructor(problem: AuthSessionProblem, message: string) {
    super(message)
    this.name = 'AuthSessionError'
    this.problem = problem
  }
}

const credentialRefusalHandlers = new Set<() => void>()

/**
 * Run cleanup when a verification is refused *after* the backend accepted the request.
 *
 * `verifyOtp` clears the api-client token store on those paths, but the app's identity
 * remains in Zustand and under `md-auth` until clearSession runs. Clear both so the UI
 * cannot keep presenting an identity whose verification was refused.
 *
 * Registered here rather than in the OTP screens because those callers return early when
 * their request is stale or the component unmounted, and cleanup must not depend on a
 * component still being mounted. Returns an unsubscribe function.
 */
export function onCredentialsRefused(handler: () => void): () => void {
  credentialRefusalHandlers.add(handler)
  return () => {
    credentialRefusalHandlers.delete(handler)
  }
}

function notifyCredentialsRefused() {
  for (const handler of credentialRefusalHandlers) {
    try {
      handler()
    } catch {
      /* one failed cleanup must not strand the rest */
    }
  }
}

export function digitsPhone(phone: string) {
  return phone.replace(/\D/g, '').slice(-10)
}

export function isValidMobile(phone: string) {
  const mobile = digitsPhone(phone)
  return /^[6-9]\d{9}$/.test(mobile) || (mobile === DEMO_ADMIN_PHONE && !isLiveApi())
}

/** The screen's own audience; the app never requests ADMIN. */
function apiRole(role: SignInScreenRole) {
  return role === 'vendor' ? 'VENDOR' : 'USER'
}

/**
 * The active role a sign-in on `screen` gets from the verified `roles`, or `null` when it is
 * refused. An administrator is accepted on either screen and is always active as the admin.
 */
export function signInRole(roles: readonly UserRole[], screen: SignInScreenRole): UserRole | null {
  if (roles.includes('admin')) return 'admin'
  return roles.includes(screen) ? screen : null
}

/**
 * Map the backend's authority strings onto app roles. ADMIN is kept; unknown authorities
 * (CUSTOMER_CARE) are dropped rather than granted, and a `ROLE_` prefix is tolerated.
 */
function mapVerifiedRoles(raw: unknown): UserRole[] {
  if (!Array.isArray(raw)) return []
  const roles = new Set<UserRole>()
  for (const entry of raw) {
    const value = String(entry ?? '')
      .trim()
      .toUpperCase()
      .replace(/^ROLE_/, '')
    if (value === 'USER' || value === 'CUSTOMER') roles.add('customer')
    else if (value === 'VENDOR') roles.add('vendor')
    else if (value === 'ADMIN') roles.add('admin')
  }
  return [...roles]
}

/** Normalise `vendors[]` into stable memberships, dropping entries without a usable ID. */
function mapVendorMemberships(raw: unknown): VendorSignInMembership[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const memberships: VendorSignInMembership[] = []
  for (const entry of raw as VendorEntry[]) {
    const rawId = entry?.vendor_id ?? entry?.vendorId
    if (rawId == null) continue
    const vendorId = String(rawId).trim()
    if (!vendorId || seen.has(vendorId)) continue
    seen.add(vendorId)
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : undefined
    const status = typeof entry.status === 'string' && entry.status.trim() ? entry.status.trim() : null
    memberships.push({ vendorId, name, status, onboarding: mapVendorOnboardingProgress(entry.onboarding) })
  }
  return memberships
}

function isPhoneLikeName(value: string) {
  return digitsPhone(value).length === 10 || value.trim().startsWith('+')
}

/** Welcome User / Welcome Vendor — never show the mobile number as the display name. */
export function sessionDisplayName(role: UserRole, apiName?: string | null) {
  const trimmed = String(apiName || '').trim()
  if (trimmed && !isPhoneLikeName(trimmed)) return trimmed
  return role === 'vendor' ? 'Vendor' : role === 'admin' ? 'Admin' : 'User'
}

/**
 * Build the session from what the backend verified, not from what the login screen asked
 * for. `vendorId` is set only for an unambiguous single membership — picking `vendors[0]`
 * would silently choose a store for a multi-vendor identity.
 */
function mapSessionUser(
  data: VerifyOtpData,
  input: OtpVerifyInput,
  role: UserRole,
  roles: UserRole[],
  vendors: VendorSignInMembership[],
): User {
  const mobile = digitsPhone(input.phone)
  return {
    id: String(data.user_id ?? `u-${mobile}`),
    name: sessionDisplayName(role, data.name),
    email: `${mobile}@mithra.local`,
    phone: mobile,
    role,
    roles,
    vendors: vendors.map(({ vendorId, name }) => ({ vendorId, name })),
    // Memberships come from the backend, so an unambiguous single store is resolved
    // whichever screen was used to sign in. Only the ambiguous case is left open —
    // picking `vendors[0]` would silently choose a store for a multi-vendor identity.
    vendorId: vendors.length === 1 ? vendors[0].vendorId : undefined,
  }
}

/** POST /v1/auth/request-otp via @mithra/api-client */
export async function requestOtp(input: OtpRequestInput) {
  const mobile = digitsPhone(input.phone)
  if (!isValidMobile(mobile)) {
    throw toApiError(new Error('Enter a valid 10-digit mobile number'), '/v1/auth/request-otp', 400)
  }

  if (!isLiveApi()) {
    await demoDelay()
    return { success: true, status: 200, data: { mobile_verified: false } }
  }

  return apiRequestOtp({
    country_code: input.countryCode || '+91',
    mobile_number: mobile,
    reg_platform: AUTH_REG_PLATFORM,
    user_role: apiRole(input.role),
  })
}

/**
 * POST /v1/auth/verify-otp via @mithra/api-client.
 *
 * The package-level call stores whatever tokens come back *before* this function can
 * judge the response, so every refusal below has to undo that. Leaving them would put a
 * live bearer credential in `localStorage` for a login the app deliberately rejected —
 * and when a vendor was already signed in and is changing their number, it would leave
 * the refused number's token sitting under the first vendor's still-persisted user.
 * Tokens are only ever adopted into a session by `applySession()`.
 */
export async function verifyOtp(input: OtpVerifyInput): Promise<OtpAuthSession> {
  const mobile = digitsPhone(input.phone)
  const otp = input.otp.replace(/\D/g, '')

  if (!isLiveApi()) {
    await demoDelay()
    if (otp !== DEMO_OTP) {
      throw toApiError(
        new Error(`Demo mode: enter ${DEMO_OTP} to continue.`),
        '/v1/auth/verify-otp',
        400,
      )
    }
    return demoSession(input)
  }

  const res = await apiVerifyOtp({
    country_code: input.countryCode || '+91',
    mobile_number: Number(mobile),
    otp,
  })

  try {
    const parsed = parseTokenResponse(res)
    if (!parsed.accessToken) {
      throw toApiError(new Error('Sign-in response missing access token'), '/v1/auth/verify-otp')
    }

    const data = (unwrapData(res) || {}) as VerifyOtpData

    // An unverified phone must not produce a session even when tokens came back.
    if (data.mobile_verified !== true) {
      throw new AuthSessionError(
        'mobile-unverified',
        'This number is not verified yet. Request a new code and try again.',
      )
    }

    // The role chosen on the login screen is a request, not a grant. An administrator is
    // accepted on either screen.
    const roles = mapVerifiedRoles(data.roles)
    const role = signInRole(roles, input.role)
    if (!role) {
      throw new AuthSessionError(
        'role-not-granted',
        input.role === 'vendor'
          ? 'This number is not registered as a vendor yet.'
          : 'This number is not registered as a customer yet.',
      )
    }

    const vendors = mapVendorMemberships(data.vendors)
    return {
      token: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      user: mapSessionUser(data, input, role, roles, vendors),
      signInVendors: vendors,
    }
  } catch (error) {
    // No session is being created, so nothing may keep the credentials the package just
    // wrote. Any prior session's tokens are already gone — overwritten by that same
    // write — so the caller is signed out either way; that is the safe direction.
    //
    // This covers every post-response refusal, not just `AuthSessionError`: a success
    // envelope with no recognizable access token lands here too, and it has written
    // credentials just the same.
    clearTokens()
    notifyCredentialsRefused()
    throw error
  }
}

/** Uses the shared interceptor refresh (single-flight). */
export async function refreshToken() {
  return refreshAccessToken()
}

/** Email/password kept for demo-only tooling; live UI uses OTP. */
export async function login(input: LoginInput): Promise<AuthSession> {
  if (isLiveApi()) {
    throw toApiError(
      new Error('Live API uses OTP sign-in. Call requestOtp / verifyOtp.'),
      '/auth/login',
      400,
    )
  }
  const session = await demoLogin(input)
  setTokens(session.token, null)
  return session
}

export async function register(input: RegisterInput): Promise<AuthSession> {
  if (isLiveApi()) {
    throw toApiError(new Error('Live registration uses OTP.'), '/auth/register', 400)
  }
  const session = await demoRegister(input)
  setTokens(session.token, null)
  return session
}

export async function getProfile<T = User>() {
  return apiGetProfile<T>()
}

export async function signOut() {
  try {
    const refresh = getRefreshToken()
    if (getAccessToken() || refresh) {
      await apiPost('/v1/auth/signout', { refresh_token: refresh }, { skipRefresh: true })
    }
  } finally {
    clearTokens()
  }
}

export const authService = {
  login,
  register,
  requestOtp,
  verifyOtp,
  refreshToken,
  getProfile,
  signOut,
}
