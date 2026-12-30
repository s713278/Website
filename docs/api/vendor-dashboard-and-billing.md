# Vendor dashboard and billing API behavior

Vendor dashboard reads, Live API billing and the billing preview.
Part of [API architecture](../API_ARCHITECTURE.md): layers, transport, app services and the demo/live switch.

## Vendor dashboard reads

The vendor dashboard surfaces share one mapping module. `src/shared/api/mappers/vendor-dashboard.ts`
owns every wire-to-view-model conversion behind them, because the backend is inconsistent in ways
a page must never learn:

- **Collections arrive in three shapes.** `/orders/` answers a paginated container
  (`data: { result, page_number, page_size, total_elements, total_pages, last_page }`),
  `/subs` uses that same measured paging envelope, `/products` answers a bare array, and other reads
  use Spring's `content`. All three go
  through `vendorCollectionRows` in `mappers/vendor.ts`, which never throws — a tile that
  cannot read its collection should be empty, not take the page down. The strict onboarding
  sibling still throws, deliberately; setup cannot proceed on a shape it does not recognise.
- **Subscription paging does not inherit the orders fallback.** `mapVendorSubscriptionPage` treats
  only an explicit `last_page: true` as the last page, so an omitted key cannot stop the walk early.
  It preserves nullable row values, including a zero quantity, and the page renders every field from
  the read-only subscription row rather than inventing a detail surface.
- **Products loads every SKU page.** `mapVendorSizePage` preserves the paging evidence from
  `/products/skus`; `listVendorSizes` follows `page_number` with `page_size=50` until `last_page`.
  The service deduplicates by SKU id and rejects incomplete or non-advancing responses instead of
  presenting a partial catalog as complete. Leaving Products aborts the read and stops further pages.
- **Overview reads one page of its delivery window.** When more pages remain, its pagination notice
  and Orders link remain visible even if every loaded order was filtered out as finished. Only a
  complete result with no open orders is labelled "Nothing waiting."
- **Insight groups are omitted rather than zeroed.** A vendor with no orders gets
  `order_status_count: {}`, so `mapVendorInsights` reads every field through the mapper
  instead of reaching for a nested count.
- **Status is two independent axes.** `delivery_status` uses the contract enum
  (`PENDING`/`SCHEDULED`/`IN_PROCESS`/`SHIPPED`/`DELIVERED`/`CANCELLED`) and `payment_status`
  (`DUE`/`PAID`) is separate, so a delivered-but-unpaid order can be expressed. A status outside
  the enum is shown in words and offers no write; only a missing or blank one reads as `PENDING`.
- **Store state derives from submission and approval alone** in
  `src/modules/vendor/lib/store-state.ts`. The console's temporary approval reading is scoped
  there, and to a vendor's own console only: a managed store keeps its real pending approval, so it
  reads under review exactly as `/admin/vendors` does. Remove the
  reading once the backend returns `approval_status: APPROVED` on completed onboarding; it never reaches
  the wizard's approval gate.
- **Overview is `vendorId`-scoped.** It reads the store's orders total, products count and latest
  orders; it never reads `GET /v1/users/{user_id}/dashboard`, which is keyed on the signed-in user.
- **Customers** (`mappers/vendor-customers.ts`) reads the generic response tolerantly: a name from
  its parts, a mobile from any of the known keys, paging from whichever fields are present.

`src/shared/api/fixtures/vendor-dashboard.ts` holds the demo payloads **in backend wire shape**,
not as view models, so demo mode hands them to the same mappers live mode uses and `isLiveApi()`
chooses only between fetching and returning a fixture. `fixtures/vendor-dashboard.test.ts` runs
every fixture through the real mapper, so a fixture that stops matching the wire shape fails a
test instead of drifting into a parallel reality.

## Vendor platform billing: Live API

Vendor-to-MithraDirect fees are separate from customer recurring deliveries. The existing
`vendorSubscriptionsService` and `/v1/api/subscription-plans` delivery-plan master are not a payment
gateway or platform-fee API. With `isLiveApi()`, Plan, the billing banner, the header button, the
rail's plan chip and Settings' Plan row read the published backend billing API. The
[decision record](../VENDOR_BILLING_DECISIONS.md#live-api-billing--29-september-2026) owns the
product rules and the billing states, as amended by the
[early first fee](../VENDOR_BILLING_DECISIONS.md#early-first-fee--29-september-2026).
[API gaps](../API_GAPS.md#vendor-platform-billing) owns where the backend falls short
([gaps A–L](../API_GAPS.md#billing-gaps-al), including gap K, the early first fee) and the
[production release blockers](../VENDOR_BILLING_BACKEND_BRIEF.md#5-release-blockers), which the
[backend billing brief](../VENDOR_BILLING_BACKEND_BRIEF.md) owns with each gap's detail. Code comments tag each
gap the app copes with.

| Concern | Owner | Boundary |
|---|---|---|
| Backend wrappers | `packages/api-client/src/services/billing.ts` (`vendorBillingService`) | Six operations: the subscription read, subscribe, `confirm`, cancel, history and the paid plans list. Request bodies are typed from the schema; responses are the generic envelope, so shape safety comes from the mappers |
| Live billing service | `src/shared/api/services/live-billing.service.ts` (`liveBillingService`) | One exported object, the test seam. Unwraps each envelope through `assertApiSuccess` and returns payloads unmapped. The read's 404 becomes `not-live`; every other failure keeps its `ApiError` |
| Subscription and history mappers | `src/shared/api/mappers/live-billing.ts` | `mapLiveBilling` (the billing view), `mapLivePlanName`, `mapLiveTrialStart`, `mapLiveTrialEnd`, `mapLiveBillingHistory` and `mapLiveCheckout`. A read that matches no state throws `LiveBillingUnreadableError` |
| Wording | `src/modules/vendor/lib/live-billing-wording.ts` | Pure: each view's card, note, Confirming line, Stop the plan confirmation, Checkout purpose (waiting, failed and refused lines), banner, header label and rail badge. Every ₹ amount comes from the plan price. `isSettledView` defines a settled read |
| Shared read store | `src/modules/vendor/store/live-billing.ts` | `useLiveBilling`, `useStartedLiveBilling`, `readLiveBilling`, `cancelLiveBilling`, `holdLiveBilling` and `resetLiveBilling`: the read, its refresh and retries, the cancel response and the confirmation hold |
| Retry timing | `src/modules/vendor/lib/live-billing-retry.ts` | `retryDelays` (5, 15 and 30 s), `isBriefOutage` (502, 503 or network) and `pause`, shared by the read and `confirm` |
| Live Plan | `src/modules/vendor/components/LiveVendorPlan.tsx`, `LivePaymentsYouMade.tsx` | The card, its actions, the Checkout sequence, the poll and "Payments you made" |
| Live chrome | `src/modules/vendor/components/LiveBillingChrome.tsx`; `VendorShell.tsx`'s `LivePlanChip`; `VendorSettingsPage.tsx`'s `LivePlanName` | Banner and header button from the wording, both linking to Plan; the rail chip shows the wording's badge and Settings the plan name from the shared read |
| Checkout | `src/shared/payments/razorpay-checkout.ts` (`openSubscriptionCheckout`) | Reused unchanged: the key ID and subscription ID come from subscribe's response |

`VendorPlanPage` routes by mode: the Live API, and demo mode in development, get `LiveVendorPlan`
(development demo reads the [local Razorpay Test backend](#local-razorpay-test-backend-development-demo));
a production demo build gets the billing panel. Pages and components import billing only from `@/shared/api`. Tests spy on
`liveBillingService` and use the wire-shaped responses in
`src/shared/api/fixtures/live-billing-wire.ts`.

**Sources.**

- **One shared read** covers `GET /v1/vendors/{vendor_id}/subscription` and
  `GET /v1/subscription-plans` (requested once per page load, see below); if either fails, the whole
  read fails. It feeds Plan, the banner, the header button, the rail chip and Settings, so they
  cannot disagree. It holds the billing view, the subscription's `plan_name`, its `trial_started_at` and its `trial_ends_at`.
- **The plan** is the list's `billing_cycle: MONTHLY` entry: its name and `plan_code` for subscribe.
  Its price is `LIVE_MONTHLY_PRICE` (₹399), not the entry's `sale_price`, until the backend's plan
  moves from ₹299 to the team's ₹399 ([gap L](../API_GAPS.md#billing-gaps-al), a temporary
  exception). Rupee amounts need no conversion; the OpenAPI examples' paise are a backend
  documentation bug ([gap G](../API_GAPS.md#billing-gaps-al)). No monthly entry takes the read error
  path.
- **History** (`GET …/subscription/history`) is read only by Plan, apart from the shared read.
- **The vendor context** supplies features and limits only. In the Live API, Settings' Plan row
  takes the plan name from the shared read (`mapLivePlanName` through `useStartedLiveBilling`) and
  the rail chip shows the wording's badge for the shared view: days left (red from 3), "Social
  Starter" while paid, "Open until" the last paid day once stopped or AutoPay is off, or "Shop
  closed", and none before go-live. Demo mode names its context's plan in both.
  Billing reads nothing from the context.
- **Mapping.** The backend's statuses and dates decide the view; the browser clock only compares
  them with now. The first matching rule wins. Absent fields read as null, except that an `ACTIVE` paid
  period without a boolean `cancel_at_period_end` takes the read error path. Unknown fields are ignored, and timestamps need a timezone but not seconds. Days left are counted from
  `trial_ends_at` or the paid-through date, rounded up; the backend's `days_remaining` and display
  labels are ignored. Before go-live (404) Plan shows only a note.

**Views.** `LiveBillingView` has Free days, 3 days left, Free days Confirming, Collecting, Paid,
Stopped, AutoPay off, Payment failed, Shop closed, Confirming and not live. Shop closed and
Confirming say whether free days or paid days ended. Free days and 3 days left carry `trialDays`,
the free days' length in whole days from `trial_started_at` to `trial_ends_at` (`null` without a
readable start, when the Free days card shows the exact end instead). Paid carries `trialEndsAt`
while its free days last after an early first fee (otherwise `null`); with it, or with
`next_billing_at`, the wording adds that next month is another ₹399. The Confirming views are Free days Confirming,
Confirming, and Stopped or AutoPay off marked `confirming`; they offer no payment action, and Plan
shows their status line with **Check again**.

**Actions.** Only Plan opens Checkout, and only one action runs at a time.

- **Pay ₹399 with Razorpay** in Free days and 3 days left is the early first fee: one Checkout for
  ₹399 now, with the free days kept. The backend decides what Checkout charges
  ([gap K](../API_GAPS.md#billing-gaps-al)). Set up AutoPay and Turn off AutoPay are not Live API behavior.
- **Pay ₹399 with Razorpay** in Payment failed and Shop closed pays for a new period now.
- **Keep shop open** in Stopped and AutoPay off pays ₹399 now for the month after the paid-through
  date.
- **Stop the plan** in Paid, including while free days are kept, asks once and then calls cancel.
- The header and banner label these "Pay ₹399", "Keep open · ₹399" or "Shop plan".

A Checkout action runs subscribe, Checkout, then `confirm` with Checkout's values, then a poll.
Subscribe is never retried; a repeat while pending returns the same subscription (after the trial
end, that reuse is [gap I](../API_GAPS.md#billing-gaps-al)). A dismissed
Checkout changes nothing; one closed after a failed attempt shows the purpose's failure line with
Razorpay's reason.

**Refresh and retries.**

- `TEMP(vendor-billing-reads)`: this behavior stands in for a query cache;
  [VENDOR_BILLING_READS_TARGET.md](../VENDOR_BILLING_READS_TARGET.md) owns the target, request counts
  and removal.
- A read already in flight for the vendor is joined. The chrome, rail and Settings start a read
  only when none is loaded, so client navigation sends nothing. A sign-in routed to `/vendor` from
  the `verify-otp` snapshot starts that same read early, and the chrome joins it.
- Plan rereads on mount, and its Checkout action is off while any read runs, so Checkout is
  offered only from a read that has just landed.
- The plans list is requested once per page load and kept in memory, never persisted; rereads
  reuse it. A failed plans request is dropped, so the next read requests it again. Sign-out and a
  vendor switch keep it (it holds no vendor data).
- While anything shows the read, one window focus listener and one boundary timer keep it current.
  Focus rereads only when the last good read is 15 minutes old or more, the last read failed, a
  confirmation hold is active, the view is a Confirming view, or another tab signalled a change.
  The timer rereads at the view's earliest future T or P; Paid with free days kept carries both.
  A delay beyond the browser's longest timer (2³¹−1 ms, about 24.8 days) is re-armed in steps. Day
  counts move only on a reread.
- A 502, 503 or network failure is retried quietly 5, 15 and 30 s apart, then shows "MithraDirect
  isn’t responding. Try again in a minute." with Try again. Other failures use `getErrorMessage`.
  Once nothing shows the read, a read waiting to retry gives up, and the next mount reads afresh.
- Tabs share changes through the `md-vendor-billing` `BroadcastChannel`, carrying `{ vendorId }`
  only. The channel is open only while something shows the read (always the case on Plan). A tab
  posts on a confirmation hold, a successful cancel and a read that ends a hold; a receiving tab
  marks that vendor's read stale, even if a read is in flight, so its next focus rereads. Without
  `BroadcastChannel`, tabs fall back to the 15-minute gate.
- A failed read keeps the last view: Plan shows the error line above it, and the chrome keeps its
  banner and header. Until a view lands, including after a failed first read, the header says
  "Shop plan" and neither the billing banner nor the Free plan banner shows.

**Writes.**

- Writes are never retried automatically, except `confirm`: a 502, 503 or network failure is retried
  5, 15 and 30 s apart. A 400 or 401 shows "We couldn’t confirm this payment here…". The poll runs
  whatever `confirm` does, because the payment may have been taken. Leaving Plan stops the retries.
- Cancel's response is the subscription. It replaces the shared view directly, with no reread, and
  drops any read in flight. It is published even after Plan unmounts, so the chrome stays true; a
  late answer changes none of Plan's own state.
- Gap-specific messages appear only after the real failure. Cancel's 500
  ([gap A](../API_GAPS.md#billing-gaps-al)) and subscribe's 409 from Stopped or AutoPay off
  ([gap E](../API_GAPS.md#billing-gaps-al)) have their own lines. Subscribe's 500 after the trial
  ([gap I](../API_GAPS.md#billing-gaps-al)) shows the backend's copy through `getErrorMessage`. Since
  30 September dev can instead return 200 with the free-days subscription, and Checkout then opens
  blank, which the app cannot detect.

**The confirmation hold** (early first fee).

- When Checkout reports success, `holdLiveBilling` stores the action's waiting line in the shared
  read store: "Confirming your payment…", with Checkout's `razorpay_payment_id`.
- **Confirming variants.** While a payment is confirming (the hold lasts, or a read reports the
  latest payment `authorized`), the shared read publishes the view's Confirming variant
  (`confirmingLiveBilling`), so Plan, the banner and the header offer no payment and no "If you do
  not pay". Free days and 3 days left show as Free days Confirming (row 7); Shop closed as Confirming
  with the same ended days (rows 8 and 8b), and Payment failed as Confirming after paid days;
  Stopped and AutoPay off keep their eyebrow and days without the Pay sentence, with "your ₹399
  payment is being confirmed." in the banner and "Shop plan" in the header. Settled views never
  change. Ending the hold, below, is decided on the view as read. `authorized` needs no hold, so it
  survives a reload; without the fields only the hold shows the variant.
- The hold lives in memory, per vendor and session, and is never persisted. It ends on a settled
  read, a read reporting the hold's payment failed, a reload, sign-out or a vendor change. It
  survives leaving Plan; back on Plan, the waiting line shows with **Check again**.
- A **settled read** is one that is neither a Confirming view nor offering a Checkout action
  (`isSettledView`). A changed view that still offers a payment, such as Free days turning into
  3 days left, does not end the hold.
- Plan polls every 5 s for up to 90 s while the hold lasts, including through Confirming views.
  Leaving Plan stops the poll, and it does not restart on return. After 90 s the Confirming status
  line stays with **Check again**.
- The chrome shows the same Confirming variant as Plan.
- **A failed payment** is known only from the requested `latest_payment_id` and
  `latest_payment_status` ([payment outcome gap](../API_GAPS.md#billing-read-gaps)), which
  `mapLiveLatestPayment` reads when present. When any read during the hold (poll, Check again, focus
  or another reread) names the hold's payment `failed`, the store ends the hold without telling other
  tabs, and Plan offers the action again with "Payment failed. Try again." under it. The store keeps
  that in memory until the next Checkout starts or the session or vendor changes; without the
  fields the hold behaves as above.

**Payments you made.** `LivePaymentsYouMade` reads the history when the shared read lands from a
subscription response whose content changed since the last good history read (a cancel response
included), after each successful `confirm`, and on its own Try again; otherwise it shows the kept
rows at once, so reopening Plan on an unchanged subscription sends no history request
(`TEMP(vendor-billing-reads)`). A newer reason drops the history read in flight. Its failure stays in its section with
Try again, beside any last rows. A shown event without a readable time is left out. `mapLiveBillingHistory` lists
events newest first and shows each once per type and payment ID, or per type and subscription ID
without a payment, because the development backend records some twice
([gap G](../API_GAPS.md#billing-gaps-al)). The titles are "Payment received",
"Plan stopped" (a cancellation requested while `ACTIVE`) or "AutoPay turned off" (one requested while
not `ACTIVE`, such as a legacy AutoPay-only subscription on dev), "AutoPay ended" (skipped after a Plan stop on that subscription), and
"Free days started" from the shared read's `trialStartedAt`. Other events, such as `SUBSCRIPTION_AUTHENTICATED`, are ignored. An amount
shows, in rupees, only when an event carries one; the app never infers it.

**Chrome.** `LiveShellBanner` shows the view's billing banner on every vendor page, Plan included.
Below it, `LivePlanBanner` shows "Share your shop link to get your first WhatsApp orders." to an open store only
while the vendor is on unpaid free days: before T, from the shared read's `trialEndsAt` (the
subscription's `trial_ends_at`, kept after subscribe), and while the view is Free days or 3 days
left. It is hidden while a payment confirms and once paid early, and goes at T's reread. Demo's `PlanBanner` (an open store on
the `FREE` plan) is not used, since the Live API has no free plan. `LiveHeaderButton` replaces the
plan pill with the view's header label. Both billing elements only link to Plan.

**Session-bound.** The read belongs to one vendor and one session. A change of the auth store's
user (sign-in, sign-out or a vendor switch) resets it, drops any response still on its way, and
ends the hold, so the next vendor on that browser never sees another vendor's billing.

**Demo in development uses the Live Plan.** Since 7 October 2026, demo mode in development shows
`LiveVendorPlan` and the Live billing chrome, read from the
[local Razorpay Test backend](#local-razorpay-test-backend-development-demo) instead of the Spring
API. The Live API never calls it. A production demo build keeps the simulated billing panel, and the
development preview is unchanged.

## Vendor platform billing preview

This section describes the production demo build's billing panel and the development preview only;
the [Live API](#vendor-platform-billing-live-api) does not use them.

| Concern | Owner | Boundary |
|---|---|---|
| Official script, subscription Checkout inputs, browser callback/failure/dismissal, teardown | `src/shared/payments/razorpay-checkout.ts` | No trial, pricing, eligibility, signature secret or access rules |
| App-facing status/configuration/verification submission contract | `src/shared/api/services/vendor-billing.service.ts` | Proposed four-operation interface and separate trial, authorisation, fee, cancellation and refund facts; not a generated HTTP contract |
| Proposed wire mapper and fixture service | `src/shared/api/mappers/vendor-billing.ts`, `src/shared/api/services/vendor-billing-fixture.service.ts` | Existing context mapper feeds every supplied scenario; mock acknowledgements and explicit reconciliation stay in memory. Demo and preview only |
| Shared context selection and refresh | `src/shared/api/services/vendor-billing-context.service.ts`, `src/modules/vendor/components/VendorAccountProvider.tsx`, `src/modules/vendor/lib/vendor-context-cache.ts` | Demo mode only: the production demo build's billing panel. Billing reads and simulated writes refresh one vendor-scoped context |
| Explicit development implementation | `src/shared/api/services/vendor-billing-preview.service.ts` | Test keys and inspected subscription schedule; real callbacks only become pending |
| Billing and trial presentation | `src/modules/vendor/components/VendorBillingPanel.tsx` | Renders service-provided access, trial, authorisation and payment independently |
| Development route and scenario controls | `src/modules/vendor/pages/VendorBillingPreviewPage.tsx` | DEV-only lazy route `/dev/vendor-billing`, outside auth and vendor-context gates |
| Plan page | `src/modules/vendor/pages/VendorPlanPage.tsx` | In a production demo build, the billing panel from the selected auth vendor, without usage against limits. In development demo mode, and with the Live API, the [Live Plan](#vendor-platform-billing-live-api) |
| Live billing banner | `src/modules/vendor/components/BillingStateBanner.tsx` | The billing banner the Live chrome renders |

The preview service is explicitly constructed rather than selected through `isLiveApi()`: an
environment-enabled Spring API cannot accidentally make these examples touch real vendor accounts.
Neither scenario controls nor browser callbacks change auth, cart, onboarding or production routes.
The parent remounts the billing panel when its service changes and passes the fixture `vendorId`.
The plan page keys its panel on the selected auth `vendorId`, never the public store slug.
Plan's former development controls, the sample-status override and the local Test Mode switch,
were replaced by the six-state prototype on 24 September 2026, which was itself removed on
7 October 2026 for the [local Razorpay Test backend](#local-razorpay-test-backend-development-demo).

### Local Razorpay Test backend (development demo)

Added 7 October 2026, replacing the six-state prototype and its helper protocol. In development
demo mode (`import.meta.env.DEV` set, `isLiveApi()` false), `usesLiveBilling()` is true, so Plan, the
rail chip, Settings and the console banner and header use the Live billing path unchanged.
`liveBillingService` then sends its six operations to `localBillingBackend`
(`local-billing-backend.service.ts`), which fetches `/__local_vendor_billing_test/api/v1/…`; Vite
proxies that to the helper on `127.0.0.1:4179`. Failures become `ApiError`s, so a `404` still reads
as "not live yet".

`scripts/vendor-billing-test-helper.mjs` serves the backend's billing routes in its envelope and
wire shape, backed by real Razorpay Test calls with the key, secret and plan in the git-ignored
`.env.billing-helper.local`. It follows the corrected reads of the
[backend brief](../VENDOR_BILLING_BACKEND_BRIEF.md#4-required-behavior-by-flow), not dev's gaps:

- **Free days:** subscribe creates a subscription with the plan price as an upfront `addons` item
  and `start_at` = T + one month. The read stays `TRIAL_ACTIVE` until the addon payment is
  captured, then `ACTIVE` with the period T → P. A free-days subscription still `created` at T is
  cancelled.
- **Stop the plan:** an immediate Razorpay cancel; `ACTIVE`, `cancel_at_period_end: true`, P kept,
  `next_billing_at: null`.
- **Keep shop open:** the old subscription is read closed, then a new addon subscription starts at
  old P + one month; the stopped read stays until its payment is captured.
- **After T, paid days or a halt:** an immediate-start subscription (`PAYMENT_PENDING` until
  captured), never reusing a free-days one.
- **Renewals:** only an invoice starting exactly at P extends P. Razorpay `pending` past P reads
  `PAST_DUE`; `halted` reads `HALTED`, and the helper cancels the subscription. A cancel from
  outside reads `CANCELLED` with P kept.
- **Confirm** checks the HMAC over `payment_id|subscription_id` (`401` on mismatch) and writes one
  `PAYMENT_AUTHORIZED` per payment. History carries `SUBSCRIPTION_CHARGED` with `amount` in rupees.

`BillingTestScenarios`, under Plan in development demo only, seeds the vendor through
`POST /dev/vendors/{id}/scenario`: Free days, 3 days left, free days ending in 5 minutes, free days
over, Paid, Stopped, AutoPay off, paid days over, renewal retrying and payment failed. A seed first
reads every Razorpay subscription the helper made for that vendor closed. Seeded paid days have no
Razorpay payment behind them; paying, stopping and keeping the shop open from a seeded state run
real Test Checkout unless a simulated outcome is chosen. The store defaults to the ignored
`vendor-billing-backend-store.local`.

Under Plan, "Payment outcome" chips (Real Test Checkout, Stay pending, Succeed in N s, Fail in N s)
cover what Test Checkout cannot produce; N is `BILLING_HELPER_SIMULATED_DELAY_MS` (default 5000).
`GET/POST /dev/vendors/{id}/simulation` reads and sets the choice, which is kept on the vendor record
across seeds. While one is chosen, subscribe creates a `sub_Sim…` subscription that never reaches
Razorpay, and a development-only stand-in for `window.Razorpay` pays it through
`POST …/simulation/pay`. That returns a callback signed like Checkout's, so the real success handler,
confirm, reconcile, mapper and poll path run. `POST …/simulation/deliver` settles a pending payment
now ("Deliver now"). The helper scripts Razorpay's objects from the stored payments and the current
time, with no timers: an upfront addon (free days, Keep shop open) pending is `authenticated`, invoice
`issued`, payment `authorized`; success makes the invoice `paid` and the payment `captured`, the
subscription staying `authenticated`; an immediate start stays `created` until capture, then turns
`active` with the period from the payment time. A failed payment leaves the subscription unchanged,
to be retried on it; after a failed free-days fee the read reports `razorpay_status: created`, so it
is plain free days. Every read also carries the requested `latest_payment_id` and
`latest_payment_status` for the latest simulated payment on the vendor's current subscription
(`authorized` while pending, then `captured` or `failed`); seeded states and real Test Checkout
subscriptions report both `null`. This exists only in development demo mode; in Live API mode the backend's billing
APIs serve every read and write and neither the helper nor the stand-in is involved.
