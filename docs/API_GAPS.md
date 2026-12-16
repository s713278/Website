# Backend API gaps (frontend tracking)

Endpoints the frontend wants that the backend doesn't have yet, plus the interim workarounds.

Tracked against [Swagger](https://qa-api.mithradirect.com/api/swagger-ui/index.html).
Claims below were checked against `packages/api-client/openapi.json` (117 paths when first checked;
123 since the billing endpoints were added) and the `src/`
tree. See [API_ARCHITECTURE.md](./API_ARCHITECTURE.md) for how the API layer is put together.

> **Scope note.** Some workarounds here belong to the frozen `design-reference/` static prototype,
> not the React app. Those are marked **(static only)** — don't go looking for them in `src/`.

## Shipped (in the spec, use these)

| Endpoint | Use |
|----------|-----|
| `GET /v1/vendors/{identifier}/storefront` | Full public storefront payload by numeric vendor ID or `store_identifier` (theme, hero badges, fulfillment, categories, products, WhatsApp numbers, share link) |
| `POST /v1/vendors/{vendor_id}/delivery-eligibility` | Pincode / lat-lng deliverability check |
| `GET /v1/vendors/{vendor_id}/products/skus` | SKU list backing the storefront product grid |
| `GET /v1/users/{user_id}/dashboard` | Vendor-level insights: `total_customers`, `subscriptions_count` (active/pending/paused/expired/cancelled), `order_status_count`, `payment_dues`. Despite the `users` path it serves vendors — the contract carries both an `Admin Response` and a `Vendor Response` example, and a vendor token returns its own figures. **Empty groups come back as bare `{}`, not zeroed keys**, so read them through a mapper rather than reaching for `.delivered_count` directly. |
| `onboarding.next_step` on `POST /v1/auth/verify-otp` and `GET /v1/vendors/{id}/context` | **The** resume position for an unfinished vendor. 1-based over the ten wizard steps; `11` means setup is complete. Once `onboarding.status` is `COMPLETED` the context omits it (verified after go-live, 24 September 2026) and the frontend reads the status instead. Both endpoints return identical values — verify-otp carries it per vendor under `vendors[].onboarding`, alongside `status` and a human `description` ("Step 8: Payments"). |

Wrapped in `@mithra/api-client` as `storefrontService.get` / `checkDeliveryEligibility`, plus the
flat `getVendorStorefront`, `loadVendorStorefront`, `getVendorProductSkus` in `services/legacy.ts`.

> The customer storefront still renders from the older catalog service (`/v1/vendors/…`). Approved
> onboarding Step 9 now reads the richer storefront to restore its editable settings. The onboarding
> preview remains a draft preview, not a claim that unsaved edits are public.

## Still open

| Gap | Needed for | Interim workaround |
|-----|------------|--------------------|
| Find shops | Neighbourhood Market listing | QA `GET /v1/vendors/shops` (`searchShops`) is the public listing. It takes `service_area`, `latitude`, `longitude`, `category_id` or `category_name`, `keyword`, `taking_orders`, `delivers_here`, and `sort` (`distance`, `name`, `newest`). The page calls it with `skipAuth` and no `X-API-Key`. `GET /v1/home` stays the landing `new_vendors` feed. The deprecated aliases `GET /v1/vendors/search/{service_area}` and `GET /v1/vendors/search/keyword` are no longer used by the market page. The checked-in `openapi.json` does not list `/v1/vendors/shops` yet. |
| `GET /v1/vendors/categories` was not public on QA | Neighbourhood Market chips | QA OpenAPI now describes this as public, with optional `X-API-Key`. The page still calls it with `skipAuth` and no key. On 17 November 2026 QA returned `401` with no token. On failure, the chips are the categories on the shops loaded for that area. A numeric chip sends `category_id` on `GET /v1/vendors/shops`; a name chip sends `category_name`. |
| Public storefront shop-plan status | Hiding a lapsed vendor's customer shop by the [MFPS-66 rules](./VENDOR_BILLING_BACKEND_BRIEF.md#mfps-66-shop-enforcement-is-not-built--blocker): hidden after `trial_ends_at` unpaid, after a halted collection, and while an early ₹399 is unconfirmed after `trial_ends_at`; open while a renewal is collected and until `current_period_end`, even when `CANCELLED` | `GET /v1/vendors/{identifier}/storefront` does not document `subscription.status` / `subscription_status`, and on 30 September it still served a lapsed shop in full. The React shop reads either field when present and hides the shop on `HALTED`, `CANCELLED` or `EXPIRED`, which would hide a paid shop early ([gap H](#billing-gaps-al)); otherwise it shows the normal store. Backend should enforce visibility and expose the result on this public payload. |
| `GET /v1/vendors/{id}/storefront/products` | Paginated public product grid (`page_number`, `page_size`, `result[]`, `last_page`) | Call the live path from `storefrontService.listProducts` + `mapStorefrontProductPage`. Chip labels may append price until names exist. Frontend maps name→numeric id from products when possible; otherwise filters client-side by category name. |
| `GET /v1/vendors/{identifier}/storefront/products/{product_id}` | Product detail with every variant in one object | Called from `storefrontService.getProduct` + `mapStorefrontProductDetail`. Public (`skipAuth`), so a 401 is not refreshed or retried. 404 is an unavailable product. The checked-in OpenAPI snapshot does not list this path yet. |
| `GET /v1/vendors/{identifier}/storefront/contact-us` | Contact page: business name, owner, phone, main address, extra addresses, social links. The shop calls `storefrontService.getContact` and maps the response with `mapStorefrontContact`. 
| `catalog_preview` on `GET /v1/vendors/{vendor_id}/context` | Account catalog details and counts for the setup phone preview without separate catalog reads; see the [backend requirement](#backend-request-account-catalog-summary-for-the-phone-preview). | The frontend already maps the block (`mapVendorContext`) and shows it when present ([hydration](./API_ARCHITECTURE.md#vendor-setup-account-hydration)). Until the backend adds it, a submitted Step 10 reads context + profile only and its phone preview shows no categories or products and 0 / 0 / 0. |
| Per-order WhatsApp message | Server-owned WhatsApp order text | Build the string client-side. (A bare `/v1/whatsapp` GET/POST exists but is not a per-order message endpoint.) |
| Rich product attributes on the storefront payload | Ingredients / nutrition / rating on the PDP | None. `ProductDTO` is `id`, `name`, `description`, `measurement_unit_id`, `image_path` — the spec itself calls it "lightweight". Pull detail from the SKU endpoints or fixtures. |
| Guest cart → merge on customer OTP | Browse anonymously, then sign in without losing the cart | Cart is local-only (`md-cart` via `useCartStore`) and never syncs, so there is nothing to merge yet |
| Coupon codes | Cart promo CTA | **(static only)** — `MITHRA50` / `HOME50` are hardcoded in `design-reference/assets/js/storefront.js`. The React app has no coupon UI. |
| Canonical payment-detail keys | A customer-facing consumer for bank details | **No bank/payout endpoint exists anywhere in the contract** — no path, schema or property matching bank/ifsc/payout. `details` is a free-form JsonNode that round-trips whatever it is given (verified). The wizard writes `{account_holder_name, account_number, ifsc_code, bank_name}` under `ONLINE`, matching the documented `upi_account` style. Backend must confirm these keys and that a consumer renders them. |
| Public store reachability | Sharing a store after go-live | `store_identifier` **is** generated at go-live (`slug-vendorId`) and `/stores/{identifier}` resolves it, but the public storefront returns `404` until an admin sets an approved `approval_status` (`APPROVED` in the documented contract). Share controls therefore unlock only on approval. `share_link` is still a relative API deep link, not a web URL. |
| Stable go-live validation contract | Link backend readiness failures to the responsible wizard step | Go-live succeeds with a plain string (`"Vendor is now active and pending admin approval"`); the failure shape is undocumented and untested. Errors fall back to `getErrorMessage`. |
| Approval reset during go-live | Keeping an approved vendor able to add sizes after completing setup | A September 2026 test report describes an already `APPROVED` account returning to `approval_status: PENDING` after Step 10 called `POST /v1/vendors/{vendor_id}/go-live`. This transition still needs backend review, including how existing approval should be preserved and the intended status after onboarding. The frontend requires an approved status for submitted size additions (`APPROVED`, plus the current `ACTIVE` compatibility value). The completed-and-approved UI flow passes with simulated responses; a live check of that combined state awaits an approved account. |
| Approval status vocabulary | Identifying approved vendors consistently | The documented contract and existing fixtures use `approval_status: APPROVED`, while a current supplied vendor context reports `approval_status: ACTIVE`. The frontend treats both as approved at its status boundary; the backend should publish one canonical enum and clarify whether `ACTIVE` belongs to `vendor_status` only. |
| ~~QR sharing~~ **closed 21 Sep 2026** | The ticket's offline-friendly QR requirement | The dashboard and approved setup Step 10 generate the QR in-browser from the canonical storefront URL. Vendors can save the PNG, and the native file-share action appears only when the device supports sharing that file. |
| Readable storefront before approval | Restoring Step 9 branding when a vendor resumes | `GET /{identifier}/storefront` is the only read carrying theme, tagline, badges and welcome message, and it `404`s until `approval_status: APPROVED` — exactly the vendor who needs it cannot use it. Resume repopulates the store name from the vendor record and keeps this owner's local copy of the other Step 9 fields. On another device or after the local draft is cleared they return to defaults. Logo/banner URLs restore separately through the authenticated images read. |
| Saved business type is not readable or enforced | Locking the business type once a category is saved | `"Others"` doubles as "not chosen", vendor categories carry no type, and a type PATCH is accepted even after categories (they stay, mismatched). The wizard locks once categories exist, re-reads before type and first-category writes, and for `"Others"` checks the category list, which no longer tells types apart (temporary, `TEMP(onboarding-saved-type)`). See [below](#saved-business-type-is-not-readable-or-enforced). |
| Per-SKU fulfillment flags | Restoring Step 6 exactly | Neither the SKU list nor `GET /skus/{sku_id}` exposes `home_delivery` / `store_pickup`, though both are writable. A resumed SKU defaults both to true. |
| Vendor-triggered approval | Testing the approval transition end to end | `PATCH /approval` returns `500` for a vendor token, so vendor credentials cannot exercise the administrator's approval transition. Login and a single active-size create/read-back have been verified with a manually approved live test account; this does not verify the approval transition itself. |
| Date-scoped vendor revenue | The dashboard's "Today's sales" tile, and any earnings figure a vendor is shown | **No aggregate revenue endpoint exists** — all 117 paths enumerated, zero matches for revenue, sales, earning, payout, settlement, income, transaction, invoice, billing or payment. `GET /v1/users/{user_id}/dashboard` carries `payment_dues.paid_amount`, but it is **cumulative, never date-scoped**, so it cannot answer "today". The only derivation available is paginating `GET /v1/vendors/{id}/orders/?start_date=&end_date=` and summing client-side: both bounds are honoured live and a malformed date returns `417`, so the filter is real, but this spends N requests to produce one number and the per-order amount field is **unconfirmed** — no test vendor has orders yet. Backend should expose a date-scoped vendor revenue aggregate. Until then a vendor-facing revenue figure is either omitted or explicitly labelled cumulative. |
| Profile update contract differs from measured behavior | Safely editing an approved store's names | `PUT /v1/vendors/{id}` exists; the earlier universal JPA-failure claim was retracted by the 6 September source correction after successful gone-live and unfinished-vendor tests. The schema still requires `assign_categories` and omits partial-merge semantics. Approved Step 9 uses the [scoped profile exception](#approved-store-profile-updates); dashboard Settings stays read-only. |
| 14-day trial in production | The agreed 14-day free trial and access enforcement | Go-live now starts a trial (on dev a successful go-live counts as complete and approved; once a vendor verification step exists, the trial must start at approval), and `GET /v1/vendors/{vendor_id}/subscription` carries `trial_started_at` and `trial_ends_at`. Dev deliberately runs a 1-day trial so subscriptions come due quickly; production must give 14 days, a [release blocker](./VENDOR_BILLING_BACKEND_BRIEF.md#5-release-blockers). The app counts days from `trial_ends_at` and assumes no length. |
| Vendor platform billing | Vendor-to-MithraDirect recurring fees, trial eligibility, verification and store access | The backend published its own billing API, and the Live API reads it. Gaps A–L are summarised [below](#vendor-platform-billing); the [backend billing brief](./VENDOR_BILLING_BACKEND_BRIEF.md) owns their detail and the production release blockers. The explicitly labeled [development preview](./VENDOR_BILLING_PREVIEW.md) stays demo-only; it never grants real access. |
| `eligible_features` is unexplained | Deciding what a plan actually unlocks | Live returns `["DASHBOARD","VIEW","CATALOG"]` where the doc example returns five entries including `ORDERS` and `PRICES`. Nothing documents what the list governs. Mapped but **not** used for gating: gating on it would hide Orders from every FREE-tier vendor, which is currently all of them. |
| No rejection reason | Telling a rejected vendor what to change | `approval_status` includes `REJECTED` (`ApprovalStatusRequest`), but no field anywhere carries why. The dashboard can only say "Setup needs changes" and point at support. |
| ~~No courier partner list~~ **closed 10 Sep 2026** | Setting an order to SHIPPED with tracking | `GET /v1/courier-partners` **does** return real seeded partners (id 1 `DTDC`, 2 `PROFESSIONAL_COURIER`, 3 `INDIA_POST`, …) with a `tracking_url_template`, so `courier_partner_id` is obtainable. The earlier "no endpoint lists them" claim was wrong. The console still advances through `POST …/orders/bulk-status-update` rather than tracking — see the row below for why. |
| `POST /orders/{id}/tracking` bypasses transition validation | Nothing — this is a warning, not a gap to work around | The route sets `SHIPPED` **from any live state with no hop validation**: verified setting `SHIPPED` directly from `PENDING` (a two-hop skip) and from `SCHEDULED`, both HTTP 200, where `bulk-status-update` refuses the same skips. It is also the only order write that returns the full order DTO, and it is faster. **Do not build on it.** Inferred to be a validation gap rather than a feature; a console action that depends on the backend failing to enforce its own rules breaks when that is fixed. See `docs/adr/0004-new-means-scheduled.md`. |
| **Nothing can record a payment** | Any vendor-facing write of a customer order payment (vendor platform-fee billing is separate: see [Vendor platform billing](#vendor-platform-billing)) | Re-verified exhaustively 10 Sep 2026. `PATCH /v1/vendors/{v}/orders/{id}` and `PATCH /v1/orders/{id}` — the only two routes carrying `payment_status` — both return **417 for every body including `{}`**, a Jackson `Type definition error` on `OrderUpdateRequest` that fails before the body is read, so no body shape can pass. `PATCH /v1/users/{u}/orders/{o}` has no payment field and **returns a false `200` "Order updated successfully."** for `{"payment_status":"PAID"}` while changing nothing — never call it, and never treat its 200 as confirmation. All 117 paths were searched for `payment\|pay\|txn\|transaction\|settle\|razorpay\|upi\|invoice\|receipt\|collect`: **zero matches**, and there is no `/v1/payment-types`. `PaymentDTO` exists but hangs off a dead legacy route (`Cannot invoke "Cart.getId()" because "cart" is null`). `DELIVERED` does not auto-mark an order paid. **Interim:** the vendor console keeps the flag on the device — `docs/adr/0003-payment-status-is-a-device-local-vendor-record.md`. |
| `POST /v1/orders` is not implemented | Creating an order by any route but the cart | Returns `417 "createOrder from CreateOrderRequest not yet implemented"`. The React checkout now uses `POST /v1/orders/from-cart` (`CreateOrderFromCartRequest`). Every order that route creates arrives `order_status: SCHEDULED`, never `PENDING` — which is why the console's "New" bucket is `SCHEDULED`. Note the contract's own description of `POST /v1/orders` claims *"Order status set to PENDING by default"*; it cannot, because it does nothing. |
| Customer history/paged has no vendor filter | Store-scoped My orders (`/stores/{id}/orders`) | `GET /v1/users/{id}/orders/history/paged` takes only `page` and `size`. The page walks pages until this shop has rows (or `last_page`), then Load more does the same. Backend should accept a vendor id so one request can return that shop's page. |
| from-cart needs a backend `address_id` | Home-delivery checkout | Local pins are `addr-*` ids, not server rows. Checkout PATCHes `NameAndAddressRequest` with `setAsDefault=true` for the confirmed pin, then sends the returned id on from-cart. It reuses an older AddressDTO only when that save returns no id. Live validation requires `address1`, `city`, `country`, `latitude`, `longitude`, and `zipCode` — the OpenAPI “valid keys” list omits lat/lng and is wrong. Missing those keys returns `400` `Address validation failed.` There is still no dedicated create-address endpoint that guarantees an id. |
| STORE_PICKUP without `pickup_options.stores` | Store-pickup checkout (`pickup_slot` / `pickup_address_id`) | OpenAPI: STORE_PICKUP requires `pickup_address_id` (vendor store id) and `pickup_slot` (Morning/Evening), validated against that store’s configured slots from `GET …/checkout_options` → `pickup_options.stores[].pickup_slots`. Live vendor 371 (5 Oct 2026) returns `delivery_methods: ["HOME_DELIVERY","STORE_PICKUP"]` and a pickup message, but `pickup_options.stores: []` and `delivery_slots: []`. from-cart then `400` `pickup_slot is required for STORE_PICKUP`. Frontend maps stores/slots dynamically and blocks place when none are returned — it does not invent Morning/Evening. Backend should return at least one store with `store_id` and `pickup_slots` whenever STORE_PICKUP is offered, or stop advertising STORE_PICKUP until slots exist. |
| Customers cannot cancel their own orders | A customer-facing cancel control | `PATCH /v1/users/{u}/orders/{o}` refuses any status change past `PENDING` (`400 Cannot change status from SCHEDULED. Order is locked for further changes.`), and orders arrive `SCHEDULED`. So the customer route is unreachable in practice and **every cancellation comes from the vendor**, via `PATCH /v1/vendors/{v}/orders/{id}/cancel`. |
| `cancelReason` vs `cancel_reason` | Cancelling an order | `CancelOrderRequest` uses camelCase `cancelReason`, while `OrderUpdateRequest` and `BulkOrderStatusUpdateRequest` both use snake_case `cancel_reason`. The frontend sends camelCase to the cancel endpoint only. |
| ~~Unverified order row shape~~ **closed 10 Sep 2026** | Rendering the orders list | Measured against 13 real orders on the probe vendor across `SCHEDULED`, `IN_PROCESS`, `DELIVERED` and `CANCELLED`. `payment_status` was `DUE` and `payment_method` was `CASH_ON_DELIVERY` on **all** of them. The list row still carries **no creation timestamp**, so the delivery-date-only constraint is unchanged; still open as the placed-date row below. |
| No placed date on either order read | The vendor order row's age line ("Today", "2 days ago") and newest-first order lists | Verified 4 Nov 2026 on QA: neither `GET /v1/vendors/{vendor_id}/orders/` rows nor `GET /v1/vendors/{vendor_id}/orders/{order_id}/items` carry a placed or created date. The contract lists `order_date` on `OrderDTO`, but the live items read omits it. The list also has **no sort parameter** (filters are `mobile_no`, `start_date`, `end_date`, `order_status`, `page`, `size`); it comes back by `delivery_date` descending, with order ids mostly but not strictly descending. **Interim:** rows show no age line and keep the API order; the frontend does not sort client-side. Backend should return the placed timestamp on both reads and accept a newest-first sort. |
| Order list row lacks a customer name and an item preview | A one-line order row: customer name, first item (name, size, quantity) and "+ N more" | Verified 4 Nov 2026 on QA: a list row carries `mobile` but no `customer_name`, no item names and no product-line count. `items_count` is the **total units**, not the line count (e.g. 7 units over 5 lines), so "+ N more" cannot be derived. The items read has all of it (`customer_name`, `order_items[]` with `sku_name`, `size`, `quantity`), one order per request. **Interim:** rows show the customer's mobile and "N items" (units) from `items_count`. The list mapper already reads `customer_name`, so a list row that gains it shows a name with no frontend change. Backend should add `customer_name`, the first line's name, size and quantity, and a line count to the list row. Standby alternative if the team prefers: one `GET …/orders/{order_id}/items` per visible row (5 per page), not built. |
| Ownership and lifecycle for vendor-authored catalog entries | Letting a vendor control what they add to the shared catalog | Vendor tokens can create categories and products, but the entries are shared immediately and have no vendor ownership, delete-own or moderation lifecycle. Detailed below. |
| Removing a vendor product photo | A vendor removing their photo, or going back to the platform photo | No delete or clear exists for `image_type=PRODUCT` (or for the platform `CATALOG_PRODUCT` image). `/vendor/products` offers add and replace only. Backend should define an authorized clear that reverts the shop to the platform photo. |
| Product photo flags on the vendor list | A "need a photo" count and filter across the whole catalog | The ticket (MFPS-175) lists `GET /v1/vendors/{id}/products/stats` with `needs_photo`, and `has_photo` on the product list, but neither is in the 24 November 2026 OpenAPI. `/vendor/products` reads photos only for the products on screen, so it shows a per-row **Needs photo** badge and no catalog-wide count. |
| Customers cannot see vendor product features | Customers reading the features a vendor saves | `PATCH /v1/vendors/{vendor_id}/products/{product_id}` saves `features`, but `StorefrontProductResponse` (storefront product list and single product) returns `product_description` and no features, so the storefront shows none. Vendor feature editing ships with copy that does not promise customer visibility. Backend should add `features_map` / `features_type` (vendor's own, else the catalog default) to the storefront product payload. |
| Vendor product text does not say whose it is | Telling a vendor whether a description or features are their own or the catalog default, and offering "reset to catalog default" | `GET /v1/vendors/{vendor_id}/products/{product_id}` returns the vendor's `description` and features, else the platform product's, with no marker. The editor sends only fields the vendor changed, so an unedited catalog default is never copied into the vendor's own. Backend should add a per-field source flag (for example `description_source`, `features_source`: `VENDOR` / `PLATFORM`). |
| Product thumbnails | Up to five extra square photos per vendor product, as the design reference's product editor shows | Rechecked 25 November 2026: `image_type=PRODUCT` stores one image per vendor product (`tb_product_vendor.image_path`), and each upload replaces it. `THUMBNAIL` is the shop logo, not a product image. No product read returns a list of images. `/vendor/products` offers the main photo only. Backend would need an ordered product gallery: upload, replace and remove by position (max five), returned on the vendor and storefront product reads. |
| Product Instagram link | A vendor linking an Instagram reel or post to one vendor product, as the design reference's product editor shows | No product-level link exists: `UpdateVendorProductRequest` accepts only `description` and `features` (`image_path` returns 400), and `instagram_url` / social links are per shop. The vendor product editor omits the field. Backend would need an optional, validated `instagram_url` on the vendor product (PATCH and storefront product payload). |
| Product feature flags on the vendor list | A "No features" badge, count and filter on `/vendor/products` | Features are readable only per product (`GET /v1/vendors/{vendor_id}/products/{product_id}`), so a per-row badge would cost one read per row. The list shows no feature status. Backend should add `features_count` to the vendor product list and `needs_features` to the stats endpoint noted above. |
| Removing a platform product photo | An administrator removing a wrong catalog default photo from a platform product | `POST /v1/catalog/products/{product_id}/image` adds or replaces it; no endpoint clears `tb_product.image_path`, and the PATCH refuses `image_path` (400). The admin product editor offers add and replace only. Backend should define an ADMIN clear for the platform product image. |
| Platform product details read is ADMIN only | A Customer Care user editing platform products | `GET /v1/categories/{category_id}/products/{product_id}` is ADMIN only, while the product list, stats and photo upload also allow CUSTOMER_CARE. Customer Care is out of scope for the admin dashboard, so nothing is built around it; if that audience is added, the backend should open the details read to the same roles as the list and upload. |
| No platform product list across categories | One searchable list of every platform product, and a catalog-wide "needs photo / needs features" list | Products are listed only per category (`GET /v1/categories/{category_id}/products`); only the stats read (`GET /v1/categories/products/stats`) works without a category. The admin Products screen therefore shows one category at a time, with catalog-wide counts but no catalog-wide rows. Backend should add an all-categories product list with the same `keyword`, `needs_photo` and `needs_features` filters and paging. |
| Removing a platform category image | An administrator clearing a category's image | `POST /v1/catalog/categories/{category_id}/image` replaces the image; no endpoint clears it, and `image_path` is read-only on `CategoryDTO` (400 if sent). `/admin/categories` offers add and replace only. Backend should define an authorized clear for `tb_category.image_path`. |
| Search, needs filters and counts on the category list | Searching platform categories, the "need an image" and "need a description" counts and filters on `/admin/categories` | `GET /v1/categories/` takes `pageNumber`, `pageSize`, `sortBy` and `sortOrder`, but no `keyword`, no needs filters, and no endpoint counts categories missing an image or description. `/admin/categories` reads every category (100 a page, one read today) and searches, counts, filters and pages in the browser. Backend should add a case-insensitive `keyword`, `needs_image` and `needs_description` filters (as the category products list has `needs_photo` and `needs_features`), and a category stats read, so the screen can page on the server once the catalog grows. |
| ~~Category update fields marked required~~ **closed 16 Dec 2026** | Saving a platform category's description without changing anything else | MFPS-195 removed `business_type` and `business_type_id` from `CategoryDTO`, and the contract marks no field required. The description save sends the loaded `name` and (when present) `icon` unchanged with the new `description`, and never `image_path`. |
| Removing an assigned product | Deselecting a product at Step 5 | `PATCH /v1/vendors/{vendor_id}/delete/products` returns **403 for a vendor** (Admin/Customer_Care only), so assignment is additive. The wizard refuses the deselection and says removal needs support, rather than silently doing nothing. |
| Removing an assigned category | Deselecting a category at Step 4 | **No endpoint exists at all** — verified by exhaustive enumeration, not by guessing routes. `PATCH /categories` appends and `417`s on an already-assigned id. Same treatment as products: the wizard refuses the deselection. |
| Keyword search for onboarding catalogs | Searching the whole category and product catalogs at Steps 4 and 5 | No usable vendor keyword filter; see the [backend request](#backend-request-keyword-search-for-onboarding-catalogs). Search filters only the pages already loaded, and while a search is active more pages load only on Show more. |
| Per-SKU fulfillment updates | Saving legacy drafts with changed delivery/pickup flags | The updated SKU PATCH still omits these flags. Only this legacy case retains delete-then-create; current Step 6 has no per-size fulfillment controls. See [updated SKU contract](#updated-sku-contract). |
| Untyped platform vendor list and missing list filters | The admin Vendors list (search, store-state and billing-state filters, 10/20 paging) and the Overview vendor count | `GET /v1/vendors/` (`getAllVendors`) is documented only as a generic `APIResponseObject` with no example; its OpenAPI query lists `search_key`, `name_only`, `pageNumber`, `pageSize`, `sortBy`, and `sortOrder`, and lacks server-side `status` and `subscription_status` query parameters. Checked on QA with an admin token (1 December 2026): with `name_only=false` rows carry `vendor_id`, `business_name`, `contact_number`, `status`, `approval_status`, `owner_name`, `business_type`, `zip_codes` and `user_id`, in the usual paging envelope with `total_elements`, while omitting `subscription_status` and `create_date`. QA also ignored `pageSize` (always answering 100 rows a page) and matched `search_key` on business name only, not phone number, owner, or ID. The Live request therefore sends only the contracted `search_key`, `pageNumber`, `pageSize`, and `name_only=false`; the **Store state** and **Billing state** filters appear in Demo mode only (where the full filtering and 10/20 paging are implemented) and are withheld on the Live list so no control silently does nothing. Backend should document the item schema, add `status` and `subscription_status` server-side filters, honour `pageSize`, and match `search_key` on business name, owner, phone, and ID. |
| Vendor plan, joined date and setup progress on the vendor list | The Billing state (`subscription_status`) and Joined columns and a dependable Store state on `/admin/vendors` | `GET /v1/vendors/` rows currently omit `subscription_status`, `create_date`, and onboarding progress; billing state is readable only per vendor (`GET /v1/vendors/{vendor_id}/subscription`), so filling it per row would cost one extra read per row. `/admin/vendors` renders all six columns (**Store**, **Owner**, **Type**, **Store state**, **Billing state**, **Joined**), reading `owner_name`, `business_type`, `subscription_status`, and `create_date` tolerantly and displaying `—` whenever the Live API omits them. Store state is derived from `status` and `approval_status` alone: an active store with setup steps left reads by its approval, and a store whose `approval_status` stays `PENDING` after setup reads as under review. Backend should add `subscription_status`, `create_date`, and `onboarding.next_step` to vendor list rows. |
| Vendor counts by store state | Overview tiles for open stores, stores setting up, stores under review and suspended stores | `GET /v1/vendors/` filters only by `search_key` (no `vendor_status` or `approval_status` filter) and no endpoint counts vendors by state. Counting would mean paging every vendor (100 rows a call) on each Overview visit, and the list's states cannot tell setting up from under review (no setup progress; see the vendor plan row above), so Overview shows only the vendor total. Needs one count read returning the number of stores open, setting up, under review and suspended, or a store-state filter on the list whose `total_elements` gives each count. |
| Platform orders today | The Overview "Orders today" tile: orders placed today across the platform | Orders are read only per vendor or per customer; `/v1/orders` is create-only and no platform order list or count exists. `GET /v1/users/{user_id}/dashboard` carries an `Admin Response` example, but on QA (1 December 2026) an administrator who is also a vendor got that vendor's own figures, not platform-wide ones, so Overview leaves it out. Needs a platform order count by date, or confirmation that the dashboard read is platform-wide for an admin. |
| ~~`ADMIN` RBAC on managed-store endpoints~~ **closed 11 December 2026** | Administrator inspecting or editing another vendor's managed store (`/admin/stores/:vendorId/*`) — shell context, Orders, Order Detail, and Settings' read-only Plan row | Verified on QA (11 December 2026) with an `ADMIN` token holding no store ownership of its own against other vendors: `GET /v1/vendors/{vendor_id}/context`, `GET /v1/vendors/{vendor_id}/orders/`, `GET /v1/vendors/{vendor_id}/orders/{order_id}/items`, and `GET /v1/vendors/{vendor_id}/subscription` all return `200` (`404` on `subscription` for an unsubscribed store and `404` on `context` for a nonexistent vendor ID). `ManagedStoreShell` keeps its inline access-denied state with **Back to all stores** (without clearing the administrator's session) if `context` returns `403`, and Settings' read-only **Plan** row still degrades quietly to `Not set` if `subscription` is unavailable or `403`. Backend should still document the permitted roles for these endpoints in OpenAPI. |
| Structured SKU create response | Recording new size IDs without rereading every SKU page after a Step 6 create | `POST /v1/vendors/{vendor_id}/skus` is documented only as a generic `APIResponseObject`, with no response example. On 3 October 2026 dev answered a grouped create with `data: {"id": 3, "message": "[5120, 5121, 5122] SKU(s) created successfully."}`: `id` is the count of sizes created, the SKU IDs appear only inside the message text, and no `price_id` is returned. The frontend does not parse that message. Step 6 rereads `GET /v1/vendors/{vendor_id}/products/skus` after any create to recover SKU and price IDs. The backend should return the created SKUs as structured data (`sku_id`, `price_id`, `quantity_value`, `unit` per size) and document it in the contract. |
| Creating a SKU while under review | Adding a size to a product after a store is submitted | `POST /v1/vendors/{vendor_id}/skus` has returned **`417`** while approval is `PENDING`. Step 6 stays read-only for submitted pending vendors; real `approval_status: APPROVED` reopens size additions within plan limits. Categories/products remain additive in either case. The dashboard's temporary approval coercion is not used here. See [Step 6 behavior](./API_ARCHITECTURE.md#vendor-setup-sizes-step-6). |
| Activation inconsistent with onboarding | Resuming an account activated or approved before setup finishes | A September 2026 supplied context reports `ACTIVE`/`APPROVED` with `IN_PROGRESS` and `next_step: 7` after manual database changes. The frontend honors explicit onboarding progress; activation and approval cannot skip remaining steps. Backend writes should preserve that invariant and document the precedence for conflicting fields. See [entry routing](./SESSION.md#where-a-session-lands). |
| Legacy SKU unit vocabulary | Keeping existing real-account sizes aligned with the backend measurement catalog | New writes use the backend's units, but this work does not migrate SKUs already written with the frontend's old unit vocabulary. Detailed below. |
| Unimplemented shipping strategies | Flat / tiered / weight-based delivery pricing | `FLAT`, `ZIPCODE_TIERED` and `WEIGHT_BASED` are in the enum (and `FLAT` even has a documented example) but return `No validator registered for shipping strategy type`. Only `ORDER_AMOUNT_THRESHOLD` and `ZIPCODE_THRESHOLD` work. A flat charge is expressed as `ORDER_AMOUNT_THRESHOLD` with a zero threshold. |
| Unvalidated `scheduling_config` | Trusting the delivery schedule a vendor configures | The backend stores `scheduling_config` **verbatim without validation** — even `{}` is accepted. `FIXED_WINDOW` and `CUSTOMER_SELECT_DATE` keys come from documented examples; `PREDEFINED_DAYS` and `INSTANT` keys are our own snake_case and no consumer contract confirms them. |
| Unique `cart_item_id` per cart line | Quantity + / − / remove by `PUT`/`DELETE /cart/items/{cart_item_id}` | 

### Backend request: account catalog summary for the phone preview

**Required addition, not a shipped contract:** add `catalog_preview` inside the response envelope's
`data` object on `GET /v1/vendors/{vendor_id}/context` (`GET /context` within the vendor routes).
The phone preview needs this account summary to show its product showcase and Categories / Products /
Sizes counts before the corresponding setup steps have fetched their full account resources,
including when a submitted vendor returns directly to Step 10.

Required shape (field names below are illustrative, not sample account data):

```js
catalog_preview: {
  categories:       [{ id, name }],
  products:         [{ id, name, category_id, image_url, price }],  // price = lowest active sale price
  active_sku_count: 12 // example count
}
```

- `categories`: the complete list of categories assigned to this vendor, with numeric `id` and
  display `name`. The Categories count is `categories.length`.
- `products`: the complete list of products assigned to this vendor, with numeric `id`, display
  `name`, `category_id` linking to a category in this summary, and `image_url` for the preview card
  (`null` when unavailable). The Products count is `products.length`; these arrays must not be
  paginated or truncated to a showcase sample, because the frontend derives the counts from them.
- `price`: the product's lowest active SKU sale price, in rupees, or `null` if there is no active
  sale price. Do not substitute a list price or zero for a missing sale price.
- `active_sku_count`: a non-negative integer counting the vendor's active SKUs. This supplies the
  preview's Sizes count; it is not the total including inactive SKUs.

Return the summary from the vendor's persisted account, reflecting successful catalog writes on
subsequent context reads. An empty account returns `categories: []`, `products: []`, and
`active_sku_count: 0`; an absent block means the capability is unavailable, not an empty account.
Document the block and its field types/nullability in the backend OpenAPI response.

**Current frontend:** `mapVendorContext` already maps this shape. The summary is display-only and
never hydrates or overwrites the editable draft. Each preview section uses the account summary only
until its owning step has been read or edited; see
[account hydration](./API_ARCHITECTURE.md#vendor-setup-account-hydration). No extra full-catalog read
is made solely to populate the phone preview. Remove this gap once the deployed context returns the
documented block and its showcase and counts have been verified with safe test data.

### Vendor platform billing

**Updated 30 September 2026 for the early first fee.** The backend published its own billing API
instead of the 24 September request to extend the vendor context with billing and add three write
contracts. That request is withdrawn, including its access flags, allowed actions, payment,
cancellation and refund state, attempt IDs and idempotency keys. This section summarises where the
published API still falls short. [The billing decision record](./VENDOR_BILLING_DECISIONS.md) owns
the product rules, the [backend billing brief](./VENDOR_BILLING_BACKEND_BRIEF.md) owns the backend
contract, gap evidence and release blockers, and the [architecture owner](./API_ARCHITECTURE.md)
owns how the Live API reads and writes billing. The [development preview](./VENDOR_BILLING_PREVIEW.md) and the local test
server stay demo-only.

The published operations are the subscription read, subscribe, `confirm`, cancel and history under
`/v1/vendors/{vendor_id}/subscription`, the plans list `GET /v1/subscription-plans`, and a Razorpay
webhook that moves the status. Another vendor gets `403`; before go-live the read returns `404`.
Since 29 September the vendor context is flat: top-level `features` and `limits`, and no
`subscription` block, so it carries no plan, trial, `days_remaining` or lifecycle status. The live
OpenAPI context description and examples match that shape. Billing reads none of the context.

#### Billing gaps A–L

Verified on dev with fresh test vendors, a real Razorpay Test Checkout and a dashboard "Charge this
now", 28–30 September 2026, and rechecked on the night of 30 September (J's recheck is pending and E
was not rechecked); L was seen on 30 October 2026. The app reads today's responses and the corrected ones alike, so a fix needs no
app change (L's fix only lets the temporary exception go); code comments tag each gap the app copes with.

The [backend billing brief](./VENDOR_BILLING_BACKEND_BRIEF.md) owns each gap's evidence, required
read, Razorpay recipe and acceptance check, the
[production release blockers](./VENDOR_BILLING_BACKEND_BRIEF.md#5-release-blockers) (these gaps
plus MFPS-66 shop enforcement, a 14-day trial in production and eMandate switched off), and the
standing backend requirements for verification, cancellation, trial ownership and acceptance
evidence. This table is the summary.

| Gap | Problem | Cost if unfixed | Recommended fix | Blocker |
|---|---|---|---|---|
| A | Stopping after an early first fee returns `500` | A vendor who paid early cannot stop the plan until the paid month ends, so the next ₹399 is charged | Cancel at Razorpay immediately; report `ACTIVE` with `cancel_at_period_end: true` until `current_period_end`; a 4xx with the reason when refused | Yes |
| B | `ACTIVE` before the ₹399 is captured | A charge that fails, or whose webhook is lost, leaves an unpaid vendor `ACTIVE` | Move to `ACTIVE` on `subscription.charged` only | No |
| C | Subscribing alone moves the trial to `PAYMENT_PENDING` with the paid plan | A vendor who closes Checkout unpaid stays `PAYMENT_PENDING` for good, and is named on the paid plan | Keep `TRIAL_ACTIVE` until the ₹399 is captured; cancel a still-`created` subscription at trial end | No |
| D | The next ₹399's date is unconfirmed | A charge after `current_period_end` gives a free day and shifts every renewal; the shop reads Collecting meanwhile | `start_at` = the new `current_period_end`; confirm with a Razorpay read | Yes |
| E | Keep shop open returns `409` while the plan is stopped | A stopped vendor cannot restart before the paid days end, so the shop closes first | Charge ₹399 now; the new month starts at the old `current_period_end` | No |
| F | `next_billing_at` is kept after a stop | The read names a charge that will not happen | Null while `cancel_at_period_end` is true | No |
| G | Minor: duplicate history rows, no amounts, timestamp without offset, brief `502`s, OpenAPI doc bugs, `confirm` history only | History shows no amounts; a lost `confirm` drops its history row | Webhook-written history with `amount` in rupees, idempotent `confirm`, an offset on `timestamp` | No |
| H | A Razorpay-side cancel reads `CANCELLED` while the paid month remains | Enforcement keyed on status would hide a paid shop up to a month early | MFPS-66 keeps a `CANCELLED` shop with a future `current_period_end` open | Via MFPS-66 |
| I | Paying after the trial fails: a `500`, or since 30 September a `200` that reuses the free-days subscription and opens a blank Checkout | A vendor whose free days ended has no way to pay | After the trial, a new immediate-start subscription that collects ₹399 at once; never reuse a free-days one | Yes |
| J | The status stays `TRIAL_ACTIVE` after `trial_ends_at` | The status contradicts the dates; anything reading the status alone sees a trial | `TRIAL_EXPIRED` at `trial_ends_at`, on server time | No |
| K | The early first fee is not built | Paying in the free days sets up AutoPay only (₹5 now, ₹299 at trial end); the shop is hidden after the trial end until Razorpay charges | One ₹299 now, a paid month from `trial_ends_at`, `start_at` = `current_period_end` | Yes |

#### Billing read gaps

Recorded 4 October 2026. Every billing endpoint answers `Cache-Control: no-store` and nothing
announces a billing change, so the app limits its billing reads in memory: the
`TEMP(vendor-billing-reads)` workaround, whose target design and request counts
[VENDOR_BILLING_READS_TARGET.md](./VENDOR_BILLING_READS_TARGET.md) owns. None of these is a release
blocker. Each fix is a contract change the backend would have to publish; no such endpoint, field or
header exists today. The payment outcome row, recorded 7 October 2026, is about what the read says
rather than how often it is read.

| Gap | Problem | Required contract change | Frontend code it would retire |
|---|---|---|---|
| Subscribe guard | No documented guarantee that a second subscribe, from another tab or device or after a stale read, cannot start a second payment. On dev, a repeat while pending returns the same subscription, but after the trial end that reuse is [gap I](#billing-gaps-al), and an active subscription is not covered | Subscribe made idempotent per store (a repeat returns the existing subscription and Checkout), or rejected with a 4xx and the reason while a subscription is active or confirming | Plan's forced read on open and Checkout disabled while reading; the target's `refetchOnMount: 'always'` |
| Billing change push | Nothing tells an open tab that billing changed (a webhook-applied payment, a cancel or a charge elsewhere), so the app rereads on focus once 15 minutes old, on Plan and at T or P | A vendor-scoped push channel, such as server-sent events, announcing billing changes | The 15-minute focus gate, the cross-tab `BroadcastChannel` and most of Plan's 5 s poll; the target's 15 min `staleTime` could rise |
| Plan summary in the vendor context | The rail chip, Settings' Plan row and the chrome need the plan name, trial end and billing status, but since 29 September the vendor context has none, so every vendor page starts a billing read | The vendor context carries a plan summary: plan name, `trial_ends_at` and the billing status | The chrome's, rail's and Settings' use of the shared billing read (`useStartedLiveBilling`); only Plan would read billing |
| Cacheable plans catalog | `GET /v1/subscription-plans` is public and static but answers `no-store`, so the browser cannot cache it | An `ETag` with conditional requests, or a `max-age`, instead of `no-store` | The in-memory, once-per-page-load plans request; the target's `staleTime: Infinity` plans query |
| Payment outcome | After Checkout, a failed payment reads the same as one Razorpay has not confirmed yet: an immediate-start payment stays `razorpay_status: created` and Keep shop open keeps the stopped read either way. Plan keeps "Confirming your payment…" with no payment action until a reload | The subscription read gains `latest_payment_id` (the Razorpay payment ID of the most recent payment on the vendor's current subscription) and `latest_payment_status` (that payment's raw Razorpay status, lowercase, such as `authorized`, `captured` or `failed`), each `null` when there is none | None; Plan already reads both when present. A read during the [confirmation hold](./API_ARCHITECTURE.md#vendor-platform-billing-live-api) naming the hold's payment `failed` ends the hold and shows "Payment failed. Try again." `latest_payment_status: authorized` also lets Plan keep "Confirming your payment…" across a reload. |

### Backend request: let a vendor edit their own catalog during setup

The single largest unresolved gap in onboarding. A vendor who picks the wrong category or
product at Step 4/5 and notices at Step 7 cannot undo it — there is no call the frontend
can make. Searched exhaustively (all 117 paths, every `DELETE`, every summary and
description mentioning removal), and every candidate is either admin-gated or absent:

| Candidate | Result |
|-----------|--------|
| `PATCH /v1/vendors/{id}/delete/products` (bare `int64[]`) | 403 — Admin/Customer_Care |
| `DELETE /v1/admin/vendors/{vendorId}/catalog` | 403 — admin prefix |
| `PATCH /v1/vendors/{id}/products/{product_id}` | No `is_active`/status field to deactivate with |
| `PATCH /v1/vendors/{id}/categories` with a subset | Appends; cannot express removal |
| Any category-removal route | Does not exist |

**Minimum needed:** grant `VENDOR` the existing `PATCH /v1/vendors/{id}/delete/products`
for their *own* `vendor_id`, and add the category equivalent
(`PATCH /v1/vendors/{id}/delete/categories`, body `{category_ids: int64[]}` to match the
assign call). Both are naturally scoped by the path's `vendor_id`, so the authorization
change is "own record" rather than a new role.

**Nice to have:** an `is_active` flag on `UpdateVendorProductRequest`, which would let a
vendor retire a product without deleting history.

Until then, Steps 4 and 5 refuse the deselection and say so. That is deliberate: silently
allowing it was worse — Continue made no request, the draft was marked as matching the
account, and the next resume handed the discarded selection straight back.

The refusal takes effect the moment the assigning write succeeds, not only after a reload. The
account catalog is read on entry and then grown by each successful write; the write itself is the
evidence, so a vendor who returns to the step during the same visit is refused there too. Earlier,
the entry read was the only source, so same-visit deselection was allowed and quietly discarded.
Both steps also show a note beside Continue, the button that saves, saying a saved choice cannot be
removed.
Neither the notice nor the refusal appears in demo mode or on the sample catalog, where nothing
reaches an account.

### Backend request: give vendor-authored catalog entries an owner and lifecycle

A vendor can now introduce a missing category or product during setup. The wizard creates
the entry in the shared platform catalog, records the returned platform identifier, and
then assigns it to the vendor's store. The deployed API accepts both creates with a vendor
token:

| Operation | Verified result | Consequence |
|-----------|-----------------|-------------|
| `POST /v1/categories/` | **201** | Creates a platform category, not a vendor-private category. |
| `POST /v1/categories/{id}/products/` | **201** | Creates a platform product under that platform category. |
| `GET /v1/categories/` after the category create | The new category is visible immediately | Every other vendor sees it too. |
| `PATCH /v1/vendors/{id}/delete/products` | **403** for a vendor | The author cannot remove the assigned product from their own store. |
| `DELETE /v1/categories/{id}` | **403** for a vendor | The author cannot delete the platform category they introduced. |

Creation therefore exists, but ownership, deletion and moderation do not. The contract
exposes no creator or owner for an authored entry and no moderation state. Once Continue
creates it, the author has no more control over it than any other vendor. The wizard warns
about that shared, permanent effect before authoring; only a still-pending draft entry can
be removed for free.

**Needed:** vendor-owned entries with an explicit ownership and moderation lifecycle, so a
vendor can manage what they introduced without gaining control over somebody else's
platform entries. At minimum, provide delete-own for vendor-authored categories and
products, plus vendor-callable un-assign for the author's own store. The frontend cannot
reconstruct ownership or safely emulate those permissions from the current shared records.

### Existing SKU units are not migrated

Step 6 now takes its unit vocabulary from `GET /v1/measurements/`, then hydrates each row from
authenticated `GET /v1/measurements/{id}` because the deployed list omits `unit_options` even
though its OpenAPI description says the list includes them. New writes therefore consistently use
the backend spellings (`gr`, `pcs`, `L`) rather than the frontend's removed hardcoded spellings
(`g`, `piece`, `l`). This applies to every product, not only a vendor-authored one.

SKUs already written to real accounts under the old vocabulary are not rewritten or
migrated by this work. Reconciling those stored units requires a separate backend migration
or an explicit update contract; the frontend must not claim that replacing its picker also
changed existing account data.

### Approved-store profile updates

Checked against current QA OpenAPI on 9 November 2026. Image POST permits a vendor's own ID;
storefront PUT saves branding; general profile PUT permits Vendor/Admin/Customer_Care after login.
None documents an active/approved-store prohibition. This contract inspection made no authenticated
writes and does not establish preservation of completed onboarding or approval on current QA.

The existing Step 9 business-type PATCH is unsuitable for completed-store editing: it explicitly
sets `onboarding_step` to `STEP_3_COMPLETED`, and QA (10 November 2026) moved `next_step` back to 4
from any later step. It also requires `business_type` (`400` without it). Setup Step 9 therefore
never sends it: the storefront PUT alone saves the store name. The storefront PUT rejects
unknown fields (`400`, e.g. `owner_name`). Step 9 no longer collects owner name or contact person.
Approved Step 9 instead uses general
profile PUT for `business_name` only, without status, approval, address, category, business-type
or onboarding fields. It never invokes go-live to recover from an edit failure.

**Approved temporary exception:** send that nonblank profile field without
`assign_categories`. The source correction of 6 September (commit `a59bf1959fc101ee4a4d855cf395e35b6a68f2cf`)
reports successful writes on gone-live and unfinished stores, a partial merge, ignored nulls, and
unenforced `assign_categories`; the older JPA error came from a malformed request. This historical
measurement is not a new live verification. Do not send empty category lists to satisfy the schema.
Remove this exception when the backend publishes an accurate partial-update contract with category
assignment optional/separate, and reverify the mapped request against it.

Before release, verify a dedicated eligible test vendor through read → save → read-back → reload,
including unchanged vendor/approval/completion status, image replacement and partial failures.
Storefront blank-field clearing remains unverified: its current mapper omits blank optional text,
and profile PUT historically ignores null. No clearing capability is promised here.

### Saved business type is not readable or enforced

Product rule: one vendor has one business type, and its catalog belongs to it. It is fixed once the
account holds a category; only support may change it afterwards. The contract supports neither half:

MFPS-172 (QA, 16 November 2026): `GET /v1/vendors/{vendor_id}` now returns `business_type_id` (ids
as in `GET /v1/business-types/`; omitted when the type matches no entry) and reflects a
business-type PATCH immediately. Untested: whether the PATCH accepts the id; `/context` did not
return it on two vendors. Still open:

- **No enforcement.** `PATCH /v1/vendors/{vendor_id}/business-type` accepts a different type at any
  time. QA, 16 November 2026 (fresh vendor): the PATCH always returns 200; a fresh vendor record
  reads Others/30 with `next_step` 3; a type PATCH moves `next_step` 3→4, and another type with no
  categories stays at 4; `PATCH …/categories` moves it to 5; a type PATCH after categories keeps
  them (now mismatched) and moves `next_step` 5→4; an empty categories PATCH is a 400, so
  categories cannot be cleared. **Required:** reject a business-type change to another type once
  the vendor has any assigned category (a distinct error code), still accepting a same-type re-save.
- **`"Others"` means two things.** A never-configured vendor reports `business_type: "Others"`
  with Others' `business_type_id` (30 on QA), indistinguishable from a vendor who chose Others.
  **Required:** omit both until a type is saved.
- **Categories carry no type.** `GET /v1/vendors/{vendor_id}/categories` returns `id`, `ref_id`,
  `name`, `image_path`, `icon`. `ref_id` is the platform category id (QA, 12 November 2026: an
  assigned platform category 117 came back as `ref_id: 117`). Since MFPS-195 (contract of
  16 December 2026) no category has a type: `CategoryDTO` dropped `business_type` and
  `business_type_id`, `GET /v1/categories/` dropped its `business_type_id` filter, and the vendor's
  `business_type` is for reporting only.

**Open decision:** the product rule above predates MFPS-195. With categories in one flat catalog, a
vendor's catalog no longer belongs to a business type, so whether the type should still lock once a
category is saved needs a product answer. Until then the lock stays as described below.

**Current frontend behavior:** the type locks once the store is submitted, the context's
`next_step` is past 4, or the assigned categories read holds a category (at `next_step` 4 only that
read tells, since a type PATCH after categories also gives 4). Until then the fresh vendor record is
the current type (`"Others"` included once Step 3 is saved), another card switches it, dropping
unsaved Step 4–6 picks silently, and Step 3 re-saves it. One fresh read stands in for enforcement:
the assigned categories before an unlocked Step 3 type save (a category found there locks the type
and the save is refused). A type changed on another device between this browser's Step 3 save and
its first category save is not detected; that accepted race can produce a mixed catalog until the
backend enforces the lock. A changed Step 3 must be saved
before the first category save. The browser that lands the first category assignment records its
type per vendor (cleared on sign-out; see
[SESSION.md](./SESSION.md#browser-local-state-owned-by-a-session)); the record is consulted only
once locked, so an older record is ignored until then. Once locked, the wizard takes the type the
vendor record returns by `business_type_id` and `business_type`, unless it says `"Others"`; then
this browser's record when it matches the record's id (or the record has none). For `"Others"`
with an id, it reads the flat category list (`GET /v1/categories/`) and takes
Others when it holds every assigned category. Since MFPS-195 that list holds every type's
categories, so this accepts `"Others"` for any vendor whose categories are all still listed; it no
longer tells a vendor who chose Others from one who never saved a type. That answer is recorded, so the read runs once per
browser, and its first page stands in for Step 4's own read. With none of these (no id, or a
category missing from the list) it never guesses: Steps 3-4 offer **Try again**, then support,
and submission waits. Only Step 3's picker reads the business-type list, nine at a time.

Before the lock, a vendor could save a second type and assign its categories on top of the first
type's, so some accounts already hold a mixed catalog. The frontend never removes or reassigns
assigned entries. It calls the catalog mixed only when the complete category list
holds some assigned categories but not all, judging the assigned categories as read on entry
(never what a save adds during the visit) against a list that visit read anyway: the list
above, or Step 4's first page (6 categories) when it is also the last. It
reads nothing for this check alone and uses no cached list. When detected, Steps 4-6 and submission
point the vendor to support. Since MFPS-195 the flat list holds every type's categories, so the
check no longer finds categories of two types: only an assigned category missing from the list
(unverified whether the list hides an inactive one) could still read as mixed.

**TEMP(onboarding-saved-type), removal condition:** once the vendor record no longer reports
`"Others"` for a vendor that has not saved a type, delete the Others category-list check and the
`"Others"` exclusions marked `TEMP(onboarding-saved-type)` in `src/modules/vendor/lib/` and the
wizard, and resolve from this browser's record and the record's `business_type_id` and name. Once
the backend rejects a type change after categories, delete the Step 3 guard read (`typeGuardReads`).
Backend enforcement of the lock is still required either way: the frontend lock does not cover other
clients.

### Onboarding continuity a vendor still loses

Symptom-first, because these are what a vendor actually reports. Each is caused by a gap
above and is **not** a frontend defect — the frontend cannot fix any of them alone.

| What the vendor sees | Cause | What the backend must provide |
|----------------------|-------|-------------------------------|
| "I re-enter my WhatsApp numbers after every reload, or I can't submit." | The storefront PUT saves `order_whatsapp_number` and `support_whatsapp_number`, but before approval no read returns them: the storefront read `404`s, and `GET /v1/vendors/{id}`, `/context` and a fresh `verify-otp` carry neither (QA, 12 Nov 2026). The frontend keeps both numbers in memory only, never in the draft, so after a reload Step 9 and Step 10 ask for them again. Order WhatsApp may show the login phone (`contact_number`), and support WhatsApp is empty. The Step 9 save sends both numbers, so a later Step 9 save needs them re-entered. No frontend workaround by decision. | Return both numbers before approval: a storefront read the vendor may call on their own unapproved store, or both fields on `GET /v1/vendors/{id}`. A partial storefront update that leaves omitted fields unchanged would also stop a later Step 9 save needing them. |
| "My theme, tagline, welcome message and badges reset to defaults on every resume." | Same 404. `GET /{identifier}/storefront` is the only read carrying them, by `store_identifier` **and** by `vendor_id` — both verified `404` on a live `PENDING` vendor. | A read a vendor may call on their own unapproved store. |
| "A SKU I set to pickup-only comes back as delivery + pickup." | The SKU read omits `home_delivery` and `store_pickup` entirely (verified: the row returns `vendor_product_id, sku_id, sku_name, image_path, sku_size, sku_type, is_active, valid_days, price_id, list_price, sale_price, effective_date, eligible_subscription_details, discount, on_sale, description`). Both are writable but unreadable, so resume defaults them to `true`. | Return the two flags on the SKU read. |
| "I can't remove a category or product I picked by mistake." | 403 / no endpoint, above. | A vendor-callable un-assign for both. |
| "A change I saved on my phone was undone when I saved on my laptop." | No onboarding read carries a version or `ETag`, and no write accepts `If-Match`; checkout and storefront writes replace the whole resource, and Step 6 reconciles every size. The frontend reads again before a write once its tab was hidden for 15 minutes or another tab of the browser saved, and merges silently ([details](./API_ARCHITECTURE.md#vendor-setup-account-hydration)), but cannot guarantee cross-device atomicity: a save from another device followed within 15 minutes by one here, or saves crossing in flight, can still overwrite each other. | A version (or `ETag`) on each onboarding resource read, and `If-Match` on its write answered with `409`/`412` when the resource changed since. |
| "A product I don't want to sell blocks go-live." | Follows from the above: the product cannot be un-assigned, and Step 6 requires every assigned product to carry at least one *active* valid SKU. So a mistakenly assigned product must be priced and sold. | Same un-assign. Until then the only escape is support. |

Normal size and price edits now preserve `sku_id`. The remaining legacy fulfillment-only
replacement may still lose subscription plans; see [updated SKU contract](#updated-sku-contract).

### Updated SKU contract

The supplied September 2026 OpenAPI revision supersedes the older SKU creation and update
observations below. The frontend now follows that contract for creation, structured measurement
reads, and in-place edits; [API architecture](./API_ARCHITECTURE.md#vendor-setup-sizes-step-6) owns
the request mapping and reconciliation details. The old forced one-time subscription plan has
been removed because the contract explicitly permits no subscription plans.

Creation accepts multiple `price_list` entries, but its generic response does not document a
created-ID mapping or batch atomicity. The frontend confirms all new sizes through the account
read and reconciles before retrying. A 24 October 2026 probe on a setup vendor found a one-product
batch all-or-nothing: three valid sizes were created together, while a batch with one bad entry
created none (read back by list and by ID), whatever its position. A size duplicating a visible
size, a switched-off size, or another entry answered `417` with `user_message: "Unable to create a
new sku."` and the SQL unique-key error in `failure_reason`; Step 6 replaces any create `417` with
a message naming the product and a possible switched-off duplicate. A quantity of `0` answered
`400`, and a missing list price `417` with a not-null constraint error. The create accepted a sale
price above the list price and an unknown unit, both of which Step 6 validation already blocks.
Step 6 sends one create per product, so a save adding sizes to several products can still
partially succeed across products; the retry recovers through the account read. The backend should
document the atomicity and answer a duplicate with a plain-language message.

A September 2026 live probe on an approved account accepted an inactive size creation, increasing
`subscription.usage.skus`, but neither `GET /vendors/{id}/products/skus` (including a product filter)
nor the unfiltered vendor SKU search returned it. A 23 October 2026 probe, on both a setup and an
approved vendor, confirmed that both reads omit every `is_active: false` size, however it got that
way, while `GET /v1/vendors/{vendor_id}/skus/{sku_id}` still returns it (its `product_id` is the
vendor product ID; no price) and `GET /v1/sku/price/{sku_id}` returns its price record. A hidden size
still holds the unique key (vendor product, quantity, unit), so creating the same size again fails
with `417 Unable to create a new sku.`; only `DELETE` frees it. The backend should provide an
owner-only list read that includes inactive sizes and document created IDs in the create response.
The frontend never parses the create message or infers a SKU ID. Plan-limit checks include the usage
omitted from the list only when the context sends `subscription.usage`; the flat context of
29 September 2026 does not.

Approved temporary workarounds, all in Step 6's save:

- **Inactive create.** A new size is always created active, so the list reread can confirm its ID,
  then switched off with the status update below. A failed switch-off stays visible, and the retry
  switches off the now-bound size. Remove when the list read includes the owner's inactive sizes or
  the create returns structured IDs ("Structured SKU create response" above).
- **Hidden sizes.** A size the draft references, or one this visit already knew, that the list
  omits is read by ID (and, for a draft size, its price record), so a later save updates it rather
  than re-creating it and a size the vendor removed is still deleted. A reload or a fresh entry to
  setup rebuilds Step 6 from the list, so switched-off sizes disappear from the wizard; the vendor
  cannot then switch them back on or remove them, and re-adding the same quantity and unit fails as
  above. Remove when the list read includes the owner's inactive sizes.

The revised PATCH promises to preserve omitted fields, including features. A September 2026 live
probe against both an approved and a pending completed vendor still found two deployed failures:
including the quantity and unit from the current read returned `400 Unsupported measurement unit`,
while sending only `is_active` returned `417` with a JDBC error because the omitted `features`
parameter could not be typed. The 23 October 2026 probe reproduced both and found that
`{"features": {}, "is_active": false|true}` succeeds in both directions. As an approved temporary
workaround, an on/off change to a saved size therefore sends exactly that body; the empty object
overwrites any stored features, which the app never reads or writes. Remove the `features` field
when the backend treats omitted features as unchanged. Quantity and unit edits, in setup and on an
approved store, keep their existing PATCH and still fail on the deployed backend; the wizard shows
the error and keeps the vendor on Step 6. A 23 October 2026 probe table fits one rule: the PATCH
accepts `unit` only when it equals, ignoring case, a measurement's whole comma-joined `unit` string
from `GET /v1/measurements/` (for example `pcs,dozen`), from any measurement, and saves it verbatim.
No real unit of a multi-unit measurement can pass, including the size's current one. The backend
should check `unit` against the split units of the size's own product measurement. Removal (including, for an approved store, a saved
size while its product keeps another) uses `DELETE`, a hard delete that frees the size; re-adding
it creates a new SKU ID, and its effect on existing orders that reference the size is unverified.
The frontend never silently replaces a SKU when an update fails. Isolated tests validate the contract and error
paths, not the backend's deployment.

Per-size delivery/pickup flags remain absent from PATCH and from the documented reads. Legacy
drafts with an explicit flag change retain their existing delete/create behavior, with its
non-atomic failure window and possible subscription loss. Remove that exception when the backend
supports reading and updating those flags. The wizard configures fulfillment in Step 7 and
does not offer these per-size controls. The under-review gate is unchanged.

### Deployed catalog sorting behavior

The deployed business-types operation fails when `sortBy=display_order` (the response envelope
reports status 500; the current HTTP status is 417). The onboarding reference hook therefore
requests `sortBy=id&sortOrder=ASC`, which returns HTTP 200. Do not restore `display_order` sorting
unless the backend behavior is fixed and verified.

### Backend request: keyword search for onboarding catalogs

Verified on dev 14 October 2026. Step 3 (business types) searches server-side through `keyword`
and needs nothing. Steps 4 (categories) and 5 (products) have no vendor-usable search:

| Operation | Verified result |
|-----------|-----------------|
| `GET /v1/categories/` | No keyword parameter (`pageNumber`, `pageSize`, `sortBy`, `sortOrder` only). `keyword`, `search`, `name` and `q` are silently ignored; the full list returns. |
| `GET /v1/categories/{category_id}/products` | Ignores `keyword`. |
| `GET /v1/categories/{category_id}/products/search` | Unauthenticated **403**; without `keyword` **500**. With a vendor token it matches only the exact, case-sensitive full name, and a no-match is **400** `Products not found with keyword: …` instead of an empty page. Items lack the list's `icon`, `measurement_id` and `measurement_name`. 0.3–12 s. |
| `GET /v1/categories/products/keyword/{keyword}` | Documented Admin/Customer_Care only; a vendor token gets **417** from a server-side SpEL error in its authorization check. |

**Needed:** a vendor-usable (or public, like the lists) keyword filter for categories and for
products within a category: case-insensitive partial match, the list endpoints'
envelope, pagination and item shape, and an empty `200` page for no match. Simplest: accept
`keyword` on the existing list endpoints.

**Interim:** Steps 4 and 5 filter the loaded pages (nine at a time) in the browser; while a search
is active, more pages load only when Show more is pressed, not on scroll. Remove once the backend
filter ships and is verified.

### Resolved contract alignment: public storefront identifiers

The regenerated contract provides `GET /v1/vendors/{identifier}/storefront`; its identifier accepts
either a numeric ID or a store slug. `storefrontService.get(identifier)` and the legacy
`getPublicStoreBySlug(slug)` now both use that operation. The removed
`GET /v1/public/stores/{slug}` workaround must not be reintroduced.

## Backend defects (verified against the deployed dev API)

Found by running the full onboarding chain against a live test vendor. Each is a backend fix, and
the frontend works around it with an inline comment at the call site.

- **`assign/products` is documented against the wrong ID.** Its description says `category_id` is the
  vendor category ID from `/{vendor_id}/categories`. Passing that returns
  `400 Invalid vendor category id`. It requires the **platform** category ID. Either the docs or the
  implementation is wrong; they disagree.
- **Historical SKU subscription validation failure, superseded by the updated contract.** Older
  deployments rejected omitted or empty `eligible_sub_plans`. The September contract explicitly
  accepts both; the frontend no longer fabricates a plan to bypass the old validator. See
  [updated SKU contract](#updated-sku-contract) for the verification boundary.
- **Three shipping strategies are unimplemented** — see the table above.
- **`POST /v1/auth/refresh` returns the token as a bare string.** The body is
  `{ success, status, data: "<jwt>" }` — `data` is the access token itself, not an object with an
  `access_token` field, and no new refresh token is issued. The operation is typed as a generic
  `APIResponseObject` with no example, so nothing in the contract reveals this; a client written from
  the document alone parses `null` and signs the user out on every refresh. Verified against the
  deployed API, including that the returned token authenticates (`GET /v1/auth/profile` → 200).
- **Access tokens live 600 seconds.** Any form that takes longer than ten minutes — onboarding
  certainly does — depends on refresh working correctly, so treat the refresh path as a main path.
- **`GET /checkout_options` returns far more than it documents.** All five OpenAPI examples show
  only delivery and pickup, but the deployed response also carries `payment_options` (with the full
  UPI/bank `details`), `order_acceptance_policy`, `delivery_slots`, `customer_consent_title` and
  `customer_consent_text`. Anyone reading the document would conclude payments cannot be read back
  and rebuild them from scratch; they round-trip fine. Verified on a configured vendor.
- **`GET /v1/vendors/{id}` is the only read for `business_type`** — while typed as a bare
  `APIResponseObject` with no example. It also returns `business_type_id`, `owner_name`, `contact_person`,
  `contact_number`, `description`, `communication_email`, `business_address`, `banner_image`,
  `user_id`, `vendor_status` and `approval_status`; an earlier entry here claimed the record
  held the first few "and nothing else", which direct measurement disproved (see corrections).
  A never-configured vendor reports `business_type: "Others"`, which is indistinguishable from a
  vendor who genuinely chose Others; see
  [saved business type](#saved-business-type-is-not-readable-or-enforced) for how the wizard tells
  them apart. Since MFPS-172, the business-type PATCH, the storefront `business_name` and a logo
  upload are reflected on the next vendor-record read (QA, 16 November 2026).
- **A vendor can only remove SKUs. Categories and products are additive for this role,
  permanently.** Verified live against the dev API with a `VENDOR` token:

  | Operation | Endpoint | Result |
  |-----------|----------|--------|
  | Delete a SKU | `DELETE /v1/vendors/{id}/skus/{sku_id}` | **200** — works |
  | Update a SKU | `PATCH /v1/vendors/{id}/skus/{sku_id}` | Earlier probes returned **417**. This historical result is superseded by the [updated SKU contract](#updated-sku-contract); Step 6 now uses in-place updates. |
  | Un-assign a product | `PATCH /v1/vendors/{id}/delete/products` | **403 Authorization failed.** Body is a bare `int64[]`, not an object; the description says Admin/Customer_Care only, and that is enforced |
  | Un-assign a category | — | **No endpoint exists.** Confirmed by enumerating all 117 paths: every `DELETE` in the contract, plus every path/summary/description mentioning remove, delete, unassign, deactivate or disable |
  | Reset the whole catalog | `DELETE /v1/admin/vendors/{vendorId}/catalog` | **403.** Would do exactly what is needed — "Removes SKUs, prices, subscription plans, product assignments, and category assignments; the vendor profile itself is NOT deleted" — but is admin-only |
  | Deactivate a vendor product | `PATCH /v1/vendors/{id}/products/{product_id}` | Not possible. `UpdateVendorProductRequest` is `{product_id, description, features}` — no `is_active` or status field |
  | Replace the category set | `PATCH /v1/vendors/{id}/categories` | Not possible. `AssignCategoriesRequest` is `{category_ids: int64[]}` with no mode or replace flag, and the handler appends |
  | Re-assign a category subset | `PATCH /v1/vendors/{id}/categories` | **417** "The following categories are already assigned" — additive only, so it cannot express a removal |

  Consequences the frontend has to live with, until the backend grants a vendor
  un-assign or an admin flow exists:
  - Step 6 reconciles SKUs against the account — create, update, and delete what the vendor
    removed. Only the legacy fulfillment exception still replaces a row.
  - Steps 4 and 5 refuse to deselect anything already saved to the account and say why,
    from the moment the write succeeds rather than only after a reload, and warn that a
    choice is permanent before it is made. Silently allowing it produced the worst
    outcome: Continue was a no-op, the draft was marked clean, and the next resume handed
    the selection straight back.
  - Resume position comes from `onboarding.next_step`, not from the resources. A leftover
    unpriced product is permanent, and deriving the step from gaps reopened Step 6 for it
    forever, discarding the delivery, payment and storefront work already saved.
- **`GET /v1/home` returns `500`** for a plain `zip_code` query.
- **`GET /v1/vendors/{id}` (list) requires auth** while `/products` and `/products/skus` are public,
  which is an inconsistent boundary for the same vendor's data.

## Corrections to earlier versions of this file

Previous revisions referenced things that do not exist in this repo. Recorded here so the same
workarounds don't get re-proposed:

- **`@mithra/domain` package** — does not exist. `packages/` contains only `api-client`.
- **`buildWhatsAppOrderMessage()`** — does not exist anywhere in the tree.
- **`mapVendorStorefrontToDraft()`** — does not exist anywhere in the tree.
- **`mithra_store_cart` localStorage key** — belongs to `design-reference/assets/js/store-api.js`.
  The React app's cart key is `md-cart`.
- **"vendor-app pages"** — there is no vendor-app. Vendor screens live in `src/modules/vendor`.

### Retracted in this revision

- **"`onboarding.next_step` is derived and moves backwards, and `onboarding.status` never reaches
  `COMPLETED`."** Both halves are false, and acting on them caused a real bug. Measured across five
  live vendors covering the full range — nothing configured, mid-catalog, finished-but-not-live, a
  vendor with a permanently unpriced leftover product, and a live store:

  | Account state | `next_step` | Resource-derived guess |
  |---------------|-------------|------------------------|
  | Nothing configured | 3 | 3 |
  | Categories, products, SKUs, checkout saved | 9 | 9 |
  | **Same, plus one unpriced leftover product** | **9** | **6 — wrong** |
  | One product priced, no checkout | 7 | 7 |
  | Live store | 11, `status: COMPLETED` | 10 |

  `next_step` was correct in every case, including the one that broke the derivation. `COMPLETED`
  does appear. The value tracks what the vendor completed, not what the account happens to hold —
  which is exactly the distinction that matters, because a product cannot be un-assigned, so a
  leftover unpriced one is permanent and would otherwise reopen Step 6 forever.

  The frontend now reads `next_step` and nothing else for resume position. `derivedResumeStep`
  survives only as a fallback if the field stops being returned; it is not a second opinion.

These were recorded as blocking contract gaps. All were **wrong**, and all were disproved by calling
the API instead of reading `openapi.json`. The lesson is in the first two: an operation typed as a
bare `APIResponseObject` says nothing about what it actually returns, and operation-level
`requestBody.examples` can be far richer than the schema.

- **"The vendor record returns `business_name`, `business_type`, `owner_name`, `contact_person`,
  `contact_number` and nothing else"** — it returns considerably more. Measured on vendor 96:
  `description`, `communication_email`, a full `business_address` object (country, state, district,
  city, address1, address2, zipCode), `banner_image`, `user_id`, `created_date`, `vendor_status`,
  `approval_status` and `langauage` [sic].
- **"`GET /v1/vendors/{id}/products` returns `{id, ref_id}`"** — it also returns `name`,
  `category_id` and `measurement_id`. It carries no price and no size, which is the real reason the
  old products page rendered every row at ₹0; the dashboard reads `/products/skus` instead.
- **"Assigned-product ID mapping is blocking"** — it is not. `GET /v1/vendors/{id}/products` is
  public and returns `{id, ref_id}`, where `ref_id` is the platform product ID and `id` the vendor
  product ID. One field, one unauthenticated call.
- **"Canonical checkout JSON keys are unknown"** — they are documented. `PUT /checkout_options`
  carries four complete request examples with exact snake_case keys per shipping strategy.
- **"There is no `next_step`"** — there is. Both `verify-otp`'s `vendors[]` entry and
  `GET /context` return `onboarding.next_step`. Only the checked-in OpenAPI *example* omits it.
- **"`THUMBNAIL` is not confirmed as the storefront logo"** — it is. A live storefront returns
  `thumbnail_image` at `/vendors/{id}/thumbnails/logo_*` and `banner_image` at `/homebanners/*`.
- **"A verified vendor may have no vendor record"** — verification auto-creates one ("My Store")
  and returns it in `vendors[]`.
- **"`VENDOR` may not be granted at verification"** — it is. A first-time vendor's `verify-otp`
  returns `roles: ["VENDOR", "USER"]`.


## Vendor onboarding images (MFPS-166)

Checked 9 November 2026 against the current QA `/api/v3/api-docs`: the image GET/POST contract
matches the checked-in OpenAPI. The wizard sends `image_type` in the query and `file` in the
multipart body, and uses the returned `image_url`. This contract check does not verify a live
upload or authorize treating S3/Cloudflare delivery as production-ready.

- **Fresh-vendor image reads (MFPS-173, resolved on QA 16 November 2026):** a fresh vendor's
  THUMBNAIL and HOMEBANNER reads used to return `success: false`, `status: "404"`,
  `failure_reason: "Vendor #<id> not found"` before any upload (reported 9 November, still on QA
  11 November 2026). On QA, 16 November 2026, a fresh vendor's two reads both returned `200` with
  `image_url: null`, and a read after an upload returned the uploaded URL. The frontend skips
  restoration for initial setup using the agreed progress rule in
  [vendor setup images](./API_ARCHITECTURE.md#vendor-setup-images), reads each image
  independently, keeps optional read failures nonblocking with per-image Retry, and omits
  untouched unknown URL fields on save. Still open: recovery after a browser reload following a
  partial upload with an unchanged Step 9 pointer, and live verification that omitted existing
  image fields are preserved; revisit the initial-setup assumption when partial-save re-entry
  recovery is implemented.
- **Nullable image read:** GET prose permits `image_url: null` before upload, but
  `ImageUploadResponse.image_url` is an optional, non-nullable string in the schema. Backend
  should publish a nullable response property. The mapper accepts the explicitly documented null;
  missing/malformed fields remain errors. Remove this discrepancy note after regeneration includes
  the corrected schema.
- **Upload and delivery guarantees unverified:** the contract does not specify PNG/JPEG/GIF,
  5 MB limits, precise validation errors, optimized Cloudflare URLs, immediate replacement/cache
  invalidation or origin restrictions. Backend should document these ticket requirements and verify
  them with a dedicated test vendor, including permissions, replacement and a failed transformation.
  The frontend enforces the agreed selection rules and displays server errors; it does not build
  CDN URLs or claim to clear server caches.
- **No saved-image removal:** there is no DELETE/clear operation. The wizard offers replacement
  only and lets a vendor discard an unsaved selection. Backend must define an authorized clear
  contract before permanent removal can be offered.
- **Display scope:** the wizard uses the written 3:1 banner guidance. The public storefront still
  uses 16:9 and is explicitly outside this change; its different crop remains unresolved.
