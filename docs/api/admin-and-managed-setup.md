# Admin, demo catalog and Managed Setup API behavior

Admin catalog, vendors and import, the Demo catalog and Managed Setup.
Part of [API architecture](../API_ARCHITECTURE.md): layers, transport, app services and the demo/live switch.

## Admin platform catalog

The admin dashboard (`src/modules/admin`, `/admin/*`, ADMIN role only; see
[SESSION.md](../SESSION.md#where-a-session-lands)) reads and edits the platform catalog through two app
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
  "needs" filters or counts ([gap](../API_GAPS.md#still-open)). One page holds today's catalog; a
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
  answered the shapes mapped above; see [API_GAPS.md](../API_GAPS.md#still-open) for what remains
  open.

## Admin platform vendors

The admin Vendors screen (`/admin/vendors`) reads `platformVendorsService` (demo path over
`fixtures/platform-vendors.ts`, live path through the package's `vendorsService.list`, sent with
the session's token). `src/shared/api/mappers/platform-vendors.ts` owns the mapping.

- **`platformVendorsService.list`** — `GET /v1/vendors/` with `pageNumber`, `pageSize`,
  `name_only=false` (the default `true` answers names and ids only) and, only when set, a trimmed
  `search_key` (a phone typed with spaces, hyphens or `+91` is sent as its 10 digits; bare digits
  go as typed), `status` (`ACTIVE` | `INACTIVE` | `SUSPENDED`), and `subscription_status`
  (wire enum including `NONE`). `/admin/vendors` always shows the Store status and Subscription status
  filters and sends those params on Search. The search box promises store name only: on QA `search_key` may still match the business name
  only, not the phone number or id
  ([gap](../API_GAPS.md#still-open)). Answers a `PlatformPage<PlatformVendorRow>` whose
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
  omits its field ([gap](../API_GAPS.md#still-open)). Created and Live at are shown as a human
  date. Search runs only on the Search button, Clear filters resets, and paging offers 10 or 20
  rows (default 10). A `PaginationResponse` or a bare list are both accepted. QA ignored
  `pageSize` (100 rows a page); see [API_GAPS.md](../API_GAPS.md#still-open).
- **Overview.** `/admin/overview` reads `platformVendorsService.getTotal`,
  `platformCategoriesService.getTotal` and the whole-catalog `platformProductsService.getStats`,
  each on its own, for the Vendors, Categories and Products tiles (the stats read's need counts
  are not shown there): a failed read, or a `null` count, marks only its tile **Unavailable**,
  never 0; a failed read also offers **Retry**. Three reads, no more: vendor counts by store state
  would mean paging every vendor, and no platform order count exists, so neither has a tile
  ([gaps](../API_GAPS.md#still-open)). `GET /v1/users/{user_id}/dashboard` is not read: nothing
  shows it is platform-wide for an admin token.
- **`platformVendorsService.create`** — `POST /v1/vendors/` with the profile body
  (`business_name`, `description`, `business_type`, `owner_name`, `contact_person`,
  `contact_number`, `communication_email`, `business_address`, `referred_source`,
  `referred_by`, `fulfillment_type`). `/admin/vendors/new` is the profile form only; it does
  not ask for a CSV. A 201 response is read for `data.id` and `data.message`. A duplicate
  mobile, including QA's `417` with `uk_mobile_number`, is shown on Contact number as
  "This mobile number is already registered. Please use another number." Other failures keep
  a safe `user_message`; an internal `failure_reason` is not shown. The story text names
  `POST /v1/admin/vendors`; the contract and the create example use `POST /v1/vendors/`.
- **Demo.** The sample vendors are searched (name, owner or phone contains, exact id) and paged in memory,
  then passed through the same mapper. Every sample phone number starts with 555. Create adds a
  row for this tab and refuses a second profile with the same mobile.

## Admin catalog import

The admin Import catalog screens (`/admin/vendors/catalog` and `/admin/vendors/catalog/:vendorId`)
use `adminCatalogImportService` (`src/shared/api/services/admin-catalog-import.service.ts`), which
also exports `CATALOG_IMPORT_TEMPLATE_FILENAME` (`vendor-catalog-import-template.csv`) and
`resetDemoCatalogImports`. Wire mapping and phone helpers live in
`src/shared/api/mappers/admin-catalog-import.ts`. A profile created on `/admin/vendors/new` opens
this screen with the vendor id and mobile filled in and still editable. CSV upload stays on the
import screen.

- **Template download (Live API).** `adminCatalogImportService.downloadTemplate` calls
  `adminService.downloadCatalogTemplate` (`GET /v1/admin/vendors/catalog-import/template`,
  `Accept: text/csv`, `responseType: 'text'`, optional `AbortSignal`). It rejects non-string or
  empty, whitespace-only, or BOM-only responses with a 502 `ApiError` (`kind: 'server'`), ensures a single leading UTF-8
  BOM idempotently, and relies on `client/errors.ts` JSON error-string parsing to normalize text
  error bodies (including HTTP 200 `success: false` envelopes).
- **Vendor lookup (Live API).** `adminCatalogImportService.lookupVendor(vendorId, config?)` calls
  `vendorsService.getById` (`GET /v1/vendors/{vendor_id}`, optional `AbortSignal`) and maps
  `{ id, name, phone }` via `mapAdminCatalogImportVendor`. Normalization (`normalizeVendorMobileInput`)
  strips non-digits, removes a leading `91` from 12-digit inputs, and caps at 10 digits. Validation
  (`isValidCatalogImportMobile`) enforces `^[6-9]\d{9}$` in Live API mode and
  `^(?:[6-9]\d{9}|555\d{7})$` in Demo mode. The mobile check is strictly client-side and is never
  sent on the upload request.
- **Multipart CSV upload (Live API).** `adminCatalogImportService.importCsv({ vendorId, vendorName?, file, signal? })`
  calls `adminService.importCatalogCsv` (`POST /v1/admin/vendors/{vendorId}/catalog-import`) with a
  `FormData` body containing only the `file` field and an optional `AbortSignal`. Shared HTTP
  transport removes the default JSON `Content-Type` header for `FormData` so the browser sets the
  multipart boundary.
- **Response mapping and structured HTTP `400`.** `mapAdminCatalogImportOutcome` accepts either a
  wrapped `{ data }` envelope (supporting both `success` and `status` markers) or a bare
  `VendorBulkImportResponse`, while preserving the unmodified payload in `raw` for the collapsible
  **Response** viewer. On HTTP `400` failures, `extractStructuredCatalogImportError` checks whether
  the unwrapped body matches the import shape (`status`, `errors`, `summary`, or `rows_failed`) and
  converts it into a `FAILED` outcome carrying `raw`; unstructured errors are rethrown normally.
- **Demo.** `downloadTemplate` returns a built-in 8-column starter CSV
  (`category,product,qty,unit,price,mrp,description,sku_code`) with 3 sample rows and an idempotent
  leading UTF-8 BOM. `lookupVendor` reads `fixtures/platform-vendors.ts` (returning a `404`
  `ApiError` when missing). `importCsv` runs a client-side RFC-4180 CSV simulator (UTF-8 BOM
  stripping, quoted commas, header aliases, required columns, known demo categories, positive
  numeric `qty`, 11 valid units matched case-insensitively, and `₹`/`Rs`/comma-tolerant prices) with
  in-memory per-vendor idempotency keyed by `(product, qty, unit)` so re-uploads report skipped
  rows under `skus_existing`; `resetDemoCatalogImports()` clears that in-memory state. All Demo
  paths honor an abort-aware `demoDelay` with zero HTTP requests.
- **Live QA check (29 December 2026).** `SUCCESS`, `PARTIAL` and `FAILED` imports returned HTTP 200
  with `success: true`; the outcome is `data.status`. Empty, blank-line, header-only and
  missing-column files returned HTTP 400 with `failure_reason` and no `data`, so the page showed an
  inline alert. The structured HTTP `400` path was not observed. `data.details` appeared only when
  rows matched existing SKUs. Open backend issues are in
  [API gaps](../API_GAPS.md#admin-catalog-import-qa-findings).

## Demo catalog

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

## Managed Setup

`/admin/stores/:vendorId/setup` (routing and session rules in
[SESSION.md](../SESSION.md#managed-setup-adminstoresvendoridsetup)) edits a managed store's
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
  records Delivery's saved copy on success. Payments can also upload an optional UPI QR
  (`image_type=UPI_QR`) before that shared `PUT`; the `PUT` still omits `qr_code`. The checkout is read again after a save, since the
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
