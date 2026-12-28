import type { LiveSubscriptionRead } from '../services/live-billing.service'

const dayMs = 24 * 60 * 60 * 1000
/** Whole days left until `end`, rounded up; never negative. */
const daysUntil = (end: string, now: Date) => Math.max(0, Math.ceil((Date.parse(end) - now.getTime()) / dayMs))
/** Whole days from `start` to `end`, rounded; at least 1. */
const daysBetween = (start: string, end: string) => Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / dayMs))

/** The one monthly paid plan: its name, code for subscribe, and price in rupees. */
export interface LiveBillingPlan { code: string; name: string; price: number }

/**
 * The billing state Plan and the chrome show for a Live API vendor. The backend's statuses and
 * dates decide it; the browser clock only compares them with now.
 */
export type LiveBillingView =
  /** `trialDays` is how many days the free days last, from `trial_started_at` to T; `null` without a readable start. */
  | { state: 'free_days' | 'three_days_left'; shop: 'open'; plan: LiveBillingPlan; trialEndsAt: string; daysLeft: number; trialDays: number | null }
  /** Free days while Razorpay confirms the ₹399 paid early (the early first fee); the free days are kept. */
  | { state: 'free_days_confirming'; shop: 'open'; plan: LiveBillingPlan; trialEndsAt: string; daysLeft: number }
  /** Razorpay is collecting the first fee or a renewal: open, with no dates. */
  | { state: 'collecting'; shop: 'open'; plan: LiveBillingPlan }
  /**
   * A paid period until `paidThrough` (P); `nextChargeAt` is `next_billing_at`, when there is one.
   * `trialEndsAt` is T while the free days last, after an early first fee (the free-days-kept
   * variant), and `null` without T or once it has passed.
   */
  | { state: 'paid'; shop: 'open'; plan: LiveBillingPlan; paidThrough: string; nextChargeAt: string | null; trialEndsAt: string | null }
  /**
   * No more charges: the vendor stopped the plan, or AutoPay is off, whoever turned it off. Open until P.
   * `confirming` is set only by `confirmingLiveBilling`, while a payment to keep the shop open is confirmed.
   */
  | { state: 'stopped'; shop: 'open'; plan: LiveBillingPlan; paidThrough: string; daysLeft: number; confirming?: true }
  | { state: 'autopay_off'; shop: 'open'; plan: LiveBillingPlan; paidThrough: string; daysLeft: number; confirming?: true }
  /** Renewal failed after every retry. */
  | { state: 'payment_failed'; shop: 'hidden'; plan: LiveBillingPlan }
  /** The shop is hidden because paid days or free days are over. */
  | { state: 'shop_closed'; shop: 'hidden'; plan: LiveBillingPlan; ended: LiveBillingEnded }
  /** Shop closed while Razorpay confirms a payment; `ended` chooses the Shop closed wording. */
  | { state: 'confirming'; shop: 'hidden'; plan: LiveBillingPlan; ended: LiveBillingEnded }
  | { state: 'not_live'; plan: LiveBillingPlan }

/** What ran out before a shop closed: a paid period, or the free days. */
export type LiveBillingEnded = 'paid_days' | 'free_days'

/** A billing read that matches no mapping row. Plan shows it as a read error with Try again. */
export class LiveBillingUnreadableError extends Error {
  constructor(message = 'Couldn’t read your shop plan. Try again in a moment.') {
    super(message)
    this.name = 'LiveBillingUnreadableError'
  }
}

type WireRecord = Record<string, unknown>

function record(value: unknown): WireRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new LiveBillingUnreadableError()
  return value as WireRecord
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new LiveBillingUnreadableError()
  return value
}

/** Seconds and fractions are optional (period boundaries arrive as `2026-10-26T18:30Z`); the timezone is not. */
const timestampPattern = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-]\d{2}):?(\d{2}))$/i

/** An ISO instant, or `null` when the field is absent. */
function instant(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const match = typeof value === 'string' ? timestampPattern.exec(value) : null
  if (!match) throw new LiveBillingUnreadableError()
  const [, minutes, seconds = '00', fraction = '', utc, offsetHours, offsetMinutes] = match
  const zone = utc ? 'Z' : `${offsetHours}:${offsetMinutes}`
  const at = Date.parse(`${minutes}:${seconds}.${fraction.padEnd(3, '0').slice(0, 3)}${zone}`)
  if (!Number.isFinite(at)) throw new LiveBillingUnreadableError()
  return new Date(at).toISOString()
}

/**
 * The monthly price every billing state shows, in rupees. The backend's plan still says ₹299 (its
 * `sale_price` and Razorpay plan), so it is not read until the backend moves to ₹399 (L).
 */
export const LIVE_MONTHLY_PRICE = 399

/** The `billing_cycle: MONTHLY` entry of `GET /v1/subscription-plans`, priced at `LIVE_MONTHLY_PRICE`. */
function monthlyPlan(payload: unknown): LiveBillingPlan {
  if (!Array.isArray(payload)) throw new LiveBillingUnreadableError()
  const entry = payload.find((item) => record(item).billing_cycle === 'MONTHLY')
  if (!entry) throw new LiveBillingUnreadableError()
  const plan = record(entry)
  return { code: text(plan.plan_code), name: text(plan.plan_name), price: LIVE_MONTHLY_PRICE }
}

/**
 * The plan an existing subscription is shown with. Unreadable plan metadata must not hide the
 * subscription; its empty `code` means Checkout cannot be started from it.
 */
function shownPlan(payload: unknown): LiveBillingPlan {
  try {
    return monthlyPlan(payload)
  } catch (error) {
    if (!(error instanceof LiveBillingUnreadableError)) throw error
    return { code: '', name: 'Monthly plan', price: LIVE_MONTHLY_PRICE }
  }
}

/**
 * Maps `GET …/subscription` (or its 404) and the plans list to a billing view. The first matching
 * row of the spec's mapping table wins; a response matching none throws `LiveBillingUnreadableError`.
 * The backend's `days_remaining` (which rounds down, G) and its display labels are ignored.
 */
export function mapLiveBilling(read: LiveSubscriptionRead, plans: unknown, now: Date): LiveBillingView {
  if (read.kind === 'not-live') return { state: 'not_live', plan: monthlyPlan(plans) }
  const plan = shownPlan(plans)

  const subscription = record(read.subscription)
  const status = subscription.status
  const autoPayAgreed = subscription.razorpay_status === 'authenticated' || subscription.razorpay_status === 'active'
  const trialEndsAt = instant(subscription.trial_ends_at)
  const periodEnd = instant(subscription.current_period_end)

  const beforeTrialEnd = trialEndsAt !== null && now.getTime() < Date.parse(trialEndsAt)
  const periodOver = periodEnd !== null && now.getTime() >= Date.parse(periodEnd)

  // Row 1.
  if (status === 'HALTED') return { state: 'payment_failed', shop: 'hidden', plan }
  // Row 2.
  if (status === 'PAST_DUE') return { state: 'collecting', shop: 'open', plan }

  // Rows 3–5: a paid period that has not ended. At now ≥ P the same facts are rows 6 and 6′.
  if (periodEnd !== null) {
    // The flag must be a boolean: missing or null matches no row, so it takes the read error path.
    const cancelAtPeriodEnd = subscription.cancel_at_period_end
    const razorpayCancelled = subscription.razorpay_status === 'cancelled'
    const paid = status === 'ACTIVE' && cancelAtPeriodEnd === false && !razorpayCancelled
    const stopped = status === 'ACTIVE' && cancelAtPeriodEnd === true
    const autoPayOff = status === 'CANCELLED' || status === 'EXPIRED' || (status === 'ACTIVE' && razorpayCancelled && cancelAtPeriodEnd === false)
    // Row 6: a paid period that ends with AutoPay on is a renewal being collected, from P until the
    // charge lands and the backend moves P on. Gap D: a charge later than P shows this for longer.
    if (paid && periodOver) return { state: 'collecting', shop: 'open', plan }
    // Row 6′: only a stopped plan or AutoPay off closes the shop when paid days end.
    if ((stopped || autoPayOff) && periodOver) return { state: 'shop_closed', shop: 'hidden', plan, ended: 'paid_days' }
    // Row 3. While now < T, the free days are kept after an early first fee (gap K).
    if (paid) return { state: 'paid', shop: 'open', plan, paidThrough: periodEnd, nextChargeAt: instant(subscription.next_billing_at), trialEndsAt: beforeTrialEnd ? trialEndsAt : null }
    const daysLeft = daysUntil(periodEnd, now)
    // Row 4, gap F: dev keeps `next_billing_at` after a stop, so it is ignored.
    if (stopped) return { state: 'stopped', shop: 'open', plan, paidThrough: periodEnd, daysLeft }
    // Row 5, gap H: AutoPay is off. The paid days are kept, even when CANCELLED; that is a product
    // rule. Gap A: a backend that cancels at once reports the vendor's own stop as CANCELLED too.
    if (autoPayOff) return { state: 'autopay_off', shop: 'open', plan, paidThrough: periodEnd, daysLeft }
  }
  // Row 3a, gap B: dev sets ACTIVE when Razorpay activates, before the fee is captured. ACTIVE
  // without a paid period is still being collected.
  if (status === 'ACTIVE' && periodEnd === null) return { state: 'collecting', shop: 'open', plan }

  // Rows 7, 8 and 8b: Razorpay has the payment, the backend has not recorded it yet. Rows 7 and 8
  // need no P: a trial status with AutoPay agreed and P set is unseen, so it takes the read error path.
  const trialStatus = status === 'TRIAL_ACTIVE' || status === 'TRIAL_EXPIRED' || status === 'PAYMENT_PENDING'
  if (trialStatus && autoPayAgreed && trialEndsAt) {
    // Row 7. Gap K: dev has no early first fee yet, so Pay ₹399 with Razorpay makes an AutoPay-only
    // subscription, which reads here until T. Gap C: dev reports it as PAYMENT_PENDING.
    if (status !== 'TRIAL_EXPIRED' && beforeTrialEnd && periodEnd === null) {
      return { state: 'free_days_confirming', shop: 'open', plan, trialEndsAt, daysLeft: daysUntil(trialEndsAt, now) }
    }
    // Row 8, before row 10, so an unconfirmed ₹399 never offers another. Gap J: dev keeps TRIAL_ACTIVE
    // after T. Gap K: dev's AutoPay-only subscription reads here from T until Razorpay charges.
    if (!beforeTrialEnd && periodEnd === null) return { state: 'confirming', shop: 'hidden', plan, ended: 'free_days' }
    // Row 8b, gap C: a payment after paid days, such as after a halt, still PAYMENT_PENDING. A P
    // still ahead matches no row, so it takes the read error path rather than call an open shop closed.
    if (status === 'PAYMENT_PENDING' && !beforeTrialEnd && periodOver) return { state: 'confirming', shop: 'hidden', plan, ended: 'paid_days' }
    throw new LiveBillingUnreadableError()
  }

  // Row 9. A CANCELLED subscription with a paid period belongs to rows 5 and 6′, which come first.
  const freeDaysStatus = status === 'TRIAL_ACTIVE' || status === 'PAYMENT_PENDING' || (status === 'CANCELLED' && periodEnd === null)
  if (freeDaysStatus && !autoPayAgreed && trialEndsAt && beforeTrialEnd) {
    const daysLeft = daysUntil(trialEndsAt, now)
    const trialStartedAt = mapLiveTrialStart(read)
    const trialDays = trialStartedAt ? daysBetween(trialStartedAt, trialEndsAt) : null
    return { state: daysLeft <= 3 ? 'three_days_left' : 'free_days', shop: 'open', plan, trialEndsAt, daysLeft, trialDays }
  }
  // Row 10, gap J: dev keeps TRIAL_ACTIVE after T, so row 9's facts past T close the shop as well.
  // Gap I's shape (PAYMENT_PENDING, `created`, no P, after T) lands here too. AutoPay agreed is row 8's.
  if ((status === 'TRIAL_EXPIRED' && !autoPayAgreed) || (freeDaysStatus && !autoPayAgreed && trialEndsAt && !beforeTrialEnd && periodEnd === null)) {
    return { state: 'shop_closed', shop: 'hidden', plan, ended: 'free_days' }
  }
  // Row 11: paying again after paid days, such as after a halt, until Razorpay has the payment.
  if (status === 'PAYMENT_PENDING' && subscription.razorpay_status === 'created' && periodOver) {
    return { state: 'shop_closed', shop: 'hidden', plan, ended: 'paid_days' }
  }

  throw new LiveBillingUnreadableError()
}

/**
 * The view while a payment is confirming, whether or not the read shows it yet: every state that
 * offers Checkout turns into its Confirming look, which offers none. Free days and 3 days left turn
 * into row 7; a shop closed after free days into row 8, and one closed after paid days or a failed
 * payment into row 8b; Stopped and AutoPay off keep their state, marked `confirming`. Any other view
 * is returned as it is.
 */
export function confirmingLiveBilling(view: LiveBillingView): LiveBillingView {
  switch (view.state) {
    case 'free_days':
    case 'three_days_left':
      return { state: 'free_days_confirming', shop: 'open', plan: view.plan, trialEndsAt: view.trialEndsAt, daysLeft: view.daysLeft }
    case 'shop_closed':
      return { state: 'confirming', shop: 'hidden', plan: view.plan, ended: view.ended }
    case 'payment_failed':
      return { state: 'confirming', shop: 'hidden', plan: view.plan, ended: 'paid_days' }
    case 'stopped':
    case 'autopay_off':
      return { ...view, confirming: true }
    default:
      return view
  }
}

/** The subscription row, or `null` before go-live or when the read carries no object. */
function subscriptionRecord(read: LiveSubscriptionRead): WireRecord | null {
  return read.kind === 'subscription' && read.subscription !== null && typeof read.subscription === 'object' ? read.subscription as WireRecord : null
}

/**
 * The vendor's current plan name from `GET …/subscription`, or `null` before go-live or when the
 * row has none. The vendor context no longer carries the plan. Under gap C it names the paid plan
 * as soon as subscribe runs.
 */
export function mapLivePlanName(read: LiveSubscriptionRead): string | null {
  const name = subscriptionRecord(read)?.plan_name
  return typeof name === 'string' && name.trim() ? name.trim() : null
}

/** When the free days started: `trial_started_at` from `GET …/subscription`, or `null` before go-live or without a readable one. */
export function mapLiveTrialStart(read: LiveSubscriptionRead): string | null {
  try {
    return instant(subscriptionRecord(read)?.trial_started_at)
  } catch {
    return null
  }
}

/**
 * When the free days end: `trial_ends_at` from `GET …/subscription`, which stays on the row after
 * subscribe, or `null` before go-live or without a readable one.
 */
export function mapLiveTrialEnd(read: LiveSubscriptionRead): string | null {
  try {
    return instant(subscriptionRecord(read)?.trial_ends_at)
  } catch {
    return null
  }
}

/**
 * The requested payment-outcome fields of `GET …/subscription`. Neither is in the published contract
 * yet (docs/API_GAPS.md, "Billing read gaps": Payment outcome), so today's backend omits both.
 */
interface LiveLatestPaymentWire {
  /** The Razorpay payment ID of the most recent payment on the vendor's current subscription. */
  latest_payment_id?: unknown
  /** That payment's raw Razorpay status, lowercase, such as `authorized`, `captured` or `failed`. */
  latest_payment_status?: unknown
}

/** The most recent payment on the vendor's current subscription, with its raw Razorpay status. */
export interface LiveLatestPayment { id: string; status: string }

/** The read's latest payment, or `null` before go-live or unless both fields are present and readable. */
export function mapLiveLatestPayment(read: LiveSubscriptionRead): LiveLatestPayment | null {
  const { latest_payment_id: id, latest_payment_status: status }: LiveLatestPaymentWire = subscriptionRecord(read) ?? {}
  return typeof id === 'string' && id.trim() && typeof status === 'string' && status.trim() ? { id, status } : null
}

/** One row of "Payments you made". `amount` is in rupees, and only when the event sent one. */
export interface LiveBillingHistoryRow { title: string; at: string; amount: number | null }

/** A Plan stop is a cancellation requested while paid; one in the free days turns off AutoPay. */
const planStopped = (event: WireRecord) => event.event_type === 'CANCELLATION_REQUESTED' && event.previous_status === 'ACTIVE'

/**
 * Maps `GET …/subscription/history` and the subscription's `trial_started_at` to "Payments you made",
 * newest first. Dev records some events twice (G), so an event shows once per type and payment ID, or
 * per type and subscription ID when it has no payment. The oldest copy keeps its time. Dev sends no
 * amounts, so none is inferred. Checkout, authentication, authorization, activation and unknown events are ignored.
 */
export function mapLiveBillingHistory(payload: unknown, trialStartedAt: string | null): LiveBillingHistoryRow[] {
  if (!Array.isArray(payload)) throw new LiveBillingUnreadableError()
  const events = payload.map(record)
  const shown = new Set<string>()
  const rows: LiveBillingHistoryRow[] = []
  // Oldest first, so the first copy of a duplicate is kept and a stop is seen before its end.
  for (const event of [...events].reverse()) {
    const title = historyTitle(event, events)
    if (!title) continue
    const key = `${String(event.event_type)}:${String(event.external_payment_id ?? event.external_subscription_id ?? event.event_at)}`
    // A row without a readable time is left out rather than guessed; a later copy may have one.
    const at = eventAt(event)
    if (at === null || shown.has(key)) continue
    shown.add(key)
    const amount = typeof event.amount === 'number' && Number.isFinite(event.amount) ? event.amount : null
    rows.push({ title, at, amount })
  }
  if (trialStartedAt) rows.push({ title: 'Free days started', at: trialStartedAt, amount: null })
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/** An event's time, or `null` when it is missing or unreadable. */
function eventAt(event: WireRecord): string | null {
  try {
    return instant(event.event_at)
  } catch {
    return null
  }
}

function historyTitle(event: WireRecord, events: WireRecord[]): string | null {
  switch (event.event_type) {
    case 'SUBSCRIPTION_CHARGED': return 'Payment received'
    case 'CANCELLATION_REQUESTED': return planStopped(event) ? 'Plan stopped' : 'AutoPay turned off'
    case 'SUBSCRIPTION_CANCELLED': {
      // A stopped plan's subscription ends at P; the stop already says so.
      const ended = Date.parse(eventAt(event) ?? '')
      const stoppedFirst = events.some((other) => planStopped(other) && other.external_subscription_id === event.external_subscription_id
        && Date.parse(eventAt(other) ?? '') <= ended)
      return stoppedFirst ? null : 'AutoPay ended'
    }
    default: return null
  }
}

/** What Razorpay Checkout opens with, from a subscribe response. */
export interface LiveCheckoutConfig { keyId: string; subscriptionId: string }

/** Maps `POST …/subscription` to Checkout's key ID and subscription ID; `checkout_url` is ignored. */
export function mapLiveCheckout(payload: unknown): LiveCheckoutConfig {
  const response = payload !== null && typeof payload === 'object' ? payload as WireRecord : {}
  const { razorpay_key_id: keyId, razorpay_subscription_id: subscriptionId } = response
  if (typeof keyId !== 'string' || !keyId || typeof subscriptionId !== 'string' || !subscriptionId) {
    throw new Error('Couldn’t start Razorpay Checkout. Try again in a moment.')
  }
  return { keyId, subscriptionId }
}
