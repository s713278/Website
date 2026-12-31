# MithraDirect

MithraDirect is a hyperlocal e-commerce platform connecting nearby customers with independent
vendors. Customers browse local storefronts and place orders, while vendors manage their storefront,
catalog, and order operations. Production identity uses WhatsApp phone-number OTP for customer and
vendor roles. The React 19 + TypeScript frontend consumes a separately maintained Spring Boot API
through an OpenAPI/Axios integration.

> **Current status:** demo mode is the default. Live WhatsApp OTP is wired at `/login` (customer)
> and `/vendor/login` (vendor), with a fixed-code demo flow on those same screens.
> Vendor onboarding at `/onboarding` verifies the vendor's number through the shared OTP session and
> persists account-catalog setup steps in Live API mode. Demo mode uses the explicitly selected sample
> catalog, keeps setup in the browser, and saves a private preview at Step 10. Live API Step 10 submits
> the store for review; the public storefront and sharing unlock only once approved. Remaining
> backend gaps are tracked in [docs/API_GAPS.md](./docs/API_GAPS.md).

## Product surfaces

| Surface | Source | Routes (examples) |
|---------|--------|-------------------|
| Marketing | `src/modules/marketing` | `/`, `/about`, `/features`, `/pricing`, `/faq`, `/contact`, `/demo-stores` |
| Customer storefront | `src/modules/storefront` | `/stores`, `/cart`, `/checkout`, `/orders` |
| Vendor tools | `src/modules/vendor` | `/vendor`, `/vendor/plan`, `/vendor/orders`, `/vendor/products`, `/vendor/storefront`, `/vendor/settings` |
| Vendor onboarding | `src/modules/vendor` | `/onboarding`, `/onboarding/preview/:draftSlug` |
| Admin dashboard | `src/modules/admin` | `/admin`, `/admin/overview`, `/admin/products`, `/admin/categories`, `/admin/vendors`, `/admin/vendors/new`, `/admin/vendors/catalog`, `/admin/vendors/catalog/:vendorId`, `/admin/stores/:vendorId/*` |
| Authentication | `src/shared/auth` | `/login`, `/vendor/login`, `/register` (redirect) |
| Development billing preview | `src/modules/vendor` | `/dev/vendor-billing` (development only) |

The [vendor billing preview](./docs/VENDOR_BILLING_PREVIEW.md) opens Razorpay Test Mode subscription
Checkout independently of the backend billing API. Its trial/access scenarios are fixtures;
it does not add production billing or access restrictions. The preview is frozen (demo only) and
keeps the pre-29 September trial AutoPay flow; the Live API follows the
[early first fee](./docs/VENDOR_BILLING_DECISIONS.md#early-first-fee--29-september-2026). The
preview record identifies the remaining differences.

## Stack

| Layer | Choice |
|-------|--------|
| Language | TypeScript 5, strict project references |
| UI | React 19, function components |
| Build/dev server | Vite 6 |
| Routing | React Router 7 |
| Shared state | Zustand 5 |
| Styling | Tailwind CSS 4 + shadcn/ui |
| HTTP | Axios |
| Backend declarations | `openapi-typescript` |
| Package manager | npm |

Exact resolved versions are recorded in `package-lock.json`.

### UI conventions

- Emerald is the primary brand color.
- Poppins is the display face and Inter is the body face.
- Shared tokens and shadcn variables live in `src/styles/global.css`.
- App-facing components live in `src/shared/components`.
- Raw shadcn primitives live in `src/components/ui`.
- Prefer Lucide icons and existing components before adding custom equivalents.

## Prerequisites

- Node.js 22.20 or newer. [.nvmrc](./.nvmrc) pins Node 22 LTS for CI and Cloudflare Workers Builds.
- npm 10 or newer.

The repository uses `package-lock.json`.

## Local setup

```bash
git clone <repo-url>
cd <repository-directory>
npm install
cp .env.example .env
npm run dev
```

On Windows Command Prompt, use `copy .env.example .env` instead of `cp`.

The development server is available at [http://localhost:5173](http://localhost:5173).

### Environment variables

| Variable | Example/default | Purpose |
|----------|-----------------|---------|
| `VITE_USE_API` | `false` | `false` uses demo behavior; `true` enables the Spring Boot API |
| `VITE_API_BASE_URL` | `https://qa-api.mithradirect.com/api` | API base before operation paths such as `/v1/auth/request-otp` |
| `VITE_APP_ENV` | `development` | Reserved environment label; currently typed but not consumed by application logic |
| `VITE_PUBLIC_SITE_URL` | `https://mithradirect.com` | Origin customers open. Vendor shop links, the shareable QR, and the WhatsApp share are built from it |
| `VITE_GOOGLE_MAPS_API_KEY` | unset | Optional Google Maps JavaScript API key for the location map. Public in the bundle, so restrict it by HTTP referrer |
| `VITE_RAZORPAY_TEST_KEY_ID` | unset | Optional public `rzp_test_…` key for the development billing preview; never a secret |
| `VITE_RAZORPAY_TEST_SUBSCRIPTION_ID` | unset | Optional immediate-start Test subscription ID for that preview |
| `VITE_RAZORPAY_TEST_FUTURE_SUBSCRIPTION_ID` | unset | Optional separate future-start Test subscription ID for the legacy AutoPay setup fixture |

For local billing testing, run the billing helper (a local stand-in for the backend's billing API),
`npm run dev:billing-helper`, in a separate terminal. It loads `RAZORPAY_TEST_KEY_ID`,
`RAZORPAY_TEST_KEY_SECRET` and `RAZORPAY_TEST_PLAN_ID` (a monthly, interval-1 Test plan) from the
git-ignored `.env.billing-helper.local`, or from the terminal's environment. Only `rzp_test_` keys
are accepted. The helper listens on `127.0.0.1:4179`; Vite proxies it during development. Its store
defaults to the ignored local file `vendor-billing-backend-store.local`; `VENDOR_BILLING_TEST_STORE`
may point to another locally excluded path, `BILLING_HELPER_TRIAL_DAYS` (default 14) sets the
seeded trial length, and `BILLING_HELPER_SIMULATED_DELAY_MS` (default 5000) sets the delay of a
simulated payment outcome. Keep Test credentials out of `VITE_*` variables and repository files.
With the helper running, demo mode in development (`VITE_USE_API=false`, `npm run dev`) shows the
Live Plan and billing chrome on `/vendor/plan`, read from the helper instead of the backend, with
scenario chips under Plan (free days, free days ending in 5 minutes, free days over, paid, stopped,
AutoPay off, paid days over, renewal retrying, payment failed). Paying, stopping and keeping the
shop open open real Razorpay Test Checkout unless a simulated payment outcome is chosen; the helper follows the
[backend brief](./docs/VENDOR_BILLING_BACKEND_BRIEF.md#4-required-behavior-by-flow) (an upfront
addon during free days, `start_at` = T + one month) and is described in
[the architecture owner](./docs/api/vendor-dashboard-and-billing.md#local-razorpay-test-backend-development-demo).
Production demo builds keep the simulated billing panel.

`VITE_PUBLIC_SITE_URL` falls back to the browser's current origin when unset, which is why it
must be set on every deployment: without it a vendor copies a `localhost` or preview-deployment
link, and the QR they print encodes the same wrong host.

The client currently falls back to the development API base when `VITE_API_BASE_URL` is unset.
Set the value explicitly for live development. Never commit `.env`, credentials, or test tokens.

Live landing-page discovery uses Photon's public OpenStreetMap geocoder and requires no browser API
key. Search requests are debounced and limited, but the public Photon instance is a best-effort
service that may throttle extensive usage. When an exact result has no postcode, the landing flow
uses an agreeing six-digit Indian PIN from bounded nearby address results while retaining the exact
selected coordinates. It does not guess across conflicting PIN boundaries or combine typed text
with fallback coordinates.

## Commands

| Command | Purpose |
|---------|---------|
| `npm run dev` | Run Vite on port 5173 |
| `npm run typecheck` | Type-check the project references |
| `npm run lint` | Run ESLint over `src` and `packages/api-client/src` |
| `npm run test` | Run all Vitest logic and component tiers once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run dev:billing-helper` | Run the loopback-only local Plan Test helper |
| `npm run test:billing-helper` | Test its HTTP persistence and restart behavior |
| `npm run build` | Type-check and create `dist/` |
| `npm run preview` | Serve an existing production build |
| `npm run fetch:openapi` | Fetch backend Swagger into `packages/api-client/openapi.json` |
| `npm run generate:api` | Generate `packages/api-client/src/schema.d.ts` |
| `npm run sync:api` | Fetch and generate in one step |

`npm run build` needs devDependencies: besides Vite, Tailwind, and TypeScript,
`src/styles/global.css` imports `shadcn/tailwind.css` at build time. An install that omits them
(`NODE_ENV=production`, `npm ci --omit=dev`) breaks the build.

The [verification baseline in AGENTS.md](./AGENTS.md#verification) defines completion checks for
source and documentation changes. [docs/TESTING.md](./docs/TESTING.md) owns the test tiers, writing
rules, and limits; full journeys still need an app run because there is no end-to-end runner.

The API package also has a separate typecheck command:

```bash
npm --prefix packages/api-client run typecheck
```

## Security headers and the demo store preview

The Content-Security-Policy and related headers are defined in `src/shared/lib/security-headers.ts`
for worker responses and repeated in `vercel.json` and `public/_headers` for static hosting;
`src/worker.test.ts` fails when they differ. A new third-party host must be added to all three.
`npm run dev` and `npm run preview` send no policy.

`/demo-frame/*` proxies the public demo stores for the landing preview. It is read-only (`GET` and
`HEAD`) and forwards no credentials.

The same worker serves `/robots.txt` and a sitemap, and writes unique titles, canonical URLs and
JSON-LD into public HTML so crawlers do not depend only on client-side JavaScript. Private app
routes stay `noindex`.

## Cloudflare

`wrangler.jsonc` publishes the Vite `dist/` directory as a Worker static asset, and
`not_found_handling` sends unknown paths to `index.html` (the same job as the `vercel.json` rewrite).

Workers Builds settings for this repository:

| Setting | Value |
|---------|--------|
| Root directory | `/` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Production branch | Configured in the Workers Builds dashboard |

The `name` in `wrangler.jsonc` must match the Worker name in the Cloudflare project. Set the same
`VITE_USE_API`, `VITE_API_BASE_URL`, and `VITE_PUBLIC_SITE_URL` values used on Vercel as build
environment variables. Vite inlines them at build time.

## Contributing

Start with [AGENTS.md](./AGENTS.md) for the shared working method, change boundaries, and
task-specific reading guide. It is the source of repository instructions across coding tools.
Use [CONTEXT.md](./CONTEXT.md) for domain terms. Detailed implementation facts belong in the owning
document listed below.

Keep changes tied to a verifiable outcome, update affected documentation alongside the work, and
include verification results when handing it over. For a new tool session, carry forward the
outcome, decisions, and remaining work so the next session can resume from the current diff.

## Project structure

```text
.
├── AGENTS.md                 # Canonical tool-neutral workflow and guardrails
├── CONTEXT.md                # Product domain glossary
├── design-reference/         # Frozen static visual/behavior reference
├── docs/                     # API, backend gaps, sessions, and testing
├── packages/
│   └── api-client/
│       ├── openapi.json      # Generated backend contract snapshot
│       ├── scripts/          # OpenAPI fetch script
│       └── src/
│           ├── schema.d.ts   # Generated OpenAPI declarations
│           ├── client/       # Axios, config, errors, tokens, refresh
│           └── services/     # Handwritten backend-domain wrappers
├── public/                   # Static Vite assets
├── wrangler.jsonc            # Cloudflare Worker static-asset deploy
└── src/
    ├── app/                  # Providers, layouts, router
    ├── components/ui/        # shadcn primitives
    ├── modules/
    │   ├── marketing/
    │   ├── storefront/
    │   ├── vendor/
    │   └── admin/
    ├── shared/
    │   ├── api/              # Application-facing API facade and services
    │   ├── auth/             # Auth UI and Zustand session store
    │   ├── components/
    │   ├── hooks/
    │   ├── lib/
    │   └── types/
    └── styles/global.css
```

Placement and import rules live in [AGENTS.md](./AGENTS.md#application-architecture), with
[API-specific placement](./AGENTS.md#api-placement-rules) alongside the API boundary rules.

## API architecture

Pages use the `src/shared/api` facade for demo/live behavior and view models. The source-resolved
`packages/api-client` owns HTTP transport, authentication infrastructure, and backend wrappers.
App services mix raw transport shims with package wrappers and mappers. The generated schema does
not yet provide a fully typed pipeline across both layers.
Read [docs/API_ARCHITECTURE.md](./docs/API_ARCHITECTURE.md) before changing an endpoint or this boundary.

## Backend contract and regeneration

The backend is maintained separately. Its development OpenAPI document is:

```text
https://qa-api.mithradirect.com/api/v3/api-docs
```

It is the authoritative frontend contract. Operations are served below `/api/v1/*`; configure
`VITE_API_BASE_URL` as the base ending in `/api`, because service calls already include `/v1`.

When the contract changes:

```bash
npm run fetch:openapi
npm run generate:api
```

`packages/api-client/openapi.json` and `packages/api-client/src/schema.d.ts` are generated artifacts.
Never edit either manually. Review their regenerated changes together.

If a required capability or usable response schema is absent from OpenAPI, document the backend gap
and request the contract change. Do not invent an endpoint or undocumented payload.

## Authentication status

Customer and vendor login use WhatsApp OTP at `/login` and `/vendor/login`. `/register` redirects
to vendor login when signed out, or to the signed-in user's home. Sessions use verified backend
roles and vendor memberships; tokens currently live in `localStorage`. The approved move to a
cookie-based refresh credential has not shipped. [docs/SESSION.md](./docs/SESSION.md) owns the
lifecycle, authorization limits, and target model.

With `VITE_USE_API=false`, use a synthetic, valid-format 10-digit mobile number and OTP `1234` on
either login screen; no WhatsApp message is sent. The reserved number `5550000000` on
either screen signs in a demo administrator (role admin only, no store) who lands in `/admin`; it
starts with 5, so it is no real Indian mobile number, and the live API refuses it. The email/password service actions remain for
demo-only tooling and are not the login UI. Their demo credentials are:

| Role | Email | Password |
|------|-------|----------|
| Customer | `customer@demo.com` | `demo1234` |
| Vendor | `vendor@demo.com` | `demo1234` |

## Routes

| Path | Surface |
|------|---------|
| `/` | Marketing home |
| `/demo-stores` | Live demo stores by business type and selling model |
| `/stores` | Store list |
| `/stores/:storeId` | Store detail |
| `/cart` | Cart |
| `/login` | Customer WhatsApp OTP login |
| `/vendor/login` | Vendor WhatsApp OTP login |
| `/register` | Redirect to vendor login or the signed-in user's home |
| `/onboarding` | Ten-step vendor setup; persists in Live API mode or saves a local demo preview |
| `/onboarding/preview/:draftSlug` | Same-browser, non-public storefront preview restored from the safe local draft |
| `/checkout`, `/orders` | Protected customer flows |
| `/vendor` | Protected vendor dashboard |
| `/vendor/plan` | Vendor platform billing; the Live API reads the backend billing API, and demo mode is simulated |
| `/vendor/orders`, `/vendor/orders/subscriptions`, `/vendor/orders/:orderId`, `/vendor/products`, `/vendor/storefront`, `/vendor/settings` | Protected vendor dashboard, in its own shell outside the customer chrome |
| `/admin` | Admin dashboard (ADMIN role only); redirects to `/admin/overview`. Its rail holds Overview, Vendors, Categories and Products; a note banner under the top bar on every admin page says whose work this side is. Administrators have no vendor side: vendor routes, `/onboarding` and the sign-in screens send them here, and the site headers offer **Dashboard** ([SESSION.md](./docs/SESSION.md#administrators-have-no-vendor-side)) |
| `/admin/overview` | Platform counts with a backing read, one read each: vendors, categories, products; a failed count shows as unavailable. Vendor counts by store state and orders today wait on the backend (API_GAPS) |
| `/admin/products` | Platform products of one platform category: search and category select under the category's counts (products, need a photo, need features; each need count is also its filter), paging; a row opens the product editor (photo, description and features; a chosen photo is previewed, can be undone or chosen again, and uploads with Save before the text) |
| `/admin/categories` | Platform categories, read once: search by name, counts (categories, need an image, need a description; each need count is also its filter), paging in the browser; edit a category's image and description |
| `/admin/vendors` | Every vendor on the platform, read-only except **Add vendor**, as store, area and store state: search by business name, paging; no vendor total (Overview has it). No plan column yet (API_GAPS). A store row opens that managed store; header includes **Import catalog** linking to `/admin/vendors/catalog` and **Add vendor** opening `/admin/vendors/new`. Each row **Catalog** opens `/admin/vendors/catalog/:vendorId` |
| `/admin/vendors/new` | Admin profile form only (no CSV). A successful create shows the new id and mobile and offers Import catalog with those values filled in |
| `/admin/vendors/catalog`, `/admin/vendors/catalog/:vendorId` | Import catalog (ADMIN role only): vendor id and mobile, vendor check, catalog template download (`vendor-catalog-import-template.csv`), CSV upload, and format guidance. A create handoff fills id and mobile and leaves both editable |
| `/admin/stores/:vendorId/*` | Managed store (ADMIN role only): the vendor dashboard's overview, orders, customers, products, storefront and settings pages for any store, under an amber banner with **Back to all stores**; no Plan |
| `/admin/stores/:vendorId/setup` | Managed store **Store setup**, edited one section at a time (`?section=`): categories, products, sizes, delivery, payments and store details; locks and unsaved edits are in [SESSION.md](./docs/SESSION.md#managed-setup-adminstoresvendoridsetup) |

## Documentation

| Document | Purpose |
|----------|---------|
| [AGENTS.md](./AGENTS.md) | Shared working method, repository guardrails, and verification baseline |
| [CONTEXT.md](./CONTEXT.md) | Product domain glossary for platform, vendor, draft, storefront and vendor platform billing concepts |
| [docs/API_ARCHITECTURE.md](./docs/API_ARCHITECTURE.md) | Implemented API architecture and endpoint workflow; domain behavior in `docs/api/` |
| [docs/API_GAPS.md](./docs/API_GAPS.md) | Confirmed frontend/backend contract gaps |
| [docs/VENDOR_BILLING_DECISIONS.md](./docs/VENDOR_BILLING_DECISIONS.md) | Vendor platform billing product rules and dated decisions |
| [docs/VENDOR_BILLING_BACKEND_BRIEF.md](./docs/VENDOR_BILLING_BACKEND_BRIEF.md) | Self-contained backend brief: billing contract, gaps A–L, release blockers and Razorpay recipes |
| [docs/VENDOR_BILLING_MOCK_DATASET.md](./docs/VENDOR_BILLING_MOCK_DATASET.md) | Demo-mode billing mock dataset (frozen); not the Live API contract |
| [docs/SESSION.md](./docs/SESSION.md) | Current auth/session lifecycle |
| [docs/TESTING.md](./docs/TESTING.md) | Test tiers and component-test rules |
| [packages/api-client/README.md](./packages/api-client/README.md) | Local API-package workflow |
| [design-reference/README.md](./design-reference/README.md) | Static reference purpose and inventory |

## Design reference

`design-reference/` is static HTML retained for layout and interaction reference. It is not served by
Vite and is not product source.

```bash
npx --yes serve design-reference -p 4173
```

Study the reference, then implement product changes under `src/` and `src/styles/`.
