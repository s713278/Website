# Vendor onboarding API behavior

Vendor setup images, approved-store settings, account hydration and sizes.
Part of [API architecture](../API_ARCHITECTURE.md): layers, transport, app services and the demo/live switch.

## Vendor setup images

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

Step 8 Payments can also upload an optional UPI QR through the same images path with
`image_type=UPI_QR`. The chosen file stays a runtime draft until Continue or Save payments.
Save uploads the QR first, then `PUT /checkout_options` with `{ upi_account, account_holder_name }`
and no `qr_code`. The backend keeps a previously uploaded QR. UPI ID and account holder name stay
required when UPI is enabled. See [API_GAPS.md](../API_GAPS.md) while QA OpenAPI still omits `UPI_QR`.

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
live verification; see [image gaps](../API_GAPS.md#vendor-onboarding-images-mfps-166).

**Dashboard Settings.** A vendor's Settings (`/vendor/settings`) reads and uploads the same images
through `vendorImagesService.getImage` / `uploadImage`: **Store logo** (`THUMBNAIL`, up to 1 MB) and
**Home banner** (`HOMEBANNER`, up to 5 MB), in every store state, JPEG, PNG, WebP or GIF, add and
replace only. Demo keeps the chosen images in memory in `demo-state.ts` for the tab. A managed
store's Settings (`/admin/stores/:vendorId/settings`) and Store & Share carry no image controls; an
administrator changes both images in Store setup's Store details.

## Approved-store settings (Step 9)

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
([gaps](../API_GAPS.md#approved-store-profile-updates)). Nothing else is sent: the business-type PATCH
and the general vendor update both change setup progress.

Successful hydration vouches for unchanged approved Step 9 settings, so Save sends no redundant
writes. Failed saves retain edits and uploaded-image successes; retries do not upload those images
again. Both successful and failed Step 9 writes invalidate cached profile and storefront reads,
since a failed save may still have landed; confirmed image uploads remain
cached independently. Re-entry restores the account copy.

## Vendor setup account hydration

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
[API_GAPS.md](../API_GAPS.md#a-type-save-resets-progress)). On QA every other setup save left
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
([SESSION.md](../SESSION.md#onboarding-draft-format-and-sync)).

**Unsaved edits merge with the account silently** (`mergeAccountFields` in
`onboarding-draft-merge.ts`). The draft records, per edited field, the saved value the edit started
from (see [SESSION.md](../SESSION.md#onboarding-draft-format-and-sync)). Each read merges only the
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
([SESSION.md](../SESSION.md#onboarding-draft-format-and-sync)). No notice of any of this is shown.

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
forgets it. While it is set the primary action reads **Save changes** if the step has something to
write, and a successful save lands on that step instead of the next one. With nothing to write (and
no missing-work mark) it reads **Continue** and only moves one step on; first-time steps keep
**Continue**. Catalog Steps 4-6 depend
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
first. A failed save forgets the step's baseline, so the next attempt writes; a failed Step 9 write
also leaves that step unsaved, so a change held only in memory is not lost. Submission lists each
pending Step 3-8 on Step 10 ("Save or undo your changes to …", linking to it) with the readiness
items, leaving out a step that already has a more specific item (so "Add a size for …" stands alone),
and is blocked until none remain.

**Step 9 never blocks submission by being unsaved** (its validation errors still do). Step 10 names
what changed, and Submit for review saves Step 9 (images, then the storefront PUT) before go-live;
if that fails, go-live is not called. A sample setup's private preview counts Step 9 as saved. Step 9
and Step 10 offer **Discard** only while every pending change can be restored from known saved values
(`canDiscardStep9`). Managed Setup keeps its own save bar and Discard.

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
([gap](../API_GAPS.md#still-open)), so a step that has not read the catalog, such as a submitted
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
([encoding gap](../API_GAPS.md#letter-sizes-have-no-documented-sku-encoding)).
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
token ([gap](../API_GAPS.md#onboarding-continuity-a-vendor-still-loses)).

The marketing header and the general header (`RootLayout`) decide a vendor's actions from the context
alone, through `useHeaderActions`. On every route, `/onboarding` included, it calls
`loadVendorAccountContext`: one `GET /v1/vendors/{id}/context`, filed in the
context cache so the dashboard opens on it, or no request when that cache already holds a resolved
context. On `/onboarding` the wizard reads its context through the same cache, so the two share one
context request.

Post-sign-in routing (`resolveLandingPath`) first decides from the chosen vendor's `verify-otp`
`vendors[]` status and onboarding when they suffice (see
[SESSION.md](../SESSION.md#where-a-session-lands)); it then awaits no request, and starts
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

## Vendor setup sizes (Step 6)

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
entry decision is documented in [SESSION.md](../SESSION.md#where-a-session-lands).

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
[API_GAPS.md](../API_GAPS.md#still-open)). Repeated saves also recognise an identical size whose
successful create did not return an ID. Matching uses product, quantity, and unit, never a stale product-derived name.
Conflicting new drafts must reload instead of taking over an existing size. The wizard records
returned identities only while the initiating session and step remain current.

The SKU list omits switched-off sizes. Before planning, a size the draft references, or one this
visit already knew (the account's known size IDs), that the list lacks is read by ID with
`GET /v1/vendors/{vendor_id}/skus/{sku_id}`, plus its price record for a draft size. A draft size is
then updated in place instead of re-created, and a removed one is deleted; a size that no longer
exists is dropped. Those sizes stay in the reported account set. A reload rebuilds Step 6 from the
list, so switched-off sizes then disappear; see [API_GAPS.md](../API_GAPS.md#updated-sku-contract).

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
[API_GAPS.md](../API_GAPS.md#updated-sku-contract).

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
