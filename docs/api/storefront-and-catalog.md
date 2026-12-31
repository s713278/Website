# Storefront and vendor catalog API behavior

Storefront cart and customer orders, vendor product photos and details.
Part of [API architecture](../API_ARCHITECTURE.md): layers, transport, app services and the demo/live switch.

## Storefront cart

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

## Storefront customer orders

Checkout shows `eligible_delivery_dates` as one estimated window (first to last
date, e.g. `26–28 Sept`), not a picked day. From-cart still sends the first eligible `delivery_date`
when the timing type requires one, and writes that window into `notes`.

Each storefront page owns its HTTP calls:

| Page | Live GETs |
|------|-----------|
| Store list | nearby stores / keyword search |
| Store home | storefront + products (+ cart once if signed in) |
| Product detail | `GET /v1/vendors/{identifier}/storefront/products/{product_id}`; storefront chrome on cache miss. Detail `data` may include `features` and `features_type` (see [Storefront product features](#storefront-product-features)) |
| Cart | cart; storefront only on cache miss |
| Checkout | checkout_options; storefront on cache miss; cart only if no local lines. A selected PRE_PAID option shows `details.qr_code` when it is an HTTP(S) URL, plus the UPI name and ID. Without a QR it keeps the name and ID. COD (`details` null) shows no payment detail block. |
| Location / success / orders | none for chrome (memory cache) |
| My orders | `GET /v1/users/{userId}/orders/history/paged` — page 0 first (`size` 20); next page when the list bottom is visible. `/orders` lists every shop; `/stores/:storeId/orders` filters the same pages to one shop in the browser |
| Order details | `GET /v1/users/{userId}/orders/{orderId}`, `GET /v1/users/{userId}` (checkout name prefill; Demo returns nothing) |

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

## Storefront product features

`GET /v1/vendors/{identifier}/storefront/products/{product_id}` may return optional
`features` and `features_type` on `data`. The paginated list does not include them.
`mapStorefrontProduct` / `mapStorefrontProductDetail` normalize those keys onto
`Product.features`.

- `features` is the effective set: the vendor override, else the platform features.
  The key is omitted when the product has none; empty `{}` and `[]` count as absent.
  `features_type` is `"map"` or `"list"` and is omitted with `features`.
- A map becomes `{ type: 'map', entries: [label, detail][] }` in key order. A list
  becomes `{ type: 'list', items: string[] }`. Scalar values (string, number, boolean)
  become display text; nested values and blank strings are skipped. If nothing
  displayable remains, `features` stays undefined.
- The product details page shows a map as a two-column spec table and a list as
  bullets, below the description. No features means no section.
- `product_description` is already mapped. It is omitted when both the vendor and
  platform descriptions are empty.

## Vendor product photos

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
  product; see [API_GAPS.md](../API_GAPS.md#still-open).
- A size without a vendor product id gets no photo control.

## Vendor product details

**Edit details** (or the photo) on each `/vendor/products` row opens one editor for that vendor
product's photo, product description and product features (MFPS-175): a drawer from the bottom on a
phone and from the right from tablet width, with one Save. `vendorProductsService.getProductDetails` and
`updateProductDetails` call `GET` and `PATCH /v1/vendors/{vendor_id}/products/{product_id}`, where
`product_id` is the vendor product id, through the package's `vendorsService.getProduct` and
`updateProduct`. `src/shared/api/mappers/product-details.ts` owns the mapping and, through
`productDetailsChangesToWire`, the save body that vendor and platform product saves share.

- **The read falls back to the catalog default.** `description` and the features are the vendor's
  own, else the platform product's, with no marker saying which; see
  [API_GAPS.md](../API_GAPS.md#still-open). The editor never uses `image_path` from this read.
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
