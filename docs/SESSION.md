# Session handling (JWT)

Shared lifecycle for **Customer** (storefront), **Vendor / Owner** (store-setup) and
**Administrator** (admin dashboard) roles.
This describes what is implemented today. The agreed target model and the backend answers it
still needs are recorded under "Outstanding: the approved target session model" below.

## Components

| Piece | Location | Role |
|--------|----------|------|
| Token store | `@mithra/api-client` `tokens.ts` | `mithra_access_token` + `mithra_refresh_token` in `localStorage` |
| Request interceptor | `http.ts` | Unless `skipAuth`: refreshes first when the access token is present but already expired, then attaches `Authorization: Bearer <access>` |
| Response interceptor | `http.ts` | `401` → single-flight refresh → retry once; else `onUnauthorized`. `403` → `onForbidden`, session kept |
| Session mapping | `src/shared/api/services/auth.service.ts` | Builds the session from the backend's verified identity |
| Auth UI state | `src/shared/auth/store/auth-store.ts` | Persists the user only; session actions write API credentials |
| Startup restoration | `AppProviders` → `restoreSession()` | One shot; owns `isHydrated` |
| Route gates | `ProtectedRoute` | `customer` → `/checkout` and `/orders`; shop-scoped cart, checkout, and orders stay on the store header so **Sign in** can replace account after logout; `vendor` → `/vendor/*`; `admin` → `/admin/*` (including URL-scoped managed stores `/admin/stores/:vendorId/*`) |

## What the session contains

`verify-otp` is the only source of identity. A session is created **only** when:

- `mobile_verified` is `true`; and
- the role being signed in as appears in the response `roles`, or `roles` hold `ADMIN`.

The role chosen on the login screen is a request, not a grant. `ADMIN` (with or without the
`ROLE_` prefix) maps to `admin`; unknown authorities (`CUSTOMER_CARE`) are dropped rather than
mapped. Request-OTP always sends the screen's own `user_role` (`USER` or `VENDOR`), never
`ADMIN`: administrators are granted the role by hand in the backend and sign in on either
existing screen. `signInRole()` in `auth.service.ts` holds the acceptance rule.

**Verifying a code stores nothing.** Tokens are only ever adopted into a session by
`applySession()`, after the app service has checked `mobile_verified` and `roles`. A refusal also
calls `clearTokens()`, which ends a session already signed in: when a vendor changes their number
from inside the wizard and the new number is refused, they are signed out.

| Field | Meaning |
|-------|---------|
| `role` | Active session. `admin` whenever the verified roles hold `admin`, from either screen; otherwise the login screen that was used: customer or vendor. `/vendor` and onboarding follow this. A store cart, its checkout, and that store's orders accept the session whichever of `customer`, `vendor`, or `admin` is active; shopping does not change `role` to customer. A signed-out visitor still uses the customer login. The other role on the same phone is not entered until that screen is used. Nothing changes `role` after sign-in, and an administrator never holds another active role (see [Administrators have no vendor side](#administrators-have-no-vendor-side)). |
| `roles` | Every role the backend verified for the phone. This is not a second login. |
| `vendors` | Vendor memberships from the response `vendors[]`: ID and name only. Each entry's `status` and `onboarding` are a sign-in snapshot used once for landing (see [Where a session lands](#where-a-session-lands)) and are never stored. |
| `vendorId` | Set **only** when there is exactly one membership, whichever login form was used — memberships come from the backend, not from the requested role. Several memberships require an explicit `selectVendor()` choice; the first entry is never taken silently. |

## Lifecycle

1. **Login (OTP or demo)** → `applySession` / `completeOtpLogin` → writes access (+ refresh when present) and user
2. **Reload** → Zustand rehydrates the user, then `restoreSession()` completes hydration:
   - credentials come only from `mithra_access_token` / `mithra_refresh_token`; a legacy
     `md-auth.token` is ignored, so reload cannot overwrite a refreshed token or revive cleared
     credentials. The store's in-memory token mirror is populated from the API token store;
   - an expired-but-present access token is left alone **here**; the request interceptor
     refreshes it before the first protected call leaves the browser;
   - if only the refresh token remains, refresh once before deciding;
   - a transient refresh failure keeps the session rather than signing the user out;
   - the session is cleared only when **both** credentials are gone.
3. **Expired access** → detected in two places, in this order:
   - **Request interceptor, before sending.** `isAccessTokenExpired()` reads the token's own
     `exp` (30-second skew allowance) and refreshes up front when it has passed. This removes
     the doomed request that the 401 path would otherwise spend to learn what the token
     already said. It is an optimization, never an authority: an opaque token, a malformed
     payload or a missing `exp` is reported *usable*, and a transient refresh failure sends
     the stale token rather than failing before reaching the server.
   - **Response interceptor, on a 401.** Refreshes with the refresh token and retries once.
     This stays the backstop for revocation and for every token the check above cannot read.

   Both share the same single-flight refresh, so parallel requests still cost one refresh.
   Refresh writes the API token store, and the next reload preserves that updated credential.
   Access tokens live **600 seconds**, so this path runs constantly during a long form;
   it is a main path, not an edge case.
4. **Refresh fails (400/401/403)** → `clearSession()`; protected routes redirect to the role's login
5. **Refresh fails transiently (network/5xx)** → session kept; the error is normalized to `ApiError`
6. **Refresh returns 200 but no recognizable token** → session kept and the attempt fails. The server
   accepted the credentials, so they are alive; clearing would destroy a working refresh token over a
   response-shape surprise
7. **`403` on a protected call** → `sessionProblem: 'forbidden'`; the session and unsaved work survive
8. **Sign-out** → optional `POST /v1/auth/signout` (`skipRefresh`), then `clearSession`, then every
   handler registered through `onExplicitSignOut()`. Customer cleanup clears `md-cart` memory and
   persist storage, pending add, and in-flight cart writes. The public storefront cache stays so
   `/login` can still show that shop's name and logo. The next customer OTP loads that identity's
   cart from the server. Vendor payment records stay. Storefront logout stays on the page and
   shows **Sign in** in the header; tapping it opens `/login` with `from` plus `shopName` /
   `shopLogoUrl`. Protected customer routes still redirect to that login.
9. **Public storefront** → catalog calls use `{ skipAuth: true }` (no Bearer)

### Refresh response shape

`POST /v1/auth/refresh` answers with the new access token as a **bare string in `data`**:

```json
{ "timestamp": "…", "success": true, "status": 200, "data": "<jwt>" }
```

There is no object to read a field from, and **no new refresh token** — the existing one is reused.
`parseTokenResponse` therefore accepts a JWT-shaped `data` string, gated on three base64url segments
so that endpoints returning a plain sentence in `data` (go-live, for one) can never be mistaken for
credentials. The contract types this operation as a bare `APIResponseObject` with no example, so the
shape is only knowable by calling it — see [API_GAPS.md](./API_GAPS.md).

Route guards wait for `isHydrated`, so they never act on a half-restored session.

## Where a session lands

`resolveLandingPath(user, from)` decides, and sign-in **awaits it before navigating**.

It follows the login screen. A customer OTP stays on the shop (`from`, otherwise `/`). A vendor OTP
goes to `/vendor` when setup is already submitted, and to `/onboarding` when it is not. The same
phone can hold both roles on the server, but one OTP does not open both sides.

An administrator is the exception: whichever screen was used, the active role is `admin` and the
session lands on `/admin` (which redirects to `/admin/overview`), with no vendor account read. That
overrides the customer "stay on the shop" and the vendor setup/dashboard landings for that person.
The admin role stays `admin` while that person shops a store. `/admin/*` requires `admin` in
`roles`; a signed-in customer or vendor without it is sent to their own home, and a signed-out
visitor to `/vendor/login`. A signed-in customer, vendor, or admin can add to a store cart and check
out on that store without a second login. Sign-out from the admin rail ends the whole session, as
on the vendor side.

At sign-in the chosen vendor's `verify-otp` `vendors[]` entry decides first, when it carries a
`status` and onboarding evidence (a usable `next_step`, or a known `onboarding.status`). The same
`isStoreSubmitted` rule below applies, through `storeSubmittedAtSignIn`; no context is awaited.
Sign-in then starts, without awaiting, the reads the destination needs through the shared caches:
`/vendor` starts the context and the shell's billing read, `/onboarding` the context, the profile and
the landing step's reads (from this entry's `next_step`, else the context's), so the provider, shell
and wizard join those requests. Any missing or unknown value, a multi-vendor identity with no store
chosen, or a context already resolved in the context cache falls back to the context path below.
The entry is a snapshot that go-live and saved setup steps make stale: it is used only for this
sign-in decision and never persisted, so `VendorLandingRedirect` and every later landing read the
context.

Otherwise, for a vendor it reads the vendor context alone — one cached request, or none when a context is
already resolved — and routes on completed setup and submission. Only a vendor headed into setup also
starts the profile and the landing step's reads from that context, without awaiting them. An active
store with `onboarding.next_step: 11` goes to `/vendor`; steps 1–10 go to `/onboarding` even if the store
is active and approved. If the pointer is absent or invalid, `onboarding.status: COMPLETED`
establishes completion; activation alone is a legacy fallback only when onboarding status is
also absent or unknown. Approval does not establish completion. The wizard resumes at the backend step
(at least Step 3 for an already verified session). Direct dashboard visits also show unfinished
setup instead of an open store, while suspension and rejection retain precedence.
The staged read policy and cache lifecycle are documented
in [api/vendor-onboarding.md](./api/vendor-onboarding.md#vendor-setup-account-hydration). Routing every vendor
into the wizard and letting it redirect back out is what produced a visible flash through setup for
vendors who had already finished it.

Any failure falls back to the role-only answer, which is `/onboarding`. That direction is deliberate:
being sent to setup wrongly costs a click, while being sent to a dashboard wrongly leaves a
half-finished store with no route back. `resumePathAfterLogin` remains the pure role-only function
underneath, and is what the fallback calls.

### Administrators have no vendor side

Any session whose verified `roles` include `admin` is an administrator session, even when the phone
also holds `vendor` or `verify-otp` returns `vendors[]` entries. There is no side switch: nothing
moves an administrator into a vendor or customer session, and the only way to work on a store is a
[managed store](#managed-stores-adminstoresvendorid). The session may still carry the phone's
`vendors` and `vendorId`; routing, headers and setup ignore them for an administrator.

- **Reload.** `md-auth` is normalised on rehydration: a saved user whose `roles` include `admin` is
  restored with `role: 'admin'`, whatever active role an earlier build saved.
- **Vendor routes.** `ProtectedRoute` sends an administrator on any `/vendor/*` route straight to
  `/admin`, without passing through `/vendor/login`.
- **Vendor setup.** `/onboarding` and `/onboarding/preview/:draftSlug` sit outside `ProtectedRoute`;
  `VendorSetupGate` wraps both and sends an administrator to `/admin` once restoration has finished
  (the page loader shows until then), so the browser draft is neither read nor created. When a number
  verified in setup's Steps 1-2 turns out to be an administrator's, the wizard goes to `/admin` and
  discards the draft only if it has no owner yet; a draft parked for a signed-out vendor stays for
  that vendor.
- **Sign-in screens.** An administrator already signed in who opens `/login`, `/vendor/login` or
  `/register` is sent to `/admin`.
- **Customer-only routes.** The global `/checkout` and `/orders` still require an active customer
  sign-in; for an administrator their redirect to `/login` forwards on to `/admin`. A store's own
  cart, checkout and orders accept the administrator, as above.
- **Headers and account menus.** No header reads a vendor account or applies the vendor header
  hint for an administrator, and none offers a store, **Open store** or **Continue setup**. The
  marketing header shows one **Dashboard** button to `/admin` (in the mobile menu too) and an
  account menu with only **Sign out**. The general header (`RootLayout`) shows no bar action; its account menu offers
  **Dashboard** and **Sign out**. A storefront header on a store offers **My orders** for that store;
  without a store it offers **Dashboard**.

Demo mode: the reserved number `5550000000` on either sign-in screen yields roles `['admin']`, no
vendor memberships and no `vendorId`, and lands on `/admin`. It begins with 5, so it is no real
Indian mobile number; `isValidMobile` accepts it only in demo mode. Every other demo number behaves
as before.

### Managed stores (`/admin/stores/:vendorId/*`)

Administrators open any vendor's store under `/admin/stores/:vendorId/*`. These routes sit under the same
`admin` role route gate (`roles` must include `admin`; non-administrators are redirected away and
signed-out visitors go to `/vendor/login`).

Managed stores are strictly URL-scoped and **never mutate session state**: entering, navigating,
reloading, or leaving a managed store leaves `md-auth`, active `role` (`admin`), any `vendorId` and
`vendors` the session carries, the browser onboarding draft, and `TEMP(vendor-header-hint)`
untouched. An invalid, `403`, or `404` `:vendorId` renders an inline error with **Back to all
stores** inside admin chrome without clearing the administrator's session.

#### Managed Setup (`/admin/stores/:vendorId/setup`)

The managed store's **Store setup** page edits six sections, one at a time: Categories, Products,
Sizes, Delivery, Payments and **Store details** (`?section=categories|products|sizes|delivery|payments|store-details`;
an unknown value opens Categories). A rail link **Store setup** (after Products) opens it, as do
**Edit store setup** on Settings (at Store details when the store is open, else Delivery) and
**Edit catalog** on Products. It sits under the same `admin` gate and `ManagedStoreShell` as every
managed page, so a non-administrator never reaches it and a bad `:vendorId` shows the shell's inline
error. The page title is **Store setup**; the section tabs wrap on narrow screens, and there is no
**Back to Products** link. The business type and submitting for approval are not part of it.

**Locks.** A section's lock follows the store's state, never an assumed approval. Delivery, Payments
and Sizes are read-only only while approval is awaited (under review, or suspended while it would be
under review). Store details are locked unless the store is open, because its saved storefront
cannot be read before then: while locked it reads no profile or storefront, and a save of details
that would start after the store stopped being open writes nothing. Its logo and banner are the
exception: they can be replaced in every store state, since an unsuitable one may be why the store is
under review or suspended, and are then saved on their own (**Save logo and banner**). They are
changed only here, not on the managed store's Settings. Any other locked section has no save bar.

Its draft lives in an in-memory setup store created per visit (`createOnboardingStore('memory')`),
keyed by store and administrator: a different store or a different signed-in person starts a new one,
and leaving the page drops it. It never reads or writes the browser draft
(`md-vendor-onboarding-draft-v3`) or the vendor header hint. Each read and save checks that the visit
is still open and the same administrator is still signed in with `role: 'admin'`; once not, nothing
more is applied or written. Reads, saves and caches are in
[api/admin-and-managed-setup.md](./api/admin-and-managed-setup.md#managed-setup).

**Unsaved changes.** While any section holds unsaved edits, or a save is running, the managed shell
asks **Leave without saving?** (**Keep editing** / **Discard and leave**) before following its links:
the rail, the phone's bottom bar and brand link, **Back to all stores**, **View storefront**
and the section tabs. While a save runs, the
section tabs and the rail's own **Store setup** link do nothing, since they stay on the page that is
saving. Discarding puts every section back to its saved copy, drops a logo or banner chosen but
not saved and revokes its preview (one already uploaded stays stored), and clears
the last save's error; leaving during a save stops what it has not yet written. A
link opened in a new tab or window is not held. The browser warns before a reload or close at the
same times. Browser Back is **not** guarded, and text typed into an "Add your own" form but not yet added does not count as unsaved.

## Swapping identity in place

Verifying a second number while already signed in is an identity **swap**, not a sign-out:
`applySession()` replaces the user and tokens, and deliberately does not fire the
`onExplicitSignOut` handlers — the vendor is not leaving, they are moving to another account.
Feature state keyed on the previous identity still has to go, and does: changing `user.vendorId`
is what drives the onboarding draft's ownership check into discarding the old vendor's draft.

Use `logout()` when the user is leaving, `applySession()` when they are changing who they are.

## Browser-local state owned by a session

Features that keep their own browser-local state must not let it outlive the identity that created
it. Two mechanisms cover the two ways a session can end:

| Mechanism | Fires on | Use for |
|-----------|----------|---------|
| `onExplicitSignOut(handler)` | `logout()` only | Dropping local state the moment the user chooses to leave |
| Feature-side ownership check | Any read of that state | Every other path — expiry, failed refresh, a second account in the same browser |

`onExplicitSignOut` is deliberately **not** wired to `clearSession()`: an expired token or a failed
refresh is not a decision to discard work. The ownership check is what makes that safe, so it is the
required half — a feature that only clears on sign-out still leaks across identities after a session
expires.

The vendor onboarding draft implements both, and is the worked example: `useOnboardingDraftSession`
binds the stored draft to the signed-in vendor on every read and remount, an explicit sign-out clears
it, and an involuntary session loss *parks* it — kept in storage, taken off screen, and refused all
writes until the same vendor verifies again. A draft read under the wrong identity is both a
disclosure and a write hazard, because Continue would submit the previous vendor's details to the
account signed in now.

Onboarding image reads and uploads use the same ownership checks. Saved image URLs are held in
runtime and the vendor-keyed in-memory resource cache; pending files and preview object URLs stay
in runtime only. A late upload from an ended wizard/session cannot update that cache or the next
draft, or start a subsequent image/storefront write. Explicit sign-out and a failed token refresh
(`onUnauthorized`) both clear the cached vendor reads: onboarding resources, vendor context,
measurement units and the header hint. The onboarding draft is cleared by explicit sign-out only.
Saves for Steps 3-8 check that their store is still current after each request; if it changed, they
fail without recording the result in the draft.
Sign-out, session loss and foreign-draft replacement clear runtime and revoke its object URLs. Image save/retry
behavior lives in [api/vendor-onboarding.md](./api/vendor-onboarding.md#vendor-setup-images).

The persisted draft buffers unsaved input only; it never decides setup progress, which every entry
takes from the account's `next_step` (corrected from the account's own data when a business type
save moved it back). Each step's saved baseline, including Step 8's private payment
details, and the step a save returns to are kept in memory only and reset on entry; neither is
written to the draft. The draft does record, per unsaved field, the safe saved value its edit
started from ([below](#onboarding-draft-format-and-sync)). See
[api/vendor-onboarding.md](./api/vendor-onboarding.md#vendor-setup-account-hydration).

The business type has no browser record: every entry takes it from the account. Earlier builds kept
one under `md-vendor-onboarding-saved-type-v1`; that key is removed at startup and on explicit
sign-out, with the superseded draft key.

Completed active stores with granted approval may edit Step 9 in the wizard; pending-review stores
remain locked. Eligibility uses the verified account context and the existing completion predicate,
including its legacy ACTIVE fallback when onboarding evidence is absent. A usable unfinished
backend pointer still wins over activation. Settings hydration and save behavior are owned by
[api/vendor-onboarding.md](./api/vendor-onboarding.md#approved-store-settings-step-9).

The vendor header hint (`md-vendor-header-hint`, below) is also session-owned: an explicit sign-out
or a failed token refresh clears it, and the ownership check covers every other path — the header ignores a record whose
`vendorId` is not the signed-in vendor's.

The onboarding save note (`md-vendor-onboarding-saved-signal-v1`) is not session state: it holds a
vendor id and a time, is never read back, and only tells this browser's other tabs to re-check the
account before their next write ([details](./api/vendor-onboarding.md#vendor-setup-account-hydration)).

### Onboarding draft format and sync

The draft (`md-vendor-onboarding-draft-v3`, envelope version 5) holds, besides the safe draft and its
owner, `editedSteps` and `edits`: for each unsaved field of Steps 3-9 (a list such as categories, one
delivery or store-details setting, the business type, or payments) when it was last edited and, when
the visit knew it, the saved value the edit started from. Step 8's payment details and Step 9's
WhatsApp numbers are never fields: they stay in memory. Saved catalog values follow the draft's
asset rules: only `http:`/`https:` URLs and same-origin paths are stored, and any other value in an
older draft is dropped on read (a `blob:` or `data:` value still rejects the record). How entry reads merge these fields with the account is
in [api/vendor-onboarding.md](./api/vendor-onboarding.md#vendor-setup-account-hydration).

- **A page load** (reload, new visit or new tab reading the stored draft) shows saved values, not
  unsaved edits of them: each edited field of a step the draft records as saved goes back to its
  recorded saved value, without a notice; a list keeps the categories, products and sizes it added.
  Input of a step not saved yet, of a field whose saved value is empty, or with no recorded saved
  value stays. The stored draft still keeps the edits set aside (in memory, `heldEdits`): another
  tab may have them open, so this tab writes them back unchanged until it edits that field, saves
  its step, or takes in another tab's draft, and never undoes them there. Within an open page,
  including a return to the wizard without a reload and drafts taken in from another tab, unsaved
  edits stay as below.

- **Version 4 drafts** (no recorded saved values) are migrated when read: their edited steps keep
  their fields, which then only fill what the account has not saved; the saved account value wins
  everywhere else. Store details the account cannot show before approval keep this browser's copy
  either way. A draft that lists Step 9 as edited keeps it unsaved, recorded with no known saved
  value, so Step 10 asks to save or undo it on every load until it is saved. The oldest shape (no
  edited steps and the legacy flag absent or set) marked every step edited whatever changed, so
  its store details other than the name count as saved.
- **An unreadable draft** (damaged, or a version this build cannot read) is discarded without a
  notice, and the wizard rebuilds from the account.
- **Other tabs.** A newer revision of the same vendor's draft written by another tab is taken in
  without a prompt: its unsaved edits are adopted; this tab's edits made since its own last write
  stay unless the other tab edited the same field later; an edit this tab had already written that
  the other tab no longer holds (saved or undone there) goes; a field neither tab edited keeps this
  tab's copy, since account data comes from each tab's own reads. Where each tab is, and its
  progress, stay its own. If any of this tab's edits survived, it writes the merged draft at once.
  A draft written for another vendor, or arriving while this tab's draft is parked, is ignored.
  Edits made in both tabs within the same few milliseconds can still lose one of them. A step the
  other tab saved counts as unsaved here until this tab next saves that step or submits: switching
  tabs leaves the page, so that press reads the account again first
  ([details](./api/vendor-onboarding.md#vendor-setup-account-hydration)).

### Temporary: vendor header hint — TEMP(vendor-header-hint)

**Purpose.** The marketing header and the general header (`RootLayout`) pick a vendor's buttons from
the live vendor context read. Until that read lands they show no action; the account menu offers
Dashboard meanwhile. A persisted Zustand store (`md-vendor-header-hint`) remembers the last accepted
read — `{ vendorId, vendorStatus, approvalStatus, storeIdentifier, onboarding: { status,
description, nextStep } }` — so the first frame already shows the right buttons. The live read
still runs and corrects it.

- **Written** by the cache layer whenever a context read is accepted: `loadVendorContext`, which
  every context read goes through, sign-in's included.
- **Read** only through `useHeaderActions`, by the marketing header (including on `/onboarding`) and
  the general header. Precedence: resolved memory cache, then this session's ready read, then the
  record (while the read is loading or after it failed), then the fallback (loading → no action;
  failed → Continue setup, or no action on `/onboarding`, where the vendor already is). It only selects links; it never navigates. The wizard and route gates
  never read it. Demo mode makes no account read, so it is unaffected.
- **Cleared** by `onExplicitSignOut` and `onUnauthorized` in `AppProviders.tsx`. Other ways a
  session ends keep it; the `vendorId` ownership check stops it applying to another vendor.
- **Accepted risk:** an out-of-date record (for example, a store suspended elsewhere) can show a
  wrong button for about 1–4 s until the read lands.

Files:

- `src/modules/vendor/store/vendor-header-hint-store.ts` and `vendor-header-hint-store.test.ts`
- `src/modules/vendor/lib/vendor-context-cache.ts` and its test
- `src/modules/vendor/lib/onboarding-server-state.ts` and its test
- `src/modules/marketing/hooks/useHeaderActions.ts`
- `src/app/providers/AppProviders.tsx`
- `src/modules/marketing/components/MarketingHeader.test.tsx`
- `src/app/layouts/index.tsx` (general header, a second consumer of `useHeaderActions`)

**Removal** — required before any caching layer (Zustand + TanStack Query) starts:

1. Delete `vendor-header-hint-store.ts` and its test.
2. Remove the two write calls in `vendor-context-cache.ts` and `onboarding-server-state.ts`.
3. Remove the record fallback from `useHeaderActions.ts`, and the `onExplicitSignOut` registration
   and `onUnauthorized` call from `AppProviders.tsx`.
4. Update `MarketingHeader.test.tsx` to the remaining behavior.
5. Delete this subsection, the session-owned note above it, and the `AGENTS.md` bullet.
6. `grep -rn "TEMP(vendor-header-hint)" src docs AGENTS.md` must return nothing.

## Known limitation: persisted identity is not server-confirmed

`md-auth` persists the user (including `roles`, `vendors` and `vendorId`) in `localStorage`,
which is user-editable. On reload that data is normalized but **not verified against the
backend**, so it is a cache of what the browser was told at login, not proof of authority.
Backend authorization remains the real boundary; route guards are UX only.

The vendor onboarding wizard does confirm itself against
`GET /v1/vendors/{vendor_id}/context` for plan limits (its top-level `limits`). A general
server-backed session restoration needs a typed profile/session payload — `/v1/auth/profile` currently
returns plain text and cannot serve it.

## Interim XSS posture (important)

**Current:** access + refresh tokens are JS-accessible (`localStorage`). This is an **interim** approach so the SPA and Axios interceptors can attach Bearer headers and refresh on 401.

**Risk:** any XSS can read tokens.

**Future direction:** move to **httpOnly, Secure, SameSite cookies** (or BFF) so refresh/access are not readable from JavaScript; pair with CSRF protections as needed. Feature code must never read a token directly — only `useAuthStore` and `@/shared/api` — so that migration stays invisible to features.

Until that migration, keep CSP tight, avoid `dangerouslySetInnerHTML` with untrusted content, and treat XSS as a session-compromise bug.

## Outstanding: the approved target session model

Tokens are in `localStorage` today. The direction below was accepted by the senior backend developer
as the MVP target and has **not** shipped; it is recorded here because it is the only place it is
written down.

1. `/verify-otp` returns the short-lived access token; the frontend holds it in memory only.
2. The refresh credential lives in a `Secure`, `HttpOnly` cookie that JavaScript never reads.
3. `/refresh` authenticates through that cookie, rotates it, and returns a new access token.
4. Assume the refresh credential is single-use and its predecessor dies on rotation — no grace period.
5. Coordinate refresh across concurrent requests and, if required, across tabs.
6. `/signout` revokes the session and expires the cookie; local state clears even if the call fails.
7. Credentialed CORS, `SameSite`, CSRF, cookie scope and the frontend/API domain topology are one
   design, not separate decisions.
8. The existing mobile token contract must keep working alongside it.

HttpOnly mitigates theft of the long-lived credential by injected JavaScript. It does not eliminate
XSS or CSRF.

Five backend answers are still required before this can be built: the executable contract for all
five `/v1/auth` operations; the exact production frontend/API origins (which decide `SameSite`,
credentialed CORS and the CSRF defence); an authoritative session-restoration payload, since
`/v1/auth/profile` currently returns plain text and cannot serve one; the multi-role and
vendor-context switching rules; and explicit confirmation of the pre-verification invariants — that
an unverified identity is inert, that no credential is issued before verification, and that public
registration cannot request `ADMIN` or `CUSTOMER_CARE`.

## Manual test checklist

- [ ] OTP (or demo) login → reload → still authenticated on protected route
- [ ] With valid refresh, expired access → API call succeeds after silent refresh, tokens still in
      storage afterwards, and in-progress form work intact
- [ ] Invalid/missing refresh on 401 → session cleared → role login
- [ ] Transient network failure during refresh → session survives, error shown
- [ ] `403` on a protected call → still signed in, unsaved work intact
- [ ] `mobile_verified: false` or missing vendor role → no session created **and no tokens left in
      `localStorage`** (check `mithra_access_token` / `mithra_refresh_token` are gone)
- [ ] Signed-in vendor verifies a second number that is refused → not left holding the other
      number's token
- [ ] Identity with several vendors → wizard asks which store, none chosen silently
- [ ] Sign out → tokens gone, protected routes redirect, session-owned local state cleared
- [ ] Second vendor signs in on the same browser → no first-vendor state survives anywhere
- [ ] `/stores` public load works without login (`skipAuth`)
- [ ] Number with ADMIN signs in on either screen → lands on `/admin`; a customer or vendor
      without ADMIN opening `/admin` is sent to their own home
- [ ] Vendor and ADMIN on one number → lands on `/admin`; `/vendor/*`, `/onboarding`, `/login` and
      `/vendor/login` all return to `/admin`; no rail shows a side switch
