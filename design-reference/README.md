# Design reference (static HTML)

Frozen snapshots of the original MithraDirect static pages. Use these while rebuilding the React app — **not** served by `npm run dev`.

| File | Surface |
|------|---------|
| `index.html` | Marketing homepage (hero, product loop; `#explore` tees into market search). Vendor support floats on this page: onboarding, demo, Others, customization. Demo Stores opens `demo-stores.html`. |
| `demo-stores.html` | Sample vendor gallery: live demo stores by business type, phone previews of each live store, plus how small vendors can sell — store website, pre-order, subscription, home delivery, and store pickup |
| `search.html` | Neighbourhood Market — local discovery for independent owners |
| `index_backup.html` | Older homepage variant |
| `store.html` | Customer storefront (incl. sample Order History + Chat with Owner) |
| `onboarding.html` | Vendor setup / onboarding |
| `dashboard.html` | Vendor dashboard (`#products` = photo / features / Instagram UX reference) |
| `roles.html` | Sample navigation for vendor, admin, and customer care. Catalog editors: `#admin/categories`, `#admin/products`, `#vendor/products`. Integration stories: [docs/CATALOG_EDITOR_STORIES.md](../docs/CATALOG_EDITOR_STORIES.md) |
| `privacy.html` | Privacy policy |
| `terms-conditions.html` | Terms |

Styles, scripts, and images live under `assets/` (`css/`, `js/`, `img/`, …). Paths are relative (`assets/...`), so open files from this folder.

```bash
# from repo root
npx --yes serve design-reference -p 4173
# then open http://localhost:4173/index.html
```

Or open any HTML file directly in the browser (some JS may need a local server).

Do not edit these as the product source of truth — mirror look-and-feel into `src/modules/*`.
