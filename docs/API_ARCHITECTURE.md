# API architecture

How this frontend talks to the backend. Written for whoever is adding the next endpoint,
wiring up the next page, or debugging why a call behaves oddly.

The API-package baseline was verified against `integration` at commit `ff995c1`, after the
`@mithra/api-client` merge (PR #16, `ac4aecb`).

Updated on 2026-09-01 for landing-page location-based store discovery, as well as the
vendor-onboarding account service, resume-step-sized entry hydration, authenticated measurement
details, explicit demo/sample isolation, and privacy-filtered local draft recovery.

Companion docs: [`API_GAPS.md`](./API_GAPS.md) (endpoints the backend doesn't have yet),
[`SESSION.md`](./SESSION.md) (JWT lifecycle + the XSS posture of localStorage tokens).

**How to read this:** §1 is *why* the layering exists, §2 is *where* every file lives, §3 is
*what* each piece does, §4–§6 are *how* things actually run, §7 is the playbook for adding
your own endpoint. §9 is the list of traps that will otherwise cost you an afternoon.
Per-domain behavior is in `docs/api/`, indexed at the end of §3.3.

---

## 1. WHY there are two layers

A single service layer would have to do four unrelated jobs at once: speak HTTP, stay in sync
with the backend's OpenAPI spec, fall back to fixtures when there's no backend, and reshape
backend payloads into what the UI renders. Those change for different reasons and at
different rates, so they're split:

| Layer | Lives in | Changes when… | Knows about |
|---|---|---|---|
| **1. Transport + typed API** | `packages/api-client/` (`@mithra/api-client`) | the **backend** changes | HTTP, auth headers, refresh, the OpenAPI schema |
| **2. App services** | `src/shared/api/services/` | the **UI** changes | demo fixtures, view-model shapes, `Store`/`CustomerOrder` types |

Layer 1 is a standalone package precisely so it carries **no** React and no app types — it
could be dropped into a second app (a vendor admin, a native shell) unchanged. Layer 2 is
where this specific app's opinions live: demo mode, and the mapping from the backend's
inconsistent wire format to the types our components expect.

Layer 2 services call Layer 1's domain wrappers, not its raw primitives (`apiGet`/`apiPost` and
friends); a missing route or request option is added to the wrapper. Vendor onboarding also runs the
results through strict mappers, and auth uses package auth functions. The one exception is the
development-only `local-billing-backend.service.ts`, which calls `fetch()` through the local Vite
proxy. Generated operation types do not consistently flow through these services. Names still exist
in both layers with different signatures, and changing one does not automatically change the other:
trace the caller and import before editing.

### The one import rule

App code imports from **`@/shared/api`** — never from `@mithra/api-client` directly.

`src/shared/api/index.ts` is the façade: it re-exports the package's primitives *and* the
app's own services from one place. Today nothing under `src/` outside `src/shared/api/`
imports the package directly, and keeping it that way means the package can be swapped or
restructured without touching a single page.

```ts
import { catalogService, getErrorMessage, isLiveApi } from '@/shared/api'
```

---

## 2. WHERE everything lives

### Layer 1 — `packages/api-client/`

```
packages/api-client/
  openapi.json              # fetched from backend Swagger — generated, do not hand-edit
  scripts/fetch-openapi.mjs # the fetcher
  src/
    schema.d.ts             # generated from openapi.json — do not hand-edit
    client/                 # transport: axios, tokens, refresh, errors, config
      config.ts             #   baseURL / timeout / onUnauthorized
      http.ts               #   axios instance + interceptors + apiGet/apiPost/...
      refresh.ts            #   single-flight token refresh
      tokens.ts             #   localStorage token store
      errors.ts             #   ApiError + normalisation
      types.ts              #   ApiEnvelope, RequestConfig, ...
      index.ts
    services/               # one file per backend domain, built on client/
      auth.ts  vendors.ts  catalog.ts  cart.ts  orders.ts  users.ts
      storefront.ts  subscriptions.ts  platform.ts  social.ts  admin.ts
      billing.ts            #   vendor platform billing (Live API)
      index.ts
    index.ts                # package entry — re-exports schema + client + services
```

### Layer 2 — `src/shared/api/`

```
src/shared/api/
  index.ts                  # THE façade — import from here
  config.ts                 # adds the demo/live `useApi` flag on top of the package config
  mode.ts                   # isLiveApi()
  useApiError.ts            # small error-state hook for pages
  fixtures/
    vendor-dashboard.ts     # demo payloads in backend WIRE shape, not view models
    live-billing-wire.ts    # Live API billing test responses in wire shape
    platform-catalog.ts     # demo administrator's sample platform catalog, wire shape
    platform-vendors.ts     # demo administrator's sample vendors, wire shape
    demo-state.ts           # mutable in-memory demo state, including each store's catalog
    vendor-catalog.ts       # demo catalog reads/writes over demo-state, answering as the backend does
    vendor-customers.ts     # demo customers (more than 5, so search and 5/20 paging work)
  mappers/
    vendor.ts               # vendor wire payload → app view-model
    vendor-dashboard.ts     # vendor dashboard wire payloads → dashboard view-models
    vendor-onboarding.ts    # strict setup reference/account mapping + request mappers
    live-billing.ts         # Live API subscription read → billing view
    platform-catalog.ts     # tolerant platform page/product/stats/category mapping (admin)
    platform-vendors.ts     # tolerant platform vendor list and total mapping (admin)
    vendor-profile-create.ts # created vendor id/message and safe create-failure lines
    vendor-customers.ts     # tolerant vendor customers page mapping
  services/                 # the demo/live service layer
    auth.service.ts  catalog.service.ts  cart.service.ts  orders.service.ts
    vendor.service.ts  vendor-orders.service.ts  vendor-products.service.ts
    vendor-customers.service.ts # vendor/managed-store customers (search + paging)
    vendor-onboarding.service.ts # public references + setup account reads/writes (Demo catalog branches)
    live-billing.service.ts # Live API billing reads and writes
    platform-products.service.ts   # admin: platform products: list, stats, details, save, photo
    platform-categories.service.ts # admin: platform categories, business types, category edits
    platform-vendors.service.ts    # admin: vendor list, total, and profile create
    admin-catalog-import.service.ts # admin: catalog import template download, vendor lookup, CSV upload
    platform-request.ts            # admin: request config type + demo page slice
    index.ts
  client.ts   errors.ts   tokens.ts   types.ts    # ← thin re-export shims only
```

> **`client.ts`, `errors.ts`, `tokens.ts`, `types.ts` contain no logic.** Each is a ~10-line
> re-export from `@mithra/api-client`. `client.ts` backs the façade's primitive exports and the
> `unwrapData` import in two services. If you open `src/shared/api/client.ts` looking
> for the HTTP implementation, you want `packages/api-client/src/client/http.ts` instead.

### "Which file do I open?"

| I want to… | Open |
|---|---|
| Change how requests are sent / headers attached | `packages/api-client/src/client/http.ts` |
| Change the base URL or timeout | `packages/api-client/src/client/config.ts` |
| Change token storage or refresh behaviour | `client/tokens.ts`, `client/refresh.ts` |
| Change how errors become user-facing text | `client/errors.ts` (`getErrorMessage`) |
| Add a typed call to a new backend endpoint | `packages/api-client/src/services/<domain>.ts` |
| Add demo-mode fallback or view-model mapping | `src/shared/api/services/<x>.service.ts` |
| Fix a wire-format quirk (`business_name` vs `name`) | the matching file in `src/shared/api/mappers/` |
| Change what a page renders while loading | the page itself — it owns its own state |
| Change login / logout / session behaviour | `src/shared/auth/store/auth-store.ts` |

### How the package is linked

Two mechanisms, both present:

- **npm dependency:** `"@mithra/api-client": "file:packages/api-client"` in `package.json`.
- **Path alias:** `@mithra/api-client` → `packages/api-client/src/index.ts` in both
  `vite.config.ts` and `tsconfig.app.json`.

The alias means imports resolve to **raw TypeScript source** — there is no build step for the
package, and edits to it are picked up by `vite dev` immediately.

---

## 3. WHAT each piece does

### 3.1 Transport core (`packages/api-client/src/client/`)

| File | Job |
|---|---|
| `config.ts` | Module-level config singleton: `baseURL`, `timeoutMs` (15 s), `onUnauthorized`, `onForbidden`; `configureApiClient` changes only the settings it is given. `getApiBaseUrl()` reads `VITE_API_BASE_URL`, falling back to the hardcoded QA API URL. |
| `http.ts` | Creates the Axios instance and both interceptors (`getHttp()` rebuilds it after `configureApiClient`); exports the `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` primitives plus `apiRequest`, `unwrapData`, `getHttp`, `resetHttpClient`. |
| `refresh.ts` | `refreshAccessToken()` — single-flight refresh against `POST /v1/auth/refresh`. |
| `tokens.ts` | localStorage token store, keys `mithra_access_token` / `mithra_refresh_token`. All access is try/catch-wrapped so SSR/private-mode never throws. |
| `errors.ts` | `ApiError` + `toApiError` / `getErrorMessage` / `apiErrorFromResponse` / `assertApiSuccess`, plus a pluggable logger (`setApiErrorLogger`). |
| `types.ts` | `ApiEnvelope<T>`, `RequestConfig`, `TokenPair`, `AuthTokensResponse`, `HttpMethod`. |

**`RequestConfig` flags** (`client/types.ts:24-33`) — the options that carry transport behaviour:

- `timeoutMs` — replaces the timeout for one request. `FormData` uploads get at least 60 s without it.
- `skipAuth` — don't attach the `Authorization` header. Use for genuinely public endpoints
  (storefront/catalog reads). Also suppresses the 401-refresh path.
- `skipRefresh` — don't attempt refresh-and-retry on a 401. Used by sign-out, so a dead
  session can't trigger `401 → refresh → fail → logout` recursion.
- `responseType` — optional `'json' | 'text' | 'blob'` passed through to Axios for non-JSON payloads
  such as CSV downloads (`'text'`).

**Error logging** (`client/errors.ts`) — a request the app aborted (`ERR_CANCELED`, `AbortError`)
is kind `'cancelled'` and is never logged; timeouts are `'timeout'` and are. `toLoggableApiError`
adds a one-line `summary` and masks query values, and phone numbers, long numbers, emails/UPI IDs
and tokens in free text, on top of the key-based redaction.

**JSON error-string parsing** (`client/errors.ts`) — when a request uses `responseType: 'text'`,
error payloads arrive as strings rather than parsed objects. `messageFromBody`, `toApiError`,
`apiErrorFromResponse`, and `assertApiSuccess` parse JSON-object strings (stripping an optional
UTF-8 BOM) before reading `user_message`, `failure_reason`, `reason_code`, or `success: false`.

**`unwrapData(res)`** — the backend wraps most responses as `{ data: … }`. `unwrapData`
returns `res.data` when a `data` key is present and the value unchanged otherwise, so it's
safe on both shapes. List endpoints additionally come back as either a bare array *or* a
paged `{ content: [] }` — services handle that themselves (see `catalog.service.ts:24-28`).

**`assertApiSuccess(data, path)`** (`client/errors.ts:294`) runs on **every** successful
response. If the envelope contains `success: false`, it throws an `ApiError` even though HTTP
said 200 — inferring a status from the payload's `status`/`reason_code` string (`unauthorized`
→ 401, `forbidden` → 403, `not_found` → 404, `valid…` → 422, else 400). If you're ever
puzzled by a 200 response landing in your `.catch()`, this is why.

### 3.2 Typed services (`packages/api-client/src/services/`)

One object per backend domain, all thin wrappers over the primitives above.

| File | Service | Covers |
|---|---|---|
| `auth.ts` | `authService` | `requestOtp`, `verifyOtp`, `refreshToken`, `getProfile`, `signOut`. OTP-first — no email/password. |
| `vendors.ts` | `vendorsService` | Vendor CRUD, status/approval, checkout options, products/SKUs, categories, service area, customers, search, business-type update, context, storefront save, and go-live. Its protected setup methods back the live vendor-onboarding workflow. `list` backs the admin Vendors list (see [Admin platform vendors](./api/admin-and-managed-setup.md#admin-platform-vendors)); `getCustomers` (`mobile`, `page_number`, `page_size`, `AbortSignal`) backs the Customers screen shared by vendors and managed stores. |
| `catalog.ts` | `catalogService`, `platformCatalogService` | Platform-wide categories and business types; category-scoped product CRUD. Public onboarding reads accept generated query types plus `AbortSignal`. `platformCatalogService` holds the admin dashboard's authenticated calls (category list and read, one category's products with the admin filters, product stats, product details and update, platform product photo upload, category image upload and update); see [Admin platform catalog](./api/admin-and-managed-setup.md#admin-platform-catalog). |
| `cart.ts` | `cartService` | `get`, `clear`, `addItem`, `upsertItem`, `updateItemQty`, `removeItem` — all under `/v1/vendors/{vendorId}/cart`. |
| `orders.ts` | `ordersService` | `create`, `createFromCart`, vendor-scoped list/update/cancel/tracking, user order history. |
| `users.ts` | `usersService` | Profile, mobile/address updates, dashboard, history, preferences, subscriptions. |
| `storefront.ts` | `storefrontService` | Public storefront payload by numeric ID or string identifier, paginated storefront products, and delivery-eligibility check (all `skipAuth`). Exports the `Storefront*` types. |
| `subscriptions.ts` | `subscriptionsService` | Vendor subscriptions, SKU-level plans, platform plans. |
| `platform.ts` | `platformService`, `imagesService`, `pricesService`, `courierService` | FAQs, authenticated measurement list/detail reads, SKU pricing, vendor image upload, courier admin. |
| `billing.ts` | `vendorBillingService` | Vendor platform billing: the subscription read, subscribe, `confirm`, cancel and history under `/v1/vendors/{vendorId}/subscription`, and the paid plans list `GET /v1/subscription-plans`. See [Live API billing](./api/vendor-dashboard-and-billing.md#vendor-platform-billing-live-api). |
| `social.ts` | `socialService` | Social OAuth connect/callback, profile/media sync. |
| `admin.ts` | `adminService` | Bulk catalog/vendor import, catalog summary/delete, `downloadCatalogTemplate` (`GET /v1/admin/vendors/catalog-import/template`, `Accept: text/csv`, `responseType: 'text'`, `AbortSignal`), and `importCatalogCsv(vendorId, body: FormData, config?)` (`POST /v1/admin/vendors/{vendorId}/catalog-import`, optional `AbortSignal`). |

### 3.3 App services (`src/shared/api/services/*.service.ts`)

The established services have two jobs: **demo-mode fallback** and **payload → view-model mapping**.
An illustrative demo/live skeleton is:

```ts
export async function listStores(query?: string): Promise<Store[]> {
  if (!isLiveApi()) {
    await delay()
    return STORES            // ← demo path: fixtures or localStorage
  }
  const res = await vendorsService.searchShops()  // ← live path, through the package wrapper
  return unwrapData(res).map(mapVendorToStore)
}
```

**Write both paths, always.** A live-only function silently returns `undefined` in demo mode,
which is the default — so the bug shows up as an empty screen, not an error.

| File | Exposes | Demo source | Live endpoint(s) |
|---|---|---|---|
| `auth.service.ts` | `requestOtp`, `verifyOtp`, `login`, `register`, `getProfile`, `signOut` | `shared/auth/api/demo-auth.ts` (in-memory `DEMO_USERS`); demo OTP is **`1234`** | `/v1/auth/*`. `login`/`register` are email+password and **throw in live mode** — see §5. In demo, `signOut` only clears local tokens and `getProfile` answers with no data. |
| `catalog.service.ts` | `listStores`, `listNeighbourhoodShops`, `listLandingStores`, `getStore` | `modules/storefront/data/catalog.ts` (`STORES`, `getStoreById`) | Landing uses public `GET /v1/home`. Neighbourhood Market uses public `GET /v1/vendors/shops`. Shop pages use `/v1/vendors/{id}` and `/v1/vendors/{id}/products`. Landing rows use `mapLandingStore`; shop rows use `mapVendorToStore` |
| `orders.service.ts` | `placeOrder`, `listMyOrders`, `listMyOrdersPage`, `getMyOrder`, `getCustomerProfile` | localStorage `md-customer-orders` | `POST /v1/orders/from-cart` (live checkout; `POST /v1/orders` is unimplemented), `GET /v1/users/{userId}/orders/history/paged` (`page` + `size`, default 20), `GET /v1/users/{userId}/orders/{orderId}`, `GET /v1/users/{userId}` (checkout name prefill; Demo returns nothing) |
| `vendor.service.ts` | `getVendorInsights`, `getVendorStoreProfile` | wire-shaped fixtures in `shared/api/fixtures/vendor-dashboard.ts` | `GET /v1/users/{userId}/dashboard` (vendor figures, keyed on the **user** id) and `GET /v1/vendors/{id}` (Settings editor is not built; profile PUT caveats live in [API_GAPS.md](./API_GAPS.md#approved-store-profile-updates)) |
| `vendor-orders.service.ts` | `listVendorOrders`, `getVendorOrder`, `advanceVendorOrder`, `cancelVendorOrder`, `setVendorOrderPaymentStatus` | same fixtures | `GET /v1/vendors/{vendorId}/orders/` (paginated `result` container; forwards `mobile_no`, `start_date`, `end_date`, `order_status`, `page`, `size` and an `AbortSignal`), `GET /v1/vendors/{vendorId}/orders/{orderId}/items` for full Order Detail (Demo names the opened sample vendor on its orders), `POST /v1/vendors/{vendorId}/orders/bulk-status-update` (one order, one status step per request), `PATCH /v1/vendors/{vendorId}/orders/{orderId}/cancel`. The payment record sends no request: Live API keeps it on the device. The screens hide all three writes while `VENDOR_ORDER_WRITES_ENABLED` is false (`TEMP(vendor-orders-read-only)`) |
| `vendor-customers.service.ts` | `vendorCustomersService.list` | `fixtures/vendor-customers.ts` (more than 5 customers; mobile search and 5/20 paging) | `GET /v1/vendors/{vendorId}/customers` through the package's `vendorsService.getCustomers`, mapped by `mappers/vendor-customers.ts` |
| `vendor-subscriptions.service.ts` | `listVendorSubscriptions` | same fixtures, with wire-shaped rows covering each supported filter | `GET /v1/vendors/{vendorId}/subs` (read-only, server-filtered, paginated `result` container) |
| `vendor-products.service.ts` | `listVendorSizes`, `updateSizePrice`, `getProductDetails`, `updateProductDetails` | The store's [Demo catalog](./api/admin-and-managed-setup.md#demo-catalog), shared with setup | `GET /v1/vendors/{vendorId}/products/skus` (**not** `/products`, which carries no price), `PUT /v1/sku/price/{price_id}`, `GET`/`PATCH /v1/vendors/{vendorId}/products/{product_id}` |
| `vendor-images.service.ts` | `getImage`, `uploadImage` (logo, banner); `getProductImage`, `uploadProductImage` | Logo/banner and product photos: in-memory object URLs in `demo-state.ts`, kept for the tab | `GET`/`POST /v1/vendors/{vendorId}/images`; see [vendor setup images](./api/vendor-onboarding.md#vendor-setup-images) and [vendor product photos](./api/storefront-and-catalog.md#vendor-product-photos) |
| `cart.service.ts` | `get`, `clear`, `addItem`, `setItemQty`, `removeItem` | Service returns empty snapshots/no-ops; cart orchestration mutates Zustand locally | `/v1/vendors/{vendorId}/cart/*`, mapped by `mapCartPayload`; called by storefront `cart-actions.ts` |
| `live-billing.service.ts` | `liveBillingService` | In development, the [local Razorpay Test backend](./api/vendor-dashboard-and-billing.md#local-razorpay-test-backend-development-demo); a production demo build routes Plan to the billing panel instead | The package's `vendorBillingService`; see [Live API billing](./api/vendor-dashboard-and-billing.md#vendor-platform-billing-live-api) |
| `vendor-onboarding.service.ts` | Public catalog reads plus vendor setup account reads and writes | Wire-shaped vendor-context fixture mounts the console; catalog reads and writes use the store's [Demo catalog](./api/admin-and-managed-setup.md#demo-catalog). The vendor's own wizard still uses the explicitly selected sample catalog | Package `catalogService`, `vendorsService`, and `platformService`; strict mappers normalize references, account resources, checkout options, and measurements |
| `admin-catalog-import.service.ts` | `adminCatalogImportService` (`downloadTemplate`, `lookupVendor`, `importCsv`), `resetDemoCatalogImports`, `CATALOG_IMPORT_TEMPLATE_FILENAME` | Built-in 8-column starter CSV with 3 rows; fixture vendor lookup; client-side RFC-4180 CSV simulator with in-memory idempotency | `GET /v1/admin/vendors/catalog-import/template`, `GET /v1/vendors/{vendor_id}`, `POST /v1/admin/vendors/{vendorId}/catalog-import` |

In Live API mode, the onboarding service reads the platform catalog and uses vendor-scoped account
reads and writes. In Demo mode, `getVendorContext` returns a wire-shaped completed-account fixture
through `mapVendorContext`, which lets the vendor console mount without a backend request, and the
catalog functions answer from the [Demo catalog](./api/admin-and-managed-setup.md#demo-catalog). The vendor's own setup wizard
still never mounts the account-catalog readers in Demo mode: it waits for the vendor to explicitly
select the reserved-negative-ID sample catalog, then answers from module-local sample data. It never
silently converts a live failure into sample data. A persisted sample draft carried into Live API
mode is blocked at Continue because its synthetic IDs cannot reach an account.

Domain behavior for these services lives in four documents:

| Document | Covers |
|---|---|
| [Vendor onboarding](./api/vendor-onboarding.md) | [Vendor setup images](./api/vendor-onboarding.md#vendor-setup-images), [Approved-store settings (Step 9)](./api/vendor-onboarding.md#approved-store-settings-step-9), [Vendor setup account hydration](./api/vendor-onboarding.md#vendor-setup-account-hydration), [Vendor setup sizes (Step 6)](./api/vendor-onboarding.md#vendor-setup-sizes-step-6) |
| [Storefront and catalog](./api/storefront-and-catalog.md) | [Storefront cart](./api/storefront-and-catalog.md#storefront-cart), [Storefront customer orders](./api/storefront-and-catalog.md#storefront-customer-orders), [Vendor product photos](./api/storefront-and-catalog.md#vendor-product-photos), [Vendor product details](./api/storefront-and-catalog.md#vendor-product-details) |
| [Admin and Managed Setup](./api/admin-and-managed-setup.md) | [Admin platform catalog](./api/admin-and-managed-setup.md#admin-platform-catalog), [Admin platform vendors](./api/admin-and-managed-setup.md#admin-platform-vendors), [Admin catalog import](./api/admin-and-managed-setup.md#admin-catalog-import), [Demo catalog](./api/admin-and-managed-setup.md#demo-catalog), [Managed Setup](./api/admin-and-managed-setup.md#managed-setup) |
| [Vendor dashboard and billing](./api/vendor-dashboard-and-billing.md) | [Vendor dashboard reads](./api/vendor-dashboard-and-billing.md#vendor-dashboard-reads), [Vendor platform billing: Live API](./api/vendor-dashboard-and-billing.md#vendor-platform-billing-live-api), [Vendor platform billing preview](./api/vendor-dashboard-and-billing.md#vendor-platform-billing-preview) |

### 3.4 The demo/live switch

```ts
// src/shared/api/mode.ts
export function isLiveApi() {
  return getClientConfig().useApi
}
```

`getClientConfig().useApi` is the runtime override when one is set, otherwise `isApiEnabled()`
(`src/shared/api/config.ts`), which is true only when `VITE_USE_API` is exactly `'true'` or `'1'`.

`configureApiClient({ useApi: true | false })` sets the override in either direction.
`configureApiClient({ useApi: undefined })` removes it, and a call without the `useApi` key leaves it
as it is.

---

## 4. HOW a request runs, end to end

Following `catalogService.getStore('42')` in live mode:

1. **Page** calls the app service (`src/shared/api/services/catalog.service.ts`).
2. **Mode gate** — `isLiveApi()` is true, so the demo branch is skipped.
3. **Package wrapper** — `storefrontService.get('42')` calls
   `apiGet('/v1/vendors/42/storefront', { skipAuth: true })`.
4. **Instance** — `getHttp()` lazily builds the Axios singleton on first use, reading `baseURL`
   and `timeoutMs` from the config module.
5. **Request interceptor**:
   - if the body is `FormData`, the `Content-Type` header is **deleted** so the browser can set
     `multipart/form-data` with the correct boundary — this is what makes image upload work;
   - unless `skipAuth`, attaches `Authorization: Bearer <mithra_access_token>` — refreshing
     first when `isAccessTokenExpired()` says the stored token has already expired, so an
     idle return does not spend a doomed request to discover it (see the
     [session lifecycle](./SESSION.md#lifecycle)).
6. **Response interceptor** — this public request skips authenticated refresh/retry. Protected
   calls use the shared refresh, retry, and credential-failure rules in the session lifecycle.
   Errors leave the transport normalized through `toApiError`.
7. **Envelope check** — `assertApiSuccess` throws if the payload says `success: false` (§3.1).
8. **Unwrap + map** — `unwrapData(res)` peels `{ data: … }`; `mapVendorToStore` turns the
   storefront details into the app's `Store` type with an initially empty product list.
9. **Page** sets state and renders.

Products load separately through `catalogService.listStoreProducts`, which calls the package's
paginated `/v1/vendors/{vendorId}/storefront/products` wrapper and maps the result. The product
detail page calls `storefrontService.getProduct`, which is one product object and its variants,
not that page envelope.

---

## 5. HOW auth and tokens work

The package owns transport and token handling. App `auth.service.ts` maps the verified backend
identity into a session, and `auth-store.ts` coordinates application state through `applySession`
and `clearSession`. `AppProviders` configures callbacks, restores the session, and wires feature
cleanup. Persisted credentials belong to the API token store; `md-auth` persists identity only.

Read [SESSION.md](./SESSION.md) before changing OTP, roles, refresh, logout, route gates, or
session-owned storage. It owns the implemented lifecycle, failure behavior, authorization limits,
and the separately marked target session model. Human login instructions and demo credentials
live in [README.md](../README.md#authentication-status).

---

## 6. HOW to call the API from a component

There is **no** React Query, SWR, or data context in this app — confirmed, not an oversight.
Pages or their hooks own `loading` / `error` / `data` state. An illustrative component read is:

```tsx
const [store, setStore] = useState<Store | null>(null)
const [loading, setLoading] = useState(true)
const [error, setError] = useState('')

useEffect(() => {
  let cancelled = false
  setLoading(true)
  setError('')
  void catalogService
    .getStore(storeId)
    .then((data) => { if (!cancelled) setStore(data) })
    .catch((err) => { if (!cancelled) setError(getErrorMessage(err, 'Could not load store')) })
    .finally(() => { if (!cancelled) setLoading(false) })
  return () => { cancelled = true }
}, [storeId])
```

Three non-negotiables:

- **The `cancelled` flag.** Without it, a fast route change sets state on an unmounted page.
- **`getErrorMessage(err, fallback)` in every `catch`.** It's the single place that turns an
  `ApiError`, a network failure, or an arbitrary thrown value into user-facing text.
- **Real dependency arrays.** `react-hooks/exhaustive-deps` is an **error**, not a warning.

Optionally, `useApiError()` (`src/shared/api/useApiError.ts`) wraps the error half of that
boilerplate — it returns `{ error, setError, capture, clear }` where `capture(err, fallback)`
runs `getErrorMessage` for you. It's a convenience, not the house style; most pages still use
plain `useState`.

State management now includes three Zustand stores: `useAuthStore`, `useCartStore`, and the
feature-local `useOnboardingStore`. The onboarding store keeps private fields in volatile memory and
persists only a versioned, validated safe draft through `onboardingDraftAdapter`. Writes use one
1200 ms trailing timer followed by `requestIdleCallback` (with a timeout fallback), plus immediate
flushes on step transitions, completion, and page hiding. It deliberately does not use Zustand's
per-mutation persistence middleware. The safe snapshot excludes phones, OTP digits, payment
credentials, files, object URLs, tokens, vendor IDs, and backend error bodies. A newer revision
from another tab is merged in silently, field by field
([SESSION.md](./SESSION.md#onboarding-draft-format-and-sync)).

The onboarding catalog hooks separately use a bounded module-memory result cache keyed by reference
kind, Live/Sample provenance, query, and parent ID. Business-type keys additionally include the
committed query, page size, sort field, and sort order so a six-record `id:ASC` result cannot collide
with a different request contract. Successful accumulated pages are reused on remount, while failed
pages are never cached and retries still go to the service. This cache also clears on reload and
stores no vendor input. There is no React Query, SWR, or shared server-state store.

---

## 7. HOW to add a new endpoint

1. **Confirm it exists.** Check `packages/api-client/openapi.json`, re-sync if stale (§8), and
   check [`API_GAPS.md`](./API_GAPS.md) for endpoints known to be missing.
2. **Add the typed call** to the matching file in `packages/api-client/src/services/`, copying
   the shape of its neighbours — a thin wrapper over `apiGet`/`apiPost` typed against
   `ApiEnvelope`. New domain? New file, exported from `services/index.ts`. Mark genuinely
   public endpoints `{ skipAuth: true }`.
3. **Add the app service** in `src/shared/api/services/` *if* the UI needs demo-mode fallback
   or view-model mapping — which it usually does. For ordinary app surfaces, write **both**
   branches: demo (fixtures under `src/modules/*/data/`, or an `md-*` localStorage key for mutable
   state) and live. A live-first feature such as onboarding must make any sample mode an explicit,
   labelled user choice. Export the service from `services/index.ts` so it reaches the
   `@/shared/api` façade.
4. **Normalise wire quirks** in `src/shared/api/mappers/`, not in the page.
5. **Call it from the component** with the §6 pattern.
6. **Verify:** `npm run typecheck && npm run lint && npm run test`. Vitest runs both Node tests and
   jsdom component tests ([TESTING.md](./TESTING.md)); there is no end-to-end runner, so also exercise
   UI behavior in both modes by flipping `VITE_USE_API`.
7. **If the backend isn't ready,** add a row to `API_GAPS.md` describing the gap and your
   interim workaround, so it's findable when the endpoint lands.

**Don't** call `apiGet('/v1/…')` straight from a page or component. It bypasses the typed
layer, skips demo mode (so the page breaks under the default config), and scatters endpoint
paths across the UI.

---

## 8. Reference

### Commands

```bash
npm install
cp .env.example .env
npm run dev          # http://localhost:5173
npm run typecheck    # tsc -b
npm run lint         # eslint src
npm run build        # tsc -b && vite build
```

```bash
npm run fetch:openapi   # GET the backend Swagger → packages/api-client/openapi.json
npm run generate:api    # openapi-typescript → packages/api-client/src/schema.d.ts
npm run sync:api        # both
```

`openapi.json` and `schema.d.ts` are **generated** — never hand-edit them. Re-run after any
backend change and commit the diff.

### Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Backend base URL | `https://qa-api.mithradirect.com/api` — also hardcoded as the fallback in `getApiBaseUrl()`, so an unset var silently points at QA |
| `VITE_USE_API` | `'true'`/`'1'` → live API; anything else → demo mode | **`false`** in both `.env` and `.env.example` — the app runs on fixtures unless you change this |
| `VITE_APP_ENV` | General environment label | `development` |
| `OPENAPI_URL` | Overrides the Swagger URL `fetch-openapi.mjs` pulls | `https://qa-api.mithradirect.com/api/v3/api-docs` |

`VITE_SAMPLE_VENDOR_ID` is referenced in `API_GAPS.md` as a workaround but is **not read by
any code in this repo** — treat it as a proposal, not a supported knob.

### localStorage keys

| Key | Owner | Holds |
|---|---|---|
| `mithra_access_token` / `mithra_refresh_token` | `client/tokens.ts` | the tokens requests actually use |
| `md-auth` | `useAuthStore` | persisted `{ user }` for UI restore; legacy tokens are ignored |
| `md-cart` | `useCartStore` | vendor-scoped lines and summaries; live API snapshots or local demo state |
| `md-delivery-location` | `shared/lib/customer-location.ts` | the latest delivery label, service area, latitude, and longitude shared across customer routes |
| `md-delivery-location-photon-confirmation` | landing location module | matching validation provenance; Live landing discovery ignores legacy/shared coordinates without it |
| `md-customer-orders` | demo services | mutable demo-mode state. The vendor dashboard keeps none: its demo data is read-only wire-shaped fixtures, so `md-vendor-orders` and `md-vendor-products` no longer exist |
| `md-vendor-onboarding-draft-v3` | `onboardingDraftAdapter` | schema-version-5 safe wizard draft (version 4 read and migrated), owner ID, each unsaved field's edit time and safe saved value, and optional same-browser preview snapshot; no phone/OTP, payment credentials, WhatsApp numbers, tokens, files, or object URLs |

Onboarding phone/OTP/order and support WhatsApp values, UPI and bank-account details, files, and
object URLs remain in memory. The browser draft is crash/reload recovery only, not authenticated
server persistence or a public storefront. The `mapStorefrontConfigRequest` mapper aligns the typed
draft with `SaveStorefrontConfigRequest`: it adds the `+91` country code to the national ten-digit
order and support WhatsApp numbers and rejects local image URLs. Live account setup calls it through
`vendorOnboardingService.saveStorefront`; demo and sample flows only save the private preview.

---

## 9. Traps and rough edges

- **Two `catalogService`s, two `cartService`s.** Same names, different layers, different
  signatures. Confirm your import path.
- **Demo mode is the default.** `VITE_USE_API=false` ships in `.env.example`. A live-only service
  function fails as an empty screen, not an error.
- **A 200 can throw.** `assertApiSuccess` rejects any envelope with `success: false` — §3.1.
- **After login the live cart is always replaced from the server** — see [Storefront cart](./api/storefront-and-catalog.md#storefront-cart).
- **`useAuthStore.login`/`register` are demo-only service actions.** The login screens use OTP;
  see [authentication status](../README.md#authentication-status).
- **Tokens are readable by JavaScript.** localStorage is an interim choice; any XSS is a
  session compromise. `SESSION.md` covers the intended migration to httpOnly cookies.
- **Storefront details and products load separately.** App `catalogService.getStore` uses the
  package storefront wrapper and returns an initially empty product list. Use `listStoreProducts`
  for the paginated catalog; the initial `Store.products` value does not establish an empty catalog.
