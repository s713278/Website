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

Layer 2 services currently mix calls to Layer 1's raw primitives (`apiGet`/`apiPost`) with calls to
its domain wrappers. Catalog uses package storefront/vendor wrappers; vendor onboarding uses package
catalog/vendor/platform wrappers and strict mappers; auth also uses package auth functions. Generated
operation types do not consistently flow through these services. Names still exist in both layers
with different signatures, and changing one does not automatically change the other: trace the caller
and import before editing.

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
      legacy.ts             #   flat back-compat wrappers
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
    vendor-customers.ts     # tolerant vendor customers page mapping
  services/                 # the demo/live service layer
    auth.service.ts  catalog.service.ts  cart.service.ts  orders.service.ts
    vendor.service.ts  vendor-orders.service.ts  vendor-products.service.ts
    vendor-customers.service.ts # vendor/managed-store customers (search + paging)
    vendor-onboarding.service.ts # public references + setup account reads/writes (Demo catalog branches)
    live-billing.service.ts # Live API billing reads and writes
    platform-products.service.ts   # admin: platform products: list, stats, details, save, photo
    platform-categories.service.ts # admin: platform categories, business types, category edits
    platform-vendors.service.ts    # admin: every vendor (paged, searchable; Demo-only state filters) + vendor total
    admin-catalog-import.service.ts # admin: catalog import CSV template download
    platform-request.ts            # admin: request config type + demo page slice
    index.ts
  client.ts   errors.ts   tokens.ts   types.ts    # ← thin re-export shims only
```

> **`client.ts`, `errors.ts`, `tokens.ts`, `types.ts` contain no logic.** Each is a ~10-line
> re-export from `@mithra/api-client`, kept so the older `import … from '../client'` paths
> inside `services/*.service.ts` still resolve. If you open `src/shared/api/client.ts` looking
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

> **`pnpm-workspace.yaml` is vestigial.** It's committed at the repo root, but this project is
> built with **npm** (there is a `package-lock.json` and no `pnpm-lock.yaml`, and the root
> scripts shell out via `npm --prefix`). Ignore the file; use npm.

---

## 3. WHAT each piece does

### 3.1 Transport core (`packages/api-client/src/client/`)

| File | Job |
|---|---|
| `config.ts` | Module-level config singleton: `baseURL`, `timeoutMs` (15 s), `onUnauthorized`. `getApiBaseUrl()` reads `VITE_API_BASE_URL`, falling back to the hardcoded QA API URL. |
| `http.ts` | Creates the Axios instance and both interceptors; exports the `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` primitives plus `apiRequest`, `unwrapData`, `getHttp`, `resetHttpClient`. |
| `refresh.ts` | `refreshAccessToken()` — single-flight refresh against `POST /v1/auth/refresh`. |
| `tokens.ts` | localStorage token store, keys `mithra_access_token` / `mithra_refresh_token`. All access is try/catch-wrapped so SSR/private-mode never throws. |
| `errors.ts` | `ApiError` + `toApiError` / `getErrorMessage` / `apiErrorFromResponse` / `assertApiSuccess`, plus a pluggable logger (`setApiErrorLogger`). |
| `types.ts` | `ApiEnvelope<T>`, `RequestConfig`, `TokenPair`, `AuthTokensResponse`, `HttpMethod`. |

**`RequestConfig` flags** (`client/types.ts:24-33`) — the options that carry transport behaviour:

- `skipAuth` — don't attach the `Authorization` header. Use for genuinely public endpoints
  (storefront/catalog reads). Also suppresses the 401-refresh path.
- `skipRefresh` — don't attempt refresh-and-retry on a 401. Used by sign-out, so a dead
  session can't trigger `401 → refresh → fail → logout` recursion.
- `responseType` — optional `'json' | 'text' | 'blob'` passed through to Axios for non-JSON payloads
  such as CSV downloads (`'text'`).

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
| `vendors.ts` | `vendorsService` | Vendor CRUD, status/approval, checkout options, products/SKUs, categories, service area, customers, search, business-type update, context, storefront save, and go-live. Its protected setup methods back the live vendor-onboarding workflow. `list` backs the admin Vendors list (see [Admin platform vendors](#admin-platform-vendors)); `getCustomers` (`mobile`, `page_number`, `page_size`, `AbortSignal`) backs the Customers screen shared by vendors and managed stores. |
| `catalog.ts` | `catalogService`, `platformCatalogService` | Platform-wide categories and business types; category-scoped product CRUD. Public onboarding reads accept generated query types plus `AbortSignal`. `platformCatalogService` holds the admin dashboard's authenticated calls (category list and read, one category's products with the admin filters, product stats, product details and update, platform product photo upload, category image upload and update); see [Admin platform catalog](#admin-platform-catalog). |
| `cart.ts` | `cartService` | `get`, `clear`, `addItem`, `upsertItem`, `updateItemQty`, `removeItem` — all under `/v1/vendors/{vendorId}/cart`. |
| `orders.ts` | `ordersService` | `create`, `createFromCart`, vendor-scoped list/update/cancel/tracking, user order history. |
| `users.ts` | `usersService` | Profile, mobile/address updates, dashboard, history, preferences, subscriptions. |
| `storefront.ts` | `storefrontService` | Public storefront payload by numeric ID or string identifier, paginated storefront products, and delivery-eligibility check (all `skipAuth`). Exports the `Storefront*` types. |
| `subscriptions.ts` | `subscriptionsService` | Vendor subscriptions, SKU-level plans, platform plans. |
| `platform.ts` | `platformService`, `imagesService`, `pricesService`, `courierService` | FAQs, authenticated measurement list/detail reads, SKU pricing, vendor image upload, courier admin. |
| `billing.ts` | `vendorBillingService` | Vendor platform billing: the subscription read, subscribe, `confirm`, cancel and history under `/v1/vendors/{vendorId}/subscription`, and the paid plans list `GET /v1/subscription-plans`. See [Live API billing](#vendor-platform-billing-live-api). |
| `social.ts` | `socialService` | Social OAuth connect/callback, profile/media sync. |
| `admin.ts` | `adminService` | Bulk catalog/vendor import, catalog summary/delete, and `downloadCatalogTemplate` (`GET /v1/admin/vendors/catalog-import/template`, `Accept: text/csv`, `responseType: 'text'`, `AbortSignal`). |
| `legacy.ts` | flat functions | Back-compat wrappers (`getVendor`, `getCart`, `createOrderFromCart`, `loadVendorStorefront`, …). Also re-declares `VendorStorefront`/`StorefrontProduct`/`DeliveryEligibility` types that overlap `schema.d.ts` — treat those as convenience, not source of truth. |

### 3.3 App services (`src/shared/api/services/*.service.ts`)

The established services have two jobs: **demo-mode fallback** and **payload → view-model mapping**.
An illustrative demo/live skeleton for a service that uses raw transport is:

```ts
export async function listStores(query?: string): Promise<Store[]> {
  if (!isLiveApi()) {
    await delay()
    return STORES            // ← demo path: fixtures or localStorage
  }
  const res = await apiGet<ApiEnvelope<unknown>>('/v1/vendors/', { skipAuth: true })
  return unwrapData(res).map(mapVendorToStore)   // ← live path
}
```

**Write both paths, always.** A live-only function silently returns `undefined` in demo mode,
which is the default — so the bug shows up as an empty screen, not an error.

| File | Exposes | Demo source | Live endpoint(s) |
|---|---|---|---|
| `auth.service.ts` | `requestOtp`, `verifyOtp`, `login`, `register`, `getProfile`, `signOut` | `shared/auth/api/demo-auth.ts` (in-memory `DEMO_USERS`); demo OTP is **`1234`** | `/v1/auth/*`. `login`/`register` are email+password and **throw in live mode** — see §5. In demo, `signOut` only clears local tokens and `getProfile` answers with no data. |
| `catalog.service.ts` | `listStores`, `listNeighbourhoodShops`, `listLandingStores`, `getStore` | `modules/storefront/data/catalog.ts` (`STORES`, `getStoreById`) | Landing uses public `GET /v1/home`. Neighbourhood Market uses public `GET /v1/vendors/shops`. Shop pages use `/v1/vendors/{id}` and `/v1/vendors/{id}/products`. Landing rows use `mapLandingStore`; shop rows use `mapVendorToStore` |
| `orders.service.ts` | `placeOrder`, `listMyOrders`, `listMyOrdersPage`, `getMyOrder` | localStorage `md-customer-orders` | `POST /v1/orders/from-cart` (live checkout; `POST /v1/orders` is unimplemented), `GET /v1/users/{userId}/orders/history/paged` (`page` + `size`, default 20), `GET /v1/users/{userId}/orders/{orderId}` |
| `vendor.service.ts` | `getVendorInsights`, `getVendorStoreProfile` | wire-shaped fixtures in `shared/api/fixtures/vendor-dashboard.ts` | `GET /v1/users/{userId}/dashboard` (vendor figures, keyed on the **user** id) and `GET /v1/vendors/{id}` (Settings editor is not built; profile PUT caveats live in [API_GAPS.md](./API_GAPS.md#approved-store-profile-updates)) |
| `vendor-orders.service.ts` | `listVendorOrders`, `getVendorOrder`, `updateVendorOrderStatus` | same fixtures | `GET /v1/vendors/{vendorId}/orders/` (paginated `result` container; forwards `mobile_no`, `start_date`, `end_date`, `order_status`, `page`, `size` and an `AbortSignal`), `GET /v1/vendors/{vendorId}/orders/{orderId}/items` for full Order Detail (Demo names the opened sample vendor on its orders), `PATCH` on one order. The write sends `{delivery_status, payment_status}` — the contract has no single `status` field — and stays hidden while `VENDOR_ORDER_WRITES_ENABLED` is false (`TEMP(vendor-orders-read-only)`) |
| `vendor-customers.service.ts` | `vendorCustomersService.list` | `fixtures/vendor-customers.ts` (more than 5 customers; mobile search and 5/20 paging) | `GET /v1/vendors/{vendorId}/customers` through the package's `vendorsService.getCustomers`, mapped by `mappers/vendor-customers.ts` |
| `vendor-subscriptions.service.ts` | `listVendorSubscriptions` | same fixtures, with wire-shaped rows covering each supported filter | `GET /v1/vendors/{vendorId}/subs` (read-only, server-filtered, paginated `result` container) |
| `vendor-products.service.ts` | `listVendorSizes`, `updateSizePrice`, `getProductDetails`, `updateProductDetails` | The store's [Demo catalog](#demo-catalog), shared with setup | `GET /v1/vendors/{vendorId}/products/skus` (**not** `/products`, which carries no price), `PUT /v1/sku/price/{price_id}`, `GET`/`PATCH /v1/vendors/{vendorId}/products/{product_id}` |
| `vendor-images.service.ts` | `getImage`, `uploadImage` (logo, banner); `getProductImage`, `uploadProductImage` | Logo/banner and product photos: in-memory object URLs in `demo-state.ts`, kept for the tab | `GET`/`POST /v1/vendors/{vendorId}/images`; see [vendor setup images](#vendor-setup-images) and [vendor product photos](#vendor-product-photos) |
| `cart.service.ts` | `get`, `clear`, `addItem`, `setItemQty`, `removeItem` | Service returns empty snapshots/no-ops; cart orchestration mutates Zustand locally | `/v1/vendors/{vendorId}/cart/*`, mapped by `mapCartPayload`; called by storefront `cart-actions.ts` |
| `live-billing.service.ts` | `liveBillingService` | In development, the [local Razorpay Test backend](#local-razorpay-test-backend-development-demo); a production demo build routes Plan to the billing panel instead | The package's `vendorBillingService`; see [Live API billing](#vendor-platform-billing-live-api) |
| `vendor-onboarding.service.ts` | Public catalog reads plus vendor setup account reads and writes | Wire-shaped vendor-context fixture mounts the console; catalog reads and writes use the store's [Demo catalog](#demo-catalog). The vendor's own wizard still uses the explicitly selected sample catalog | Package `catalogService`, `vendorsService`, and `platformService`; strict mappers normalize references, account resources, checkout options, and measurements |
| `admin-catalog-import.service.ts` | `adminCatalogImportService.downloadTemplate`, `CATALOG_IMPORT_TEMPLATE_FILENAME` | Built-in 8-column starter CSV with 3 rows (abort-aware delay, zero HTTP requests) | `GET /v1/admin/vendors/catalog-import/template` through package `adminService.downloadCatalogTemplate` |

In Live API mode, the onboarding service reads the platform catalog and uses vendor-scoped account
reads and writes. In Demo mode, `getVendorContext` returns a wire-shaped completed-account fixture
through `mapVendorContext`, which lets the vendor console mount without a backend request, and the
catalog functions answer from the [Demo catalog](#demo-catalog). The vendor's own setup wizard
still never mounts the account-catalog readers in Demo mode: it waits for the vendor to explicitly
select the reserved-negative-ID sample catalog, then answers from module-local sample data. It never
silently converts a live failure into sample data. A persisted sample draft carried into Live API
mode is blocked at Continue because its synthetic IDs cannot reach an account.

#### Vendor setup images

The onboarding wizard uses `vendorImagesService` → package `imagesService` for authenticated
`GET`/`POST /v1/vendors/{vendor_id}/images`. Logo uses `THUMBNAIL`; banner uses `HOMEBANNER`.
`image_type` is a query parameter, and the multipart body contains only the original `file`.
`mapVendorImageUrl` accepts the documented null for an absent image and requires an HTTP(S) URL
otherwise; the frontend uses the returned URL without constructing Cloudflare transformations.

With verified context `onboarding.status: IN_PROGRESS` and `next_step` from 1 through 8,
Step 9 starts with empty image selectors without fetching saved URLs or waiting on an image read.
This covers a continuous wizard visit whose context was loaded before reaching Step 9.
Sign-in prefetch waits for context before deciding whether image restoration is needed. An empty
initial-setup result stays local to the visit; it is not cached as an account response, and an
already-cached successful image read takes precedence. Selection and Continue are available after
the other required step reads succeed. A context at Step 9 reads both images, because the account may
already hold them: an upload whose step save then failed, or a saved Step 9 whose pointer a business
type save moved back and a later save returned to 9. The assumption is also dropped once this visit
knows the pointer moved back (`TEMP(onboarding-progress-reset)`,
[below](#vendor-setup-account-hydration)).

Other contexts restore logo and banner independently through `vendorImagesService.getImage`
and separate per-vendor resource-cache entries. A successful read applies immediately even if
the sibling is pending or fails. A successful null means empty; a failed read remains unknown,
retains any known URL, and offers **Retry logo** or **Retry banner** for that resource alone.
Neither loading nor failure of these optional reads blocks selection, Step 9 saving, Step 10
review, or submission. Required profile, settings and catalog reads retain their existing gates.
The picker shows its own loading indicator/failure notice; Step 10 keeps review visible with a
nonblocking image notice. Pending-review Step 9 stays locked, with image retry outside its disabled
fieldset. No 404 is converted into a successful empty image. An unsubmitted Step 10 restores
images unless the initial-setup rule applies or the visit/cache already holds them. Saved URLs
and pending Files/object URLs are separate runtime state and follow draft/session ownership.
Selecting a replacement previews it locally; Continue uploads pending images before saving store details
through the storefront PUT, which carries the store name. Step 9 never sends the Step 3
business-type PATCH, which resets onboarding to Step 3 (QA, 10 November 2026). Resume and
dashboard Settings take the store name from the vendor record. Each successful upload is recorded immediately in runtime, its resource
cache and the active visit, superseding any older in-flight read. It survives a sibling upload
or later settings-write failure; retry sends only remaining pending files. Storefront writes
invalidate only the profile and storefront reads, keeping confirmed image results for back-navigation and
wizard re-entry. Unknown untouched image URLs are omitted from the storefront request rather
than sent as null/empty strings. Selected-file upload failures still block the save and keep the
vendor on Step 9. A canceled or foreign-session result cannot update runtime/cache or start the
next write. Step 9 controls are disabled during saving. Files and URLs are not persisted to the
browser draft; successful reads/writes in the shared resource cache remain session-owned.

Both images are optional. JPEG, PNG, WebP and GIF are accepted, a logo up to 1 MB and a banner up
to 5 MB (`store-image.ts`, shared with Settings). The UI
recommends logo 512×512 (1:1, minimum guidance 200×200) and banner 2400×800 (3:1, minimum guidance
1200×400); it performs no dimension validation, resizing, compression or cropping of the upload.
Wizard logo previews contain the whole image; banner previews centre-crop visually to 3:1.
Each image box is the keyboard-accessible file picker, with a strong 2px dashed border and brand
border/background feedback on hover or keyboard focus, following the static design reference.
A subtle Upload/Replace button below each preview also opens the same file picker.
A pending preview has a top-right remove control,
separate from the picker so removing does not open a file dialog, that restores the saved image
(or the empty chooser). The control is absent for saved images; no image DELETE exists, so
saved images support replacement only. Demo/sample images remain local preview selections and
must be selected again after reload. Pending-review Step 9 stays read-only; approved-store
editing follows the settings flow below.

MFPS-166 changed the wizard only: the public storefront is unchanged, including
the public banner's existing 16:9 layout. Backend upload/Cloudflare/cache guarantees still require
live verification; see [image gaps](./API_GAPS.md#vendor-onboarding-images-mfps-166).

**Dashboard Settings.** A vendor's Settings (`/vendor/settings`) reads and uploads the same images
through `vendorImagesService.getImage` / `uploadImage`: **Store logo** (`THUMBNAIL`, up to 1 MB) and
**Home banner** (`HOMEBANNER`, up to 5 MB), in every store state, JPEG, PNG, WebP or GIF, add and
replace only. Demo keeps the chosen images in memory in `demo-state.ts` for the tab. A managed
store's Settings (`/admin/stores/:vendorId/settings`) and Store & Share carry no image controls; an
administrator changes both images in Store setup's Store details.

#### Approved-store settings (Step 9)

A submitted store with verified `ACTIVE` vendor status and granted approval can edit all existing
Step 9 fields. Completion follows the existing account predicate: a usable unfinished `next_step`
wins over activation, while legacy active contexts without onboarding evidence retain their
completion fallback. Other submitted steps keep their existing gates; dashboard Settings is unchanged.

Before editing, Step 9 additionally reads `GET /v1/vendors/{vendor_id}/storefront` through
`vendorOnboardingService.getStorefrontSettings`. Its onboarding mapper preserves saved theme,
messages, Instagram, empty badge collections, and both WhatsApp numbers, rather than customer-display
fallbacks. It checks the returned vendor ID and waits for the profile before applying branding.
A failed settings read blocks the form/save and offers Retry; image-read failures retain the
separate visible-details behavior described above.

**Save changes** saves in place without go-live or another review submission. Pending image uploads
run first, followed by the storefront PUT, which carries the store name, as in setup. When Instagram is
blank, `saveStorefront` then deletes the store's Instagram social link, which the PUT leaves
([gaps](./API_GAPS.md#approved-store-profile-updates)). Nothing else is sent: the business-type PATCH
and the general vendor update both change setup progress.

Successful hydration vouches for unchanged approved Step 9 settings, so Save sends no redundant
writes. Failed saves retain edits and uploaded-image successes; retries do not upload those images
again. Both successful and failed Step 9 writes invalidate cached profile and storefront reads,
since a failed save may still have landed; confirmed image uploads remain
cached independently. Re-entry restores the account copy.

#### Vendor setup account hydration

The setup wizard reads the vendor's account per step. On every entry (Live API, ready session) it
reads the vendor context and the vendor profile; every other account resource is read only when the
vendor first opens a step that needs it (`stepResources` in `onboarding-resume.ts`;
`loadStepResources` in `onboarding-server-state.ts` starts or joins those reads). A context the
session already holds or is reading costs no second request. While the context is read the wizard
shows the page loader (screen-reader label "Restoring your setup").

| Step | Account reads | Units |
|---|---|---|
| Business type (3) | Profile | No |
| Store details (9) | Profile, logo/banner URLs; approved submitted stores also read saved storefront settings | No |
| Categories (4) | Step 3's plus vendor categories | No |
| Products (5) | Step 4's plus vendor products | Yes |
| Sizes (6) | Step 5's plus vendor sizes | Yes |
| Delivery, payments (7, 8) | Checkout options (one read for both) | No |
| Review (10), store submitted | Profile | No |
| Review (10), not submitted | All required account reads, plus optional logo/banner | Yes |

Step 3's picker reads the business-type list itself, like any reference list; no account read
covers it. Each onboarding catalog (business
types, categories, products) shows nine items at a time: the first **Show more** press reveals the
next nine, reading the next page only when loaded items run short, and only after that press do
later sets load as the list end scrolls into view. Step 4 reads the whole flat category catalog in
one request (`categoryReadSize`, 500), shows it in sets of six, and so searches every category; a
larger catalog pages on through Show more. Category and product search filters loaded items
in the browser, so while one is active each further set loads only on a press, never on scroll. A
first-time vendor's checkout 404 arrives as `null`, meaning no settings yet, not a failure.

Each result is applied to the draft as it lands, through one pure applier per resource, whatever
step is on screen, and merged field by field with the draft's unsaved edits (below); a submitted
store takes the account copy everywhere, and nothing is applied without a context. Which resources loaded is wizard memory, reset on every entry and vendor
change; a save does not reset it. A step shows the page loader until its reads have loaded (Steps 3-4
keep the same page loader until their first reference list arrives, so the two reads show as one load),
and "Something went wrong" with **Try again** when one failed; Try again re-reads only that step's
failed resources. Continue is disabled in both states, while Back and the stepper stay usable, so a
failed earlier step never traps the vendor. A failed read is never turned into empty data, because
Step 6's save deletes account sizes missing from the draft and Steps 7-8 save checkout as a whole.
A submitted store's Step 10 is the exception: it shows its status once the profile settles and never
blocks; a failed profile leaves the store name to its fallback. Requests time out at 15 s and then
fail.

**Saved progress belongs to the account.** On every entry the context's `next_step` decides the
open step, the steps counted as done and how far the stepper reaches, whether or not the draft holds
unsaved edits; a submitted store opens on Step 10. Only a confirmed save (or demo mode's simulated
one) adds to that progress during a visit, and an edit never takes it away: changing an earlier
step locks nothing after it. Only Steps 1-2 still reset progress, because a new number is a new
session. The rules live in `onboarding-progress.ts`.

**The business type stays editable until the store is submitted.** The account's type is the
profile's `business_type_id` and name (`accountBusinessType` in `onboarding-resume.ts`); `"Others"`
counts only once Step 3 is saved, and without an id nothing is selected. Changing it edits only the
type, and Step 4 can be saved while the change is unsaved. Every type save first reads the context
afresh, joining no earlier request. If the store is now submitted, nothing is written and the visit
starts again from the account. If the read fails, the choice stays with the step's error. An
unchanged type reads and writes nothing. Once submitted, the cards stay pressable and another type
only shows a warning. Demo mode follows the same rule.

**A position moved back by a type save is corrected** (`TEMP(onboarding-progress-reset)`,
`onboarding-progress-reset.ts`; cause and removal condition in
[API_GAPS.md](./API_GAPS.md#a-type-save-resets-progress)). On QA every other setup save left
`next_step` past its own step, so an account that already holds data for the step `next_step` names
is taken to have been moved back:

| `next_step` | Moved back when the account holds | Further reads |
|---|---|---|
| 4 | Categories | Products, sizes, checkout |
| 5 | Products | Sizes, checkout |
| 6 | Sizes | Checkout |
| 7 | Delivery settings | None |
| 8 | Payment options | None |

The check uses a read the landed step makes anyway, so a correct position costs nothing more. Setup
then resumes at the step after the last one with saved data, never before `next_step` and at most
Step 9; gaps such as a product without a size do not count. The landed step keeps its loader
meanwhile. If a read fails, the vendor stays on that step. If the vendor has opened another step, it
stays open and only the reachable steps grow. Positions 3, 9 and 10 and submitted stores are not
checked. From the moment a position is known to have moved back, on entry or by a later context read
in the visit, saved logo and banner are read instead of assumed absent, even if the correction fails.

**After a page load, saved values come from the account.** The stored draft first puts each saved
step's recorded saved values back in place of unsaved edits (`restoreSavedValues`; steps the draft
records as saved, lists keeping their unsaved additions), so the reads below show the account's copy
and Step 10 lists nothing for a discarded edit. A step not saved yet keeps its input
([SESSION.md](./SESSION.md#onboarding-draft-format-and-sync)).

**Unsaved edits merge with the account silently** (`mergeAccountFields` in
`onboarding-draft-merge.ts`). The draft records, per edited field, the saved value the edit started
from (see [SESSION.md](./SESSION.md#onboarding-draft-format-and-sync)). Each read merges only the
fields it can tell, as it lands, so a read still on its way never counts as saved data: the profile
tells Step 9's store name, the checkout read Steps 7-8, each catalog read its own list, and an
approved submitted store's storefront read the rest of Step 9. Per field:

| Unsaved edit | Account value | Result |
|---|---|---|
| None | Any | Account value |
| Recorded saved value | Still that value | The edit stays |
| Recorded saved value | Changed since | Account value |
| No recorded saved value (draft from before version 5) | Empty, or no checkout saved yet | The edit fills it |
| No recorded saved value | Holds a value | Account value |

Only what the vendor sets is compared, so what the account stores its own way is no change made
elsewhere: a size's name and description (filled by the server), slot ids (renumbered by the
account), and a flat charge's free-delivery threshold (written as zero).

Categories, products and sizes merge entry by entry: entries the account holds are kept (an
assigned category or product is never dropped), local additions stay, a changed entry stays only
while the account's copy is the one it started from, and a removed size stays removed while the
account's copy is unchanged. An old-format list counts the account's entries as saved and its own
other entries as additions. Products and sizes whose category or product left the draft go with it,
once that parent list has merged. The business type merges like any field, compared by id. Step 9's other store details are
unreadable before approval: an edit stays pending against its recorded saved value, or, from an
old-format draft that lists Step 9 as edited, until Step 9 is saved, since no saved value is
known. The oldest drafts marked every step edited, so their other store details count as saved
([SESSION.md](./SESSION.md#onboarding-draft-format-and-sync)). No notice of any of this is shown.

Unsaved input is measured against each step's **saved baseline**: the account copy the step's
reads produced, or what the last confirmed save sent. Step 9's branding is unreadable before
approval, so its baseline is the store details as applied, with each unsaved field's recorded saved
value in its place. Baselines live in store memory only, reset on every entry, because Step 8's
include private payment details. A step is pending while it
differs from its baseline, runtime fields included, so changing a value back leaves nothing to
save; without a baseline the persisted edited set stands in, and a chosen but unsent logo or banner
is always pending. An edit that returns a step's draft section to its baseline also drops it from
the persisted edited set.

Going back to an earlier step remembers where the vendor was (`returnStep`, in memory only, never
for a submitted store); browsing other earlier steps keeps it, and reaching it or any later step
forgets it. While it is set the primary action reads **Save changes**, and a successful save lands
on that step instead of the next one; first-time steps keep **Continue**. Catalog Steps 4-6 depend
on each other (every chosen category needs a product, every product a valid size that is switched
on), so a save stops first at a done Step 5 or 6 that its save leaves with missing work, keeping the
remembered step: 9 → 4 (add a category) → 5 → 6 → 9 (`lib/onboarding-catalog-dependencies.ts`).
Such a step is marked on the stepper but never locked, and catalog edits leave Steps 7-9 as they
were; Step 10's readiness check is what blocks submission. A submitted store is not guided, but
keeps the rules: Step 5's Continue needs a product in every category, and the stepper marks Step 5;
an approved store's Step 6 likewise, while a store under review keeps Step 6 read-only and unmarked.

Each catalog step builds only from the step before it **as saved** (`lib/onboarding-saved-catalog.ts`):
saved is the step's baseline, else its draft copy while it holds no unsaved input, plus anything the
account reports assigned (in demo mode, whose entry takes the draft copy of each unedited catalog
step, and of a saved Step 3, as its baseline, what its simulated save stored). Step 5 lists product panels only for saved categories,
so an unsaved Step 4 pick reads no product list; Step 6 lists, and starts a blank size for, only saved
products. A pick under an unsaved parent stays in the draft, hidden: the step's Continue neither
checks nor sends it, and it reappears once the parent is saved; removing an unsaved category drops
its products without a prompt. The stepper's marker, and Step 10's catalog summary and readiness
items ("Choose at least one product in …", "Add a size for …"), come from the saved catalog only;
unsaved catalog input there is just the step's pending line. While setting up, Step 6 refuses to
switch off or remove a product's last switched-on size ("Turn on at least one size for …"). Clicking any reachable
step keeps unsaved input without saving it. A save writes only the current step: a step the
account already counts as done that matches a known baseline makes no request. Steps 7 and 8 share
one full checkout write, so it carries the other step's baseline, never its pending edits, which
stay pending and are not marked saved; if that baseline is unknown, the save reads the checkout
first. A failed save forgets the step's baseline, so the next attempt writes. Submission lists each
pending step on Step 10 ("Save or undo your changes to …", linking to it) with the readiness items,
leaving out a step that already has a more specific item (so "Add a size for …" stands alone), and
is blocked until none remain.

On opening, Step 4 also reads the flat category catalog, and Step 5 its default
(first saved) category panel's first product page, alongside the step's account reads, into the reference
cache the list paints from; the step's page loader waits for both, and the list then makes no request of
its own. Each starts as soon as its input is known (the profile for Step 4, which reads no list while
an unsubmitted store has no business type; the categories for Step 5), and Continue's prefetch never
starts it. A failed page does not block the step and is not
cached: the list reads it again itself, and shows "Something went wrong" with **Try again** if that
fails too. A first-page read in flight is shared by key, so a second prefetch or a list that mounts
meanwhile joins it instead of sending another request. Every product panel, including one opened later (read once, on first
open), shows only its page loader or its error, with no saved products, until its first page arrives.

The phone preview (storefront mockup and its Categories / Products / Sizes counts) is shown on every
step. Its categories, products and sizes each come from the context's `catalog_preview` while their
step (4, 5, 6) has been neither read this visit nor edited, and from the draft otherwise; the summary
is never applied to the draft. The deployed context does not carry `catalog_preview` yet
([gap](./API_GAPS.md#still-open)), so a step that has not read the catalog, such as a submitted
Step 10, shows an empty catalog and 0 / 0 / 0.

A failed context read blocks every step from 3 on: the step shows the context error above "Something
went wrong" and Try again, which re-reads the context and then the step's resources. If the context
has no usable `onboarding.next_step` for a store that is not submitted, the wizard opens on Step 10,
which reads everything, and moves to the resource-derived step once every read has succeeded. If one
fails, Step 10 shows the error until Try again succeeds. Demo mode reads nothing and never blocks a
step; a sample-catalog draft makes no account reads.

Measurements mean one authenticated `GET /v1/measurements/` followed by one authenticated
`GET /v1/measurements/{id}` per list row. Detail calls fan out together and enrich the list because
the deployed list omits `unit_options`; an individual failed detail retains its usable list row.
Measurement types are not checked against a frontend list: any type the backend sends is offered.
Text `unit_options` (S, M, L) become the measurement's units in Step 6
([encoding gap](./API_GAPS.md#letter-sizes-have-no-documented-sku-encoding)).
The measurement catalog is platform reference data, so `measurement-catalog-cache` keeps one
successful read per session: a later visit reuses it without a request, and only sign-out drops it.
Steps 5, 6 and an unsubmitted Step 10 read it when they open, and their page loader waits for it.
Continue starts only the next step's missing account reads alongside its save, never the units
(an approved store's Step 6 save stays on the step and starts none). A
failed read does not block: sizes fall back to the sample units and products carry no measurement
metadata, and it is not retried within the visit.

The per-resource cache (`onboarding-resource-cache`, one entry per vendor for profile, business
types, categories, products, sizes, checkout options, logo, banner and approved storefront settings) is what the wizard and sign-in share. Each
entry is single-flight, a failed read is evicted so the next load retries it, and a late response
for an invalidated entry reaches its caller but is not stored; the wizard additionally applies a
result only while the same visit and vendor are current.

A successful step save drops only the resources it wrote (Step 3 the profile, Step 9 the profile
and storefront settings, Step 4 categories, Step 5 products, Step 6 sizes, Step 7 or 8 the checkout settings), submission drops
every account resource, and sign-out drops every resource for every vendor
plus the units; units otherwise stay cached until sign-out. Each of these also
drops the dashboard's context cache, so a later visit re-reads only what changed and returning from
setup cannot reuse pre-write store state, storefront details, or plan usage. The open wizard keeps
what it already applied: after a save its draft is the account copy. Both caches ignore a late
response belonging to an entry that has already been invalidated. Submission's read-back of the
context after go-live goes through the dashboard's context cache, so opening the dashboard next
reuses it rather than reading the context again.

A Step 4 or 5 save assigns only what the account does not hold yet (the PATCH is additive and
answers 417 for an id already held), judged against this visit's categories or products read when
the cache holds a current one, as Step 6 maps its products; without one the save reads the account.
Only these saves assign, and each drops the entry, so a current entry is what the account holds as
far as this tab can tell; after the page was away the re-check below refreshes it first. A failed
Step 4 or 5 save drops its entry too, since part of it may have landed, so the retry reads again.
An assignment from another device that the away rule below does not catch goes unseen: the save
then fails with the 417 and the retry reads the account.

**Account reads go stale once the page has been away.** `lib/page-away.ts` keeps a count per
vendor that moves when another tab or device may have saved:

- **Long away:** the tab is shown again after being hidden for 15 minutes or more
  (`AWAY_AFTER_MS`); this counts for every vendor. Shorter tab switches, window blur and focus
  (DevTools, a file picker, a window side by side) do not count, so they cost no reads.
- **Saved in another tab:** every wizard write that reaches the account (a step save, a Step 9 or
  type save that may have landed, go-live) writes the note
  `md-vendor-onboarding-saved-signal-v1` (`{ vendorId, at }`, nothing else) to `localStorage`.
  The browser's other tabs receive it as a `storage` event and move the count for that vendor
  only; the writing tab does not receive it. Unreadable notes and unavailable storage are ignored.

A per-resource cache entry whose read started before the latest count is not reused;
the next load reads again, every caller asking meanwhile shares that one read, and a peek finds
nothing. The context cache keeps serving the dashboard as before, but on entry the wizard takes a
cached context only when it was read since the latest count (`vendorContextIsCurrent`). Sign-in's
head start is still reused, while a context the dashboard read before a long away or a note is
read again. A reload starts with empty caches, so entry always reads the context and profile then.

Within a visit nothing is read when the page comes back or a note arrives. The next press of Continue, Save changes
or Submit for review that would write first reads again, when read before the latest away, the
context and what that write is built from (`revalidationReads` in `onboarding-freshness.ts`):

| Step | Read again, besides the context |
|------|---------------------------------|
| 3 | The profile. The context is read before every type save, away or not |
| 4, 5 | Categories; products |
| 6 | Products and sizes |
| 7, 8 | Checkout settings |
| 9 | An approved store's storefront settings. Before approval the store name comes from the context and nothing else is readable; images are sent only when picked |
| 10 | What each step with unsaved input needs |

Each read merges by the unsaved-edit rules above (payment details and WhatsApp numbers by the same
rule against their saved baselines) and replaces the step's saved baselines, so a save made in
another tab stops counting as unsaved here. Only then does the press validate and write, so it never
sends back an older value over one saved elsewhere since this visit read it. If the store was
submitted, or its approval changed, elsewhere, nothing is written and the visit starts again as on
entry. A press with nothing to write, a read-only step, and demo mode or a sample draft read nothing.
A failed read keeps the input, shows the step's save error (on Step 10, the submission error) and
writes nothing; pressing again retries. This narrows the window for an overwrite but cannot close
it: a save from another device, followed within 15 minutes by a save of the same step here (with no
long away between), still replaces what that device saved on the field-based Steps 3, 7, 8 and 9,
and saves crossing in flight can overwrite each other. Removable once the backend adds a version
token ([gap](./API_GAPS.md#onboarding-continuity-a-vendor-still-loses)).

The marketing header and the general header (`RootLayout`) decide a vendor's actions from the context
alone, through `useHeaderActions`. On every route, `/onboarding` included, it calls
`loadVendorAccountContext`: one `GET /v1/vendors/{id}/context`, filed in the
context cache so the dashboard opens on it, or no request when that cache already holds a resolved
context. On `/onboarding` the wizard reads its context through the same cache, so the two share one
context request.

Post-sign-in routing (`resolveLandingPath`) first decides from the chosen vendor's `verify-otp`
`vendors[]` status and onboarding when they suffice (see
[SESSION.md](./SESSION.md#where-a-session-lands)); it then awaits no request, and starts
`loadVendorAccountContext` plus the shell's `readLiveBilling` for `/vendor`, or
`prefetchOnboardingLanding` for `/onboarding`, none awaited. Otherwise it decides from the context
the same way, through `loadVendorAccountContext` or a resolved context in the context cache. A
submitted store therefore lands on `/vendor` after at most one request, instead of waiting on reads
the dashboard never uses. For `/onboarding`, `prefetchOnboardingLanding` starts the context (or reuses
the one just read), the profile, and the landing step's account reads from the table above, without
the units and not awaited, so they overlap navigation and the wizard's route chunk and the wizard
joins them. The landing step is the `verify-otp` `next_step`, or else the context's, clamped to 3–10
exactly as the wizard clamps it; with no usable pointer only the context and profile start. A
failed prefetch is evicted as usual and the wizard retries it.

#### Vendor setup sizes (Step 6)

After setup is submitted, categories and products remain open for additions. Step 6 allows new
sizes only when the account's real approval status is approved (`APPROVED`; current `ACTIVE`
wire values are accepted for compatibility); pending vendors keep a
read-only step with saved sizes locked and no starter rows. An approved store gets a blank starter
size for each saved product without one, as in setup, and edits saved sizes in place
(quantity, unit, prices, on/off) and can remove one while its product keeps another; a product's
only size cannot be removed. The controls and Continue handler use the same approval-aware
rule, and saving validates size details, duplicates, a valid switched-on size for every product
(saved products included, as in setup), and the projected account total against the context's `limits.max_skus` (top level since the flat
context of 29 September 2026; the demo seed's nested `subscription.limits` is still read). When
the context sends `subscription.usage.skus`, any usage missing from the SKU list is added, so
unlisted inactive sizes still consume capacity; the flat context sends no usage, so in Live API
that count is zero. That count survives subsequent additions in the same visit. Unlike setup, saved
sizes are not checked against their product's measurement. An approved store's Step 6 button reads
Save changes: a save (or a press with nothing changed, which writes nothing) keeps the vendor on
Step 6 with a "Changes saved." status line and starts no next-step prefetch, so Step 7's checkout
settings are not read; the vendor leaves by the stepper or Step 10. Completed approved stores also
offer a Sizes shortcut from Step 10. Unfinished accounts retain the normal editable setup flow; their
entry decision is documented in [SESSION.md](./SESSION.md#where-a-session-lands).

The September 2026 OpenAPI contract separates a size's numeric `quantity_value` and `unit`.
Creation sends them in each `price_list` entry, along with measurement type and prices; it never
sends the retired string `value`. `product_id` remains the vendor product ID. Names, descriptions,
and images are inherited from the product, so setup omits those deprecated request fields. Setup
does not configure subscriptions: new sizes send `subscription_eligible: false` and an empty
`eligible_sub_plans`, as the updated contract permits.

New sizes of the same vendor product share one POST with multiple `price_list` entries when
their home-delivery and pickup flags match. Different products or flag values use separate
requests because those fields apply to the entire request. Every size is created active, because
the list read omits inactive sizes and could not confirm one; a size meant to be off is switched
off after the reread confirms its ID. Grouping happens after
reconciliation, so existing sizes are excluded from creation, including sizes recovered on retry.

Account reads load every SKU page before reconciliation, reject incomplete pagination, and retain
`price_id` for repricing. Each save reads the SKU list afresh. The vendor products that map platform
product IDs to vendor product IDs come from the visit's cached products read when it covers every
product the draft's sizes use; otherwise, as after a Step 5 save clears it, the save reads them
too. The shared measurement mapper prefers the separate fields and accepts
legacy `sku_size` labels for older responses and demo fixtures. Vendor and storefront size labels
use the same mapping so fractional quantities remain visible.

Quantity, unit, and availability edits use `PATCH /v1/vendors/{vendor_id}/skus/{sku_id}`. A
quantity or unit change sends both with the status, omitting product details and features. An
on/off change alone sends `{"features": {}, "is_active": …}`, the approved temporary body the
deployed backend accepts. Prices
use `PUT /v1/sku/price/{price_id}` with `sku_id`, `list_price`, and `sale_price`. These edits retain
the SKU ID and its subscriptions. A missing price record blocks repricing before any writes. A
partial failure stays visible; retry reads current account values and writes only remaining changes.

After creation, the account is reread and saved IDs replace the local draft IDs without replacing
the draft's other fields. The create response names the new SKU IDs only inside a human-readable
message, with no price IDs, so the reread stays ("Structured SKU create response" in
[API_GAPS.md](./API_GAPS.md#still-open)). Repeated saves also recognise an identical size whose
successful create did not return an ID. Matching uses product, quantity, and unit, never a stale product-derived name.
Conflicting new drafts must reload instead of taking over an existing size. The wizard records
returned identities only while the initiating session and step remain current.

The SKU list omits switched-off sizes. Before planning, a size the draft references, or one this
visit already knew (the account's known size IDs), that the list lacks is read by ID with
`GET /v1/vendors/{vendor_id}/skus/{sku_id}`, plus its price record for a draft size. A draft size is
then updated in place instead of re-created, and a removed one is deleted; a size that no longer
exists is dropped. Those sizes stay in the reported account set. A reload rebuilds Step 6 from the
list, so switched-off sizes then disappear; see [API_GAPS.md](./API_GAPS.md#updated-sku-contract).

The final read must confirm every new size before Step 6 succeeds. If a successful response leaves
a size missing, the wizard retains the confirmed IDs and shows a save error. A failed batch may
have saved some sizes; retry reads the account again and groups only the remaining creates.

Continue on Steps 4-6 skips the save, and with it the account reads that precede and follow each
write, while the step's catalog matches what this visit last saved or resumed. The comparison
covers that step and every earlier catalog step, plus the catalog source, so an upstream change
makes a later step save again. A resume vouches only for the steps before the one it opens on, and
only for a step that took the account copy along with every catalog step before it. A failed save,
local edits on that step or an earlier catalog step that outrank the account on entry, or a change
of vendor leave the step unvouched, so it saves as before.

Steps 7-9 apply the same rule to their request bodies, compared exactly as they would be sent:
the checkout options for Steps 7 and 8, which share one payload (each step's section plus the
other's saved values) and so one comparison, and the storefront write for Step 9. These steps are vouched for only by a save in
this visit, except approved Step 9 whose complete editable settings are now hydrated from the
storefront read. Unfinished setup's defaults and stored checkout options still need an explicit save.

Only explicit removals and the existing legacy fulfillment-only workaround delete sizes. Removal
uses `DELETE /v1/vendors/{vendor_id}/skus/{sku_id}`, a hard delete: re-adding the same size creates
a new SKU ID. Its effect on existing orders that reference the size is unverified. Step 6
has no fulfillment controls; old drafts can still carry those flags, which the PATCH contract
cannot update. That remaining exception and the limits of live verification are recorded in
[API_GAPS.md](./API_GAPS.md#updated-sku-contract).

**Mapping** — `src/shared/api/mappers/vendor.ts` (`mapVendorToStore`, `mapVendorTheme`)
absorbs the backend's inconsistent field naming (`business_name` *or* `name`, `distance_km`
*or* `distanceKm`, `price` *or* `selling_price`, `veg` *or* `is_veg`) and supplies defaults.
That normalisation belongs here and nowhere else — don't re-do it inline in a page.

**Landing discovery** — `listLandingStores(location, signal)` calls the public `GET /v1/home`
operation with its generated required query type (`service_area`, `latitude`, and `longitude`) and
passes request cancellation through the package wrapper. `mappers/landing-store.ts` accepts both
documented vendor identifier spellings, drops unusable rows, and preserves absent card metadata as
absent. It intentionally ignores the ambiguous `image_path`: landing artwork uses explicit
`banner_image`, then `thumbnail_image`, then the store name. Demo mode returns the same presentation
shape from `STORES` without calling Photon or the backend.

**Neighbourhood Market** — `listNeighbourhoodShops` calls public `GET /v1/vendors/shops`
(`searchShops`) with `skipAuth` and no `X-API-Key`. One call carries the selected area
(`service_area`, `latitude`, `longitude`), a keyword of at least two characters, `category_id`
or `category_name`, `taking_orders`, `delivers_here`, and `sort` (`distance` or `name`).
Top rated stays on the client because that sort value is not in the contract. Category chips
still come from `GET /v1/vendors/categories` when that call succeeds, and each chip shows that
row's `icon` when it is an http address. `mapShopDiscoveryStore` joins the category list,
converts `distance_meters` to kilometres, and keeps `slug_name` for the shop link. The public
storefront accepts that slug in place of the numeric vendor id. `GET /v1/home` is unchanged
and remains the landing `new_vendors` feed. Demo mode still filters the local `STORES` list.

The landing-only adapter at `modules/marketing/lib/landing-location.ts` uses Photon's public `/api/`
and `/reverse` operations. It keeps the coordinates returned by the selected prediction. When that
prediction lacks a postal code, it requests up to ten house, street, and locality results within one
kilometre of those coordinates, accepts a six-digit Indian PIN only when the valid nearby candidates
agree, and never replaces the selected coordinates with a nearby feature's point. Browser-location
reverse results follow the same bounded rule and retain the browser coordinates. Conflicting or
missing candidates remain unresolved rather than mixing a guessed service area with exact
coordinates. The shared Photon behavior used by other routes is intentionally unchanged.

A safe public request using the OpenAPI sample coordinates was checked on 2026-09-01. The deployed
response was a successful envelope with `data.new_vendors`; sampled vendor rows used `business_name`,
included both `id` and `vendor_id`, and optionally included explicit `banner_image` and
`thumbnail_image`. Rows with neither image were present. The response's generic `image_path` occurred
on `top_products`, not on the sampled vendor rows, so it is not treated as landing-store artwork.

#### Storefront cart

`src/modules/storefront/lib/cart-actions.ts` connects storefront actions to the app-facing
`cartService`. Live adds and quantity updates apply the returned cart snapshot after API success;
deletion removes the local line after the request succeeds, or locally if it has no backend item ID.
In-flight add/qty writes are tracked per SKU so switching pack size shows a loader instead of a
stale Add.
Mutations for one vendor run in a queue so an older snapshot cannot wipe a later add. A missing
cart *line* ("specified item was not found") refreshes that vendor's cart; it does not clear it.
Sign-out increments a write epoch and drops `md-cart`, so a late response cannot refill the
previous identity's cart. After the next customer OTP, `StorefrontLayout` only applies a
pending add-to-cart. Live cart GET belongs to the shop home and cart pages (checkout hydrates
only when that vendor has no local lines). Demo actions update Zustand directly. The package's
parallel cart wrapper is not used by this path.

`useCartStore` persists lines and summaries per vendor under `md-cart`; replacing one vendor's cart
retains other vendors' lines. Lines are keyed by SKU, so two sizes of the same product stay
independent. Header, cart bar, cart page, and checkout **item counts** use unique SKU lines
(`items_count`), not summed quantity (`total_quantity`) — same as order success/detail. After login, `syncVendorCart` always replaces that vendor from the server — leftover
`md-cart` names from the previous session are not kept. Line labels come from the catalog SKU
(or the size just tapped), not from an older local name. Trace this orchestration when changing
cart behavior.

#### Storefront customer orders

Checkout shows `eligible_delivery_dates` as one estimated window (first to last
date, e.g. `26–28 Sept`), not a picked day. From-cart still sends the first eligible `delivery_date`
when the timing type requires one, and writes that window into `notes`.

Each storefront page owns its HTTP calls:

| Page | Live GETs |
|------|-----------|
| Store list | nearby stores / keyword search |
| Store home | storefront + products (+ cart once if signed in) |
| Product detail | `GET /v1/vendors/{identifier}/storefront/products/{product_id}`; storefront chrome on cache miss |
| Cart | cart; storefront only on cache miss |
| Checkout | checkout_options; storefront on cache miss; cart only if no local lines |
| Location / success / orders | none for chrome (memory cache) |
| My orders | `GET /v1/users/{userId}/orders/history/paged` — page 0 first (`size` 20); next page when the list bottom is visible |
| Order details | `GET /v1/users/{userId}/orders/{orderId}` |

Live customer history uses `mapCustomerOrderHistoryPage` on the paged
container (`result`, `page_number`, `page_size`, `total_elements`,
`total_pages`, `last_page`). Detail goes through `mapCustomerOrderDetail`.
The storefront order-details page renders documented
fields only: `order_id`, `store_name`, `order_status`, `payment_status`,
`delivery_date`, `delivery_method`, `notes`, `customer_name`, `customer_mobile`,
`delivery_address.address.address1`, `order_amount` (`items_count`, `gross_amount`,
`discount`, `delivery_charges`, `service_charge`, `tax_amount`, `amount`), and
`order_items` (`sku_name`, `size`, `quantity`, `unit_price`, `list_price`,
`line_total`, `discount`, `image_path`). Item size stays on its own field; it is
not folded into the name.

#### Vendor product photos

`/vendor/products` shows and replaces the vendor's own photo for each product (MFPS-175).
`vendorImagesService.getProductImage` and `uploadProductImage` call
`GET`/`POST /v1/vendors/{vendor_id}/images` with `image_type=PRODUCT` and `reference_id` set to the
vendor product id (`vendor_product_id` on the `/products/skus` rows). As with logo and banner, the
query carries the type and id, and the multipart body carries only `file`.

- **Vendor's own photo only.** The read returns `image_url: null` when the shop has not uploaded
  a photo, and the page shows **Add photo** and a **Needs photo** badge. It does not use
  `image_path` from `/products/skus`, which may already fall back to the platform photo.
- **One read per visible product.** Each row reads its photo when it mounts, at most six per
  page, and cancels the read when it unmounts. A failed read shows a broken-image thumbnail; it
  does not block prices. The details editor reuses the row's photo and reads it only when the
  row has not.
- **Upload on Save.** The photo is edited in the details editor below, opened from the row's
  photo or **Edit details**. A picked file is checked first (JPEG, PNG, WebP or GIF, at most 3 MB,
  the contract's limits for `PRODUCT`) and only previewed through an object URL, revoked when it
  changes or the editor closes. **Save** uploads it before the description is sent; the row then
  shows the returned URL. A failed upload keeps the picked photo for another Save. Each upload
  returns a new URL.
- **No remove, no thumbnails.** There is no delete endpoint, and the backend serves one photo per
  product; see [API_GAPS.md](./API_GAPS.md#still-open).
- A size without a vendor product id gets no photo control.

#### Vendor product details

**Edit details** (or the photo) on each `/vendor/products` row opens one editor for that vendor
product's photo, product description and product features (MFPS-175): a drawer from the bottom on a
phone and from the right from tablet width, with one Save. `vendorProductsService.getProductDetails` and
`updateProductDetails` call `GET` and `PATCH /v1/vendors/{vendor_id}/products/{product_id}`, where
`product_id` is the vendor product id, through the package's `vendorsService.getProduct` and
`updateProduct`. `src/shared/api/mappers/product-details.ts` owns the mapping and, through
`productDetailsChangesToWire`, the save body that vendor and platform product saves share.

- **The read falls back to the catalog default.** `description` and the features are the vendor's
  own, else the platform product's, with no marker saying which; see
  [API_GAPS.md](./API_GAPS.md#still-open). The editor never uses `image_path` from this read.
- **Only changed parts are sent.** The editor compares against what it loaded and sends only a
  changed `description` and/or `features`; an omitted field is unchanged on the server. This is
  what keeps an unedited catalog default from becoming the shop's own text. A blank description
  and `features: {}` each reset that part to the catalog default.
- **Features are rows.** The view model is `{ description, features: { label, detail }[] }` in wire
  order. `features_type: "map"` becomes rows in key order; `"list"` becomes rows with an empty
  label and the item as the detail; missing features become no rows. The editor shows them as
  Label/Detail rows with sample chips, **Add feature** and Remove, and sends `features` only when the
  rows differ from what it loaded, so untouched list-shaped rows are never sent. Before anything
  is sent, including a picked photo, `src/shared/lib/product-features.ts` checks the
  rows: completely empty rows are dropped, labels and details are trimmed, and a half-filled row
  (so an edited list row with no label) or a repeated label (ignoring case and spaces) blocks the
  save with a message under that row. Features over 16 KB block it with a message under the rows.
  The contract says "max 16 KB" without saying how it is measured; the editor assumes UTF-8 bytes
  of the sent object, 16,384. Writes always send an object, Label → Detail, in row order (`{}` for
  no rows). The generated `JsonNode` type is
  `Record<string, never>`, so the package wrapper widens `features` to an object or array.
- **Saved parts are not resent.** Save uploads a picked photo, then sends the changed text. If the
  text fails after the photo saved, the editor says so and the next Save sends only the text.
- **Read once per page visit.** The editor keeps each product's details while the page is open,
  so reopening a product sends no read. Saving a description or features drops that product's
  copy, because a blank description or `{}` falls back to catalog text only the server knows.
- **Demo.** `demo-state.ts` holds each demo product's catalog default and, separately, the shop's
  own text, both in wire shape. A demo save applies the same omitted/blank/`{}` rules as live.

#### Admin platform catalog

The admin dashboard (`src/modules/admin`, `/admin/*`, ADMIN role only; see
[SESSION.md](./SESSION.md#where-a-session-lands)) reads and edits the platform catalog through two app
services, each with a demo path over `fixtures/platform-catalog.ts` and a live path through the
package's `platformCatalogService`, which sends the session's token (the public `catalogService`
reads use `skipAuth`). `src/shared/api/mappers/platform-catalog.ts` owns the mapping.

- **`platformProductsService.list`** — `GET /v1/categories/{category_id}/products` with
  `pageNumber`, `pageSize` and, only when set, a trimmed `keyword`, `needs_photo=true` and
  `needs_features=true`. Rows map to `{ id, name, categoryName, imageUrl, needsPhoto,
  needsFeatures }` from `has_photo` (else a blank `image_path`) and `features_count`. The response
  is the generic `PaginationResponse`, so rows without a usable id or name are dropped and missing
  paging fields fall back to the request and the page's own rows.
- **`platformProductsService.getStats`** — `GET /v1/categories/products/stats`, optional
  `category_id`. The response is untyped; `total_products`, `needs_photo` and `needs_features` are
  read tolerantly, and a missing or unusable count is `null`, which the page leaves out rather
  than showing a made-up number.
- **`platformProductsService.getDetails`** — `GET /v1/categories/{category_id}/products/{product_id}`
  (ADMIN only). Maps to `{ description, features, imageUrl }` with the vendor product read's
  feature mapping (`mapProductDetailsData` in `mappers/product-details.ts`): a map in key order, a list
  as unlabelled rows.
- **`platformProductsService.saveDetails`** — `PATCH /v1/categories/{category_id}/products/{product_id}`
  with only the changed `description` and `features` (a Label → Detail object; `{}` clears), built by
  the shared `productDetailsChangesToWire`. Never
  `image_path`, which the backend refuses.
- **`platformProductsService.uploadPhoto`** — `POST /v1/catalog/products/{product_id}/image`, multipart
  `file`; returns the response's `image_url`, which changes on every upload. No removal exists.
- **`platformCategoriesService.listAll`** — every platform category: `GET /v1/categories/` page by
  page (100 per page) until the last page. Categories are one flat catalog with no business type.
  The Products picker reads them all. `/admin/categories` reads them once and searches by name,
  counts the categories that need an image or
  a description, filters to them and pages in the browser, since the endpoint has no name search,
  "needs" filters or counts ([gap](./API_GAPS.md#still-open)). One page holds today's catalog; a
  larger one costs one more read per 100 categories.
- **Editor.** `/admin/products` opens the shared `ProductDetailsEditor` (`src/shared/components/`) with
  `platformProductDetailsSource(categoryId)` and admin copy (`src/modules/admin/lib/admin-product-editor.ts`),
  so a chosen photo uploads with Save, as on the vendor side. The details read carries the photo, so the
  source's details and photo reads of one load share a single request.
- **`platformCategoriesService.getTotal`** — `GET /v1/categories/` at page size 1 for the Overview
  category tile; answers `total_elements`, or `null` when the response does not state it (never
  the page's row count).
- **`platformCategoriesService.listBusinessTypes`** — every business type; no screen uses it since
  the Categories filter was removed: the public `GET /v1/business-types/` page by page, each `{ id, type }` mapped to
  `{ id, name }`.
- **`platformCategoriesService.get`** — `GET /v1/categories/{category_id}`, authenticated; the
  read keeps `icon` for the description save.
- **`platformCategoriesService.uploadImage`** — multipart `file` to
  `POST /v1/catalog/categories/{category_id}/image`; resolves with `data.image_url`. The page
  refuses anything but JPEG, PNG, WebP or GIF up to 1 MB before uploading. A chosen image is
  previewed, can be undone or chosen again, and uploads with Save, before the description.
- **`platformCategoriesService.saveDescription`** — `PATCH /v1/categories/{category_id}` with the
  loaded `name` and `icon` (when present) unchanged plus the new `description`; never `image_path`,
  which is read-only. Checked on QA (1 December 2026), the update is partial: fields left out keep
  their values.
- **Demo.** The same filters, paging and counts are computed over the in-memory sample catalog and
  passed through the same mappers. Product saves and photo uploads (object URLs), and category image
  and description saves, change the sample for the page's lifetime, as do categories and products
  authored in [Managed Setup](#managed-setup), which therefore appear here. `resetDemoPlatformCatalog()`
  (also called by `resetDemoState()`) restores the sample. Nothing persists.
- **Checked on QA (1 December 2026)** with a test administrator: the product list, stats (per
  category and whole-catalog), product details, category list and read, and both image uploads
  answered the shapes mapped above; see [API_GAPS.md](./API_GAPS.md#still-open) for what remains
  open.

#### Admin platform vendors

The admin Vendors screen (`/admin/vendors`) reads `platformVendorsService` (demo path over
`fixtures/platform-vendors.ts`, live path through the package's `vendorsService.list`, sent with
the session's token). `src/shared/api/mappers/platform-vendors.ts` owns the mapping.

- **`platformVendorsService.list`** — `GET /v1/vendors/` with `pageNumber`, `pageSize`,
  `name_only=false` (the default `true` answers names and ids only) and, only when set, a trimmed
  `search_key`, `status` (`ACTIVE` | `INACTIVE` | `SUSPENDED`), and `subscription_status`
  (wire enum including `NONE`). `/admin/vendors` always shows the Store status and Subscription status
  filters and sends those params on Search. On QA `search_key` may still match the business name
  only, not the phone number or id
  ([gap](./API_GAPS.md#still-open)). Answers a `PlatformPage<PlatformVendorRow>` whose
  `totalElements` is the platform's vendor count.
- **`platformVendorsService.getTotal`** — the same read at page size 1, answering
  `total_elements`, or `null` when the response does not state it (never the page's row count).
- **Row shape.** The contract types the response as the generic `APIResponseObject`. OpenAPI
  documents each `name_only=false` item as including `created_date`, `live_at_date` and
  `subscription_status`, with an example row that also carries `id` / `vendor_id`, `business_name`,
  `status`, `approval_status`, `owner_name`, `contact_number`, `business_type` and `zip_codes`.
  Rows map `vendor_id` (else `id`), `business_name`, `contact_number`, `status` and
  `approval_status` to `{ id, name, phone, vendorStatus, approvalStatus }`; `owner_name`,
  `business_type` and `subscription_status` to `ownerName`, `businessType` and
  `subscriptionStatus`; `created_date` (else `create_date` or `created_at`) to `createdAt`;
  `live_at_date` (else `live_at`) to `liveAt`; and `zip_codes` (a list or a comma-separated
  string; blanks dropped) to `areas`, the store's pincodes, empty when absent. A row without an
  id or business name is dropped; any other missing field is `null` and the row leaves it out.
  The table columns are Store (id beside the business name, linking to the managed store), Status,
  Approval, Created, Live at, Subscription status and Contact, each showing `—` when the response
  omits its field ([gap](./API_GAPS.md#still-open)). Created and Live at are shown as a human
  date. Search runs only on the Search button, Clear filters resets, and paging offers 10 or 20
  rows (default 10). A `PaginationResponse` or a bare list are both accepted. QA ignored
  `pageSize` (100 rows a page); see [API_GAPS.md](./API_GAPS.md#still-open).
- **Overview.** `/admin/overview` reads `platformVendorsService.getTotal`,
  `platformCategoriesService.getTotal` and the whole-catalog `platformProductsService.getStats`,
  each on its own, for the Vendors, Categories and Products tiles (the stats read's need counts
  are not shown there): a failed read, or a `null` count, marks only its tile **Unavailable**,
  never 0; a failed read also offers **Retry**. Three reads, no more: vendor counts by store state
  would mean paging every vendor, and no platform order count exists, so neither has a tile
  ([gaps](./API_GAPS.md#still-open)). `GET /v1/users/{user_id}/dashboard` is not read: nothing
  shows it is platform-wide for an admin token.
- **Demo.** The sample vendors are searched (name or phone contains, exact id) and paged in memory,
  then passed through the same mapper. Every sample phone number starts with 555.

#### Admin catalog import

The admin Import catalog screen (`/admin/vendors/catalog`) uses `adminCatalogImportService`
(`src/shared/api/services/admin-catalog-import.service.ts`), which also exports
`CATALOG_IMPORT_TEMPLATE_FILENAME` (`vendor-catalog-import-template.csv`).

- **Live API.** `adminCatalogImportService.downloadTemplate` calls
  `adminService.downloadCatalogTemplate` (`GET /v1/admin/vendors/catalog-import/template`,
  `Accept: text/csv`, `responseType: 'text'`, optional `AbortSignal`). It rejects non-string or
  empty, whitespace-only, or BOM-only responses with a 502 `ApiError` (`kind: 'server'`), ensures a single leading UTF-8
  BOM idempotently, and relies on `client/errors.ts` JSON error-string parsing to normalize text
  error bodies (including HTTP 200 `success: false` envelopes).
- **Demo.** Returns a built-in 8-column starter CSV (`category,product,qty,unit,price,mrp,description,sku_code`)
  with 3 sample rows and an idempotent leading UTF-8 BOM, after an abort-aware `demoDelay`, with
  zero HTTP requests.

#### Demo catalog

Demo mode keeps one catalog per store in memory, in wire shape, in `fixtures/demo-state.ts`
(`demoCatalog(vendorId)`, seeded on first use; `resetDemoState()` drops them all). The functions in
`fixtures/vendor-catalog.ts` read and write it, refusing as the backend does (an already assigned
category, a duplicate size, a size added while a submitted store awaits approval), and the services pass
their answers through the same mappers as Live.

- **Which store.** A numeric id is a managed store from the sample vendors
  (`fixtures/platform-vendors.ts`); an unknown numeric id answers `404`, as its context read does.
  A store still in setup starts empty; any other starts with one sample category, its first three
  products and their sizes, with ids from a block of its own. Every other id is the one regular demo
  vendor, which keeps its existing seeded products and sizes. Stores never share rows.
- **Demo branches in `vendor-onboarding.service.ts`.** `getCategories`, `getProductsByCategory`,
  `getMeasurements`, `getVendorContext`, `getVendorCategories`, `getVendorProducts`,
  `getVendorSkus`, `getVendorSku`, `createCategory`, `createProduct`, `saveCategories`,
  `assignProducts`, `createSkus`, `updateSku`, `updateSkuStatus`, `updateSkuPrice` and `deleteSku`.
  Also Demo: `getVendorProfile`, `getCheckoutOptions`, `saveCheckoutOptions`,
  `getStorefrontSettings` and `saveStorefront`, over the per-store setup records below.
  `getBusinessTypes` lists the sample categories' types, `saveBusinessType` writes the store's
  record, and `goLive` puts a sample vendor still in setup under review.
- **Per-store setup records.** `demoStoreSetup(vendorId)` (`fixtures/demo-state.ts`, seeded on first
  use, dropped by `resetDemoState()`) holds a store's vendor record, checkout, storefront settings
  and whether it is open, in wire shape; `fixtures/vendor-store-setup.ts` reads and writes the
  checkout and storefront, refusing as the backend does, and the services pass the answers through
  the same mappers as Live. A store still setting up starts with no checkout (`404`); any other
  starts with one. Only an open store has a storefront: any other answers `404`, whatever it has
  saved. An unknown numeric id answers `404`; the regular demo vendor keeps its own record. Saving
  Store details writes the store's name to its record, so the context (shell banner), Settings'
  store profile and the platform Vendors list (`fixtures/platform-vendors.ts`, restored by
  `resetDemoState()`) show it on their next read. Logo and banner stay in the existing per-store
  image state, and the public customer storefront fixtures do not follow a Demo save.
- **Authoring.** `createCategory` and `createProduct` add to the shared sample platform catalog
  (`fixtures/platform-catalog.ts`), so the admin Categories and Products screens show them.
- **Switched-off sizes.** Setup's size list (`getVendorSkus`) leaves them out, as Live does, and
  `getVendorSku` still reads one by id. The Products list (`listVendorSizes`) leaves them out for a
  managed store, but the regular demo vendor's keeps its seeded Off size so that state can be shown.
- **Shared with the console.** `vendor-products.service.ts` reads and writes the same catalogs, and
  a managed store's context reports usage from it, so a setup save shows at once on that store's
  Products and Overview.

#### Managed Setup

`/admin/stores/:vendorId/setup` (routing and session rules in
[SESSION.md](./SESSION.md#managed-setup-adminstoresvendoridsetup)) edits a managed store's
categories, products, sizes, delivery, payments and store details with setup's own Step 4-9
components, in Live and Demo alike.

- **Store.** `createManagedSetupSession` (`src/modules/admin/lib/managed-setup-session.ts`) creates a
  `createOnboardingStore('memory')` store: same state and actions as the vendor's, but never
  persisted, so the browser draft is not touched. `ManagedSetupPage` provides it through
  `OnboardingStoreContext` (`src/modules/vendor/store/onboarding-store-context.ts`); the Step 4-9
  components read it with `useContextOnboardingStore` / `useOnboardingStoreApi`, which fall back to
  the vendor's shared store when no provider is present. `SetupCopyContext` words their messages for
  an administrator (`managed-setup-copy.ts`), `CategoryStep` takes `requiresBusinessType: false`,
  and Store details runs with `savesInPlace` and `savesReachStore`.
- **Sections.** `managed-setup-sections.ts` is the registry: each section names its step, account
  reads, validation, dirty check and lock. Sizes, Delivery and Payments are read-only while a
  submitted store awaits approval, whether under review or suspended (`awaitingApproval`); for Sizes
  the session then also gives the store a submission, so `SkuStep` shows its read-only state, and a
  save re-checks the lock. Store details are locked unless `managedStoreState`, which never takes a
  pending approval for one given, is `OPEN`: the storefront read answers `404` before approval. While
  locked only the logo and banner are read, shown and saved (`onlyImagesWhileLocked`), by upload alone
  with no storefront write. `ManagedSetupPage` maps each section id to its component.
- **Delivery and Payments.** Both read `GET /checkout_options` and send the one shared
  `PUT /checkout_options`, built with `checkoutWriteInput`: the section being saved sends its own
  edits and the other section's saved values (its server baseline, never its unsaved edits), so
  neither overwrites the other. Blank consent text is sent as empty, as in setup: the `PUT` keeps what
  it is not sent. Payment details are kept outside the draft, as in setup. A store
  with no checkout (`404`, read as `null`) shows the default delivery settings, which Delivery can
  save untouched and which are not unsaved work until edited; Payments saves without visiting
  Delivery first, says in its save bar that the default delivery settings are saved too, and
  records Delivery's saved copy on success. The checkout is read again after a save, since the
  server trims text and stores only the active schedule's settings, and the read becomes both
  sections' saved copy; after a failed save it is read again before either section saves.
- **Methods setup does not offer.** Setup offers UPI and cash on delivery only, and the `PUT`
  replaces every payment method. So vendor setup and this page both hold any other saved method
  (`ONLINE` with its bank details, `IN_STORE_PAYMENT`, or a newer type with the backend's label) and
  send it back. It counts as a method and can be the default, so a store with nothing else still
  saves; it stays the default until another is picked. Payments only says it is kept
  (`paymentKept`): it has no controls, and its details are never shown. Only bank-transfer details
  are sent back; the `details` of a newer type are not held.
- **Store details.** Reads `GET /v1/vendors/{id}` (the profile) and the storefront together, since
  the storefront's order number falls back to the profile's contact number only when the storefront
  has none; the logo and banner are read on their own, each with its own retry, and hold up neither
  the section nor its save. The save is `saveStorefront` only: never `PUT /v1/vendors/{id}` or the
  business-type `PATCH`. Files chosen are uploaded first (recorded as each lands, so a failed save
  can be retried without uploading again; one whose upload reported an error is read again, since it
  may have landed), and a saved image the administrator did not touch is left out of the `PUT`, so
  the server keeps it. The profile and storefront are read again after each
  save, since the server trims or rewrites some values, and the read becomes the saved copy.
- **Reads.** A section's account reads (`loadAccountResource`) are merged field by field with its
  unsaved edits, as in the wizard. Sizes adds any switched-off size this visit knows by id, since the
  list omits them. A read is redone when the page has been away or another tab announced a write
  (`pageAwayEpoch`), and a read that started before a save landed is retried.
- **Saves.** A section's save goes through `persistStep` for its step only, with the session's
  `isCurrent` predicate (visit open, same administrator, `role: 'admin'`) as the owner check;
  `persistProducts`, `persistSkus` and `persistStep` take that predicate as an optional last argument
  and otherwise default to the vendor signed in when the save starts, with this store active. Steps
  3-8 ask it after their requests and fail the save once it answers false. After
  any save attempt the session invalidates the store's onboarding resources and vendor context, the
  reference cache when it authored an entry (`invalidateReferenceCache`), refreshes the shell's
  context and announces the write to other tabs (`announceAccountWrite`). Opening the page also
  clears this store's resources and the reference cache, so lists are read again. A failed size save
  reads the sizes back, so a retry updates what was stored instead of adding it twice.

#### Vendor dashboard reads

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

#### Vendor platform billing: Live API

Vendor-to-MithraDirect fees are separate from customer recurring deliveries. The existing
`vendorSubscriptionsService` and `/v1/api/subscription-plans` delivery-plan master are not a payment
gateway or platform-fee API. With `isLiveApi()`, Plan, the billing banner, the header button, the
rail's plan chip and Settings' Plan row read the published backend billing API. The
[decision record](./VENDOR_BILLING_DECISIONS.md#live-api-billing--29-september-2026) owns the
product rules and the billing states, as amended by the
[early first fee](./VENDOR_BILLING_DECISIONS.md#early-first-fee--29-september-2026).
[API gaps](./API_GAPS.md#vendor-platform-billing) owns where the backend falls short
([gaps A–L](./API_GAPS.md#billing-gaps-al), including gap K, the early first fee) and the
[production release blockers](./VENDOR_BILLING_BACKEND_BRIEF.md#5-release-blockers), which the
[backend billing brief](./VENDOR_BILLING_BACKEND_BRIEF.md) owns with each gap's detail. Code comments tag each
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
  moves from ₹299 to the team's ₹399 ([gap L](./API_GAPS.md#billing-gaps-al), a temporary
  exception). Rupee amounts need no conversion; the OpenAPI examples' paise are a backend
  documentation bug ([gap G](./API_GAPS.md#billing-gaps-al)). No monthly entry takes the read error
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
  ([gap K](./API_GAPS.md#billing-gaps-al)). Set up AutoPay and Turn off AutoPay are not Live API behavior.
- **Pay ₹399 with Razorpay** in Payment failed and Shop closed pays for a new period now.
- **Keep shop open** in Stopped and AutoPay off pays ₹399 now for the month after the paid-through
  date.
- **Stop the plan** in Paid, including while free days are kept, asks once and then calls cancel.
- The header and banner label these "Pay ₹399", "Keep open · ₹399" or "Shop plan".

A Checkout action runs subscribe, Checkout, then `confirm` with Checkout's values, then a poll.
Subscribe is never retried; a repeat while pending returns the same subscription (after the trial
end, that reuse is [gap I](./API_GAPS.md#billing-gaps-al)). A dismissed
Checkout changes nothing; one closed after a failed attempt shows the purpose's failure line with
Razorpay's reason.

**Refresh and retries.**

- `TEMP(vendor-billing-reads)`: this behavior stands in for a query cache;
  [VENDOR_BILLING_READS_TARGET.md](./VENDOR_BILLING_READS_TARGET.md) owns the target, request counts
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
  ([gap A](./API_GAPS.md#billing-gaps-al)) and subscribe's 409 from Stopped or AutoPay off
  ([gap E](./API_GAPS.md#billing-gaps-al)) have their own lines. Subscribe's 500 after the trial
  ([gap I](./API_GAPS.md#billing-gaps-al)) shows the backend's copy through `getErrorMessage`. Since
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
  `latest_payment_status` ([payment outcome gap](./API_GAPS.md#billing-read-gaps)), which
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
([gap G](./API_GAPS.md#billing-gaps-al)). The titles are "Payment received",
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

#### Vendor platform billing preview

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

##### Local Razorpay Test backend (development demo)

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
[backend brief](./VENDOR_BILLING_BACKEND_BRIEF.md#4-required-behavior-by-flow), not dev's gaps:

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

### 3.4 The demo/live switch

```ts
// src/shared/api/mode.ts
export function isLiveApi() {
  return getClientConfig().useApi || isApiEnabled()
}
```

`isApiEnabled()` (`src/shared/api/config.ts:21`) is true only when `VITE_USE_API` is exactly
`'true'` or `'1'`. `useApi` starts as that same value and can be changed at runtime via
`configureApiClient({ useApi })`.

> **The runtime override is one-way.** Because the two are `OR`-ed and `useApi` is *seeded*
> from the env var, `configureApiClient({ useApi: false })` cannot turn live mode **off** when
> `VITE_USE_API=true` — `isApiEnabled()` still returns true. You can force live mode on, never
> off. To run against fixtures, change the env var and restart the dev server.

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
npm run sync:api        # both (see caveat)
```

`openapi.json` and `schema.d.ts` are **generated** — never hand-edit them. Re-run after any
backend change and commit the diff.

> **Caveat on `sync:api`:** the root script delegates to the package's own `sync`, which is
> `node ./scripts/fetch-openapi.mjs && pnpm generate` — it shells out to **pnpm** even though
> this repo is npm-managed. It works only on machines that happen to have pnpm installed. The
> portable equivalent is `npm run fetch:openapi && npm run generate:api`. (A stray
> `pnpm --filter` reference also survives in the header comment of
> `packages/api-client/src/index.ts`.)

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
- **The `useApi` runtime override can't disable live mode** — see §3.4.
- **A 200 can throw.** `assertApiSuccess` rejects any envelope with `success: false` — §3.1.
- **`configureApiClient` rebuilds Axios asynchronously.** `packages/api-client/src/client/config.ts:28`
  fires `void import('./http').then(({ resetHttpClient }) => resetHttpClient())` without
  awaiting it. Since every other file imports `./http` statically, this also produces a Vite
  mixed-static/dynamic-import warning at build time and no actual code splitting. The real
  risk is narrow but genuine: a request issued before that import resolves runs against an
  Axios instance built without the just-configured `onUnauthorized`, so a cold-load 401 can
  fail to trigger logout.
- **`sync:api` needs pnpm** despite this being an npm repo — see §8.
- **After login the live cart is always replaced from the server** — see [Storefront cart](#storefront-cart).
- **`useAuthStore.login`/`register` are demo-only service actions.** The login screens use OTP;
  see [authentication status](../README.md#authentication-status).
- **Tokens are readable by JavaScript.** localStorage is an interim choice; any XSS is a
  session compromise. `SESSION.md` covers the intended migration to httpOnly cookies.
- **Storefront details and products load separately.** App `catalogService.getStore` uses the
  package storefront wrapper and returns an initially empty product list. Use `listStoreProducts`
  for the paginated catalog; the initial `Store.products` value does not establish an empty catalog.
- **`pnpm-workspace.yaml` is unused** — §2.
