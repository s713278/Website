# Catalog editor stories

Handoff for the UI developer. Visual sample: `design-reference/roles.html`
(`#admin/categories`, `#admin/products`, `#vendor/products`). Build the shipping screens in React.
Pages call `@/shared/api`. They do not call Axios or `@mithra/api-client` directly.

The sample is in-memory. These stories say which calls exist today. A control with no contract
field stays on screen and is not posted.

Shared behavior:

- On the admin screens, choosing a photo uploads it immediately and **Save** writes text only. The
  vendor product editor previews a chosen photo and uploads it with **Save**.
- **Generate with AI** is visible, marked Later, and makes no request.
- Sample chips are placeholders. They add an empty row. They never save the example words.
- A feature row needs a label and a detail. Drop a fully blank row. Reject a duplicate label,
  ignoring case.
- Orange marks mean the row is still missing an image, a description, or features.
- On a phone, the open editor replaces the list. **All categories** or **All products** brings the list back.
- Preview is local. It does not call the API.
- The sample rejects a non-image and a file over 2 MB. The contract's limits differ: JPEG, PNG,
  WebP or GIF, at most 3 MB for a product photo and 1 MB for a category image.
- No photo or image can be removed: no endpoint clears one, so the sample's corner × is not built.
- List calls return a `PaginationResponse` (`result`, `page_number`, `page_size`, `total_elements`, `total_pages`). The generated `result` item type is empty. Check a real response before binding fields.

## Categories

Admin only. A vendor does not get this screen. One image and one description. No thumbnails, features, or Instagram.

### 1. Browse categories

An admin searches categories, filters by business type, and pages the list. Each row shows the name, business type, and whether the image or description is missing.

Wire:

- `GET /v1/categories/?pageNumber&pageSize&business_type_id`
- `GET /v1/business-types/` for the filter
- `GET /v1/categories/{category_id}` when a row is opened

`CategoryDTO` is `id`, `name`, `business_type`, `business_type_id`, `image_path`, `description`, `icon`. Derive “Needs image” from an empty `image_path` and “No description” from a blank `description`. The list has no keyword parameter, so search filters the loaded page until the backend adds one. Product counts on the sample are not on `CategoryDTO`.

### 2. Set the category image

An admin adds or replaces the one category image. Recommended size in the sample is a square 1000 × 1000 px. A chosen file is previewed and can be undone or chosen again; it uploads with **Save**, before the description.

Wire: `POST /v1/catalog/categories/{category_id}/image` with multipart `file` (ADMIN / CUSTOMER_CARE; JPEG, PNG, WebP or GIF, at most 1 MB). The response's `image_url` changes on every upload. `PATCH /v1/categories/{category_id}` refuses `image_path` (400).

### 3. Save the description

An admin writes the description and presses **Save description**. The image is already stored.

Wire: `PATCH /v1/categories/{category_id}` with `description`. `business_type_id` is required on `CategoryDTO`, so send the loaded `name` and `business_type_id` unchanged, and never `image_path`. **Generate with AI** shows “Generate with AI is for a later release” and leaves the textarea unchanged.

## Products

The same editor is used by admin and vendor. Admin edits the shared catalog. Vendor edits that shop’s description and features. Price stays on the shop’s SKUs and is not on this screen.

### 4. Browse the shared catalog

An admin searches products, filters by category and by what is missing, and pages the list. A row shows whether the main photo or the features are missing.

Wire:

- `GET /v1/categories/{category_id}/products?keyword&needs_photo&needs_features&pageNumber&pageSize` (ADMIN / CUSTOMER_CARE). Each item carries `category_name`, `has_photo` and `features_count`, so the marks need no per-row read.
- `GET /v1/categories/products/stats?category_id` for the total, needs-photo and needs-features counts; omit `category_id` for the whole catalog.
- `GET /v1/categories/{category_id}/products/{product_id}` for the open product (ADMIN only). It returns `image_path`, `description` and `features_map`, with `features_type` `map` or `list`, and `features_list` for a list; all three are omitted when the product has no features.

There is no list across categories, so the screen shows one category at a time. Built on `/admin/products`.

### 5. Product image

**As an** admin, **I want** to add or replace a product’s main photo, **so that** every store starts with the same image on the shop card.

**As a** vendor, **I want** to replace that photo for my shop, **so that** my customers see my photo.

Acceptance:

- One main photo. Empty state is **+ Add photo**. A filled photo is replaced by clicking it. There is no remove.
- Recommended size is a square 1600 × 1600 px.
- On both sides a chosen file is previewed and can be undone or chosen again; it uploads with **Save**, and a failed upload keeps the previous photo. Saving text never sends the photo.
- A store that set its own photo keeps it when the admin replaces the platform photo.
- The shop card uses this photo. The gallery does not.

Use:

- Admin upload: `POST /v1/catalog/products/{product_id}/image` with multipart `file` (ADMIN / CUSTOMER_CARE). `product_id` is the platform product id; the response's `image_url` changes on every upload.
- Vendor upload: `POST /v1/vendors/{vendor_id}/images?image_type=PRODUCT&reference_id={productId}` with multipart `file`.
- Vendor read: `GET /v1/vendors/{vendor_id}/images?image_type=PRODUCT&reference_id={productId}` (`image_url`).
- After upload, show the returned URL. Reload the product if the response has no URL.
- Server limits: JPEG, PNG, WebP or GIF, at most 3 MB, checked before upload. There is no delete endpoint.
- Vendor side is built on `/vendor/products`; see [vendor product photos](./API_ARCHITECTURE.md#vendor-product-photos).

### 6. Gallery

**As an** admin or vendor, **I want** to add, replace, and remove extra product photos, **so that** the product page can show more than the cover.

Acceptance:

- Gallery is optional. Up to 5 photos, separate from the main photo.
- Recommended size is a square 1000 × 1000 px.
- An empty slot is **+**. Click a photo to replace it. × removes that photo only.
- Each file uploads as soon as it is chosen.
- The sixth file is refused. The main photo is left as it is.

Use the product image APIs above, one file per gallery photo. Read the extra photos back on the product fetch and render them in this row.

### 7. Feature management

**As an** admin, **I want** to set label-and-detail features on a product, **so that** every store starts with the same facts.

**As a** vendor, **I want** to change those features for my shop, **so that** my customers see my wording.

Acceptance:

- Each row is a Label and a Detail. **Add row** appends an empty row. **Remove** deletes that row.
- Sample chips (Brand, Made in, Good for, Easily Digestible, Health Benefits, How to Use, Ingredients) add an empty row. The hint stays a placeholder and is not saved.
- Save rejects a row with no label, a label with no detail, and a duplicate label (ignore case). A fully blank row is dropped.
- **Save** sends only the description and features that changed. The features replace the whole saved set; removing every row clears them.
- Features stored as a list open as rows without labels, which must be labelled before saving.
- The shop preview shows one chip per saved row.

Use `PATCH /v1/categories/{category_id}/products/{product_id}` (admin, the catalog default) or
`PATCH /v1/vendors/{vendor_id}/products/{product_id}` (vendor, that shop only). Both take the same body:

```json
{
  "description": "Toned milk from this shop, for tea and coffee.",
  "features": { "Brand": "Nandini", "Made in": "Karnataka", "Good for": "Tea and coffee" }
}
```

Each filled row is one key of `features`, in row order. An omitted field is unchanged; `{}` clears
the features (a vendor product then shows the catalog default). `image_path` is refused (400).
Reads return the same object as `features_map` with `features_type: "map"`, or an array with
`features_type: "list"`. First assign of a platform product uses the same map on
`PATCH /v1/vendors/{vendor_id}/assign/products` as `features_map`.

### 8. Browse one shop’s products

A vendor sees only that shop’s products, with the shop price on the row. Search, category filter, and paging match the admin list.

Wire:

- `GET /v1/vendors/{vendor_id}/products`
- `GET /v1/vendors/{vendor_id}/products/{product_id}` when a row is opened

Confirm whether those reads include `description` and `features` before rendering the editor from the list row alone.

## Still open on the list screens

| Screen control | Needed contract |
| --- | --- |
| Category search | Keyword on `GET /v1/categories/` |
| Category product count | A count on the category list item |
| Instagram | A field on the product the screen is editing |
| All-products list | One paged admin list that is not scoped to a single category |
| Photo and image removal | A clear for the platform product photo and the category image |
