# Design standards

Owns the brand basics and the loading and error states of the React app. Design tokens live in
`src/styles/global.css`; [design-reference/README.md](../design-reference/README.md) owns the static
design reference.

## Brand

- Emerald brand colors, Poppins for display text, Inter for body text, Tailwind v4, and shadcn
  variables defined in `src/styles/global.css`.
- Prefer established variables and shared UI over per-screen styling.
- For small-vendor workflows, keep one primary job per screen and make the next action obvious.
- The vendor and admin dashboards share their patterns: a list row that opens something takes
  `LIST_ROW_HOVER` (pointer, `--vc-row-hover` brand-green background); an editor's photo or image
  says "Change …" on the photo and "Choose …" when empty; an editor's skeleton shows its real
  headings and hints and any image the row already holds.

## Alert colors

- Amber/yellow-orange: non-blocking cautions, plan limits, and unavailable actions (including
  removing saved onboarding categories/products). Highlight both message and icon.
- Red (`destructive`): validation errors, failed actions/loads, system failures, and highly
  destructive irreversible actions. Keep existing destructive button treatments.
- Neutral: routine guidance and informational states. Green: success and positive confirmations.
- Pair color with meaningful text and an icon where appropriate; support light and dark themes.

### Onboarding action feedback

- Use the wizard-scoped shadcn toast for refused saved-category/product removal, missing choices
  on Steps 3-5, failed saves on Steps 3-5 and 10, in-place saves, and OTP resend success.
- Keep messages concise and regular weight: amber cautions, red errors, green success.
- Show only the latest toast. Warnings/successes last 3 seconds; errors last 5 seconds. Hover/focus
  pauses dismissal; close and swipe remain available. Clear on step changes and wizard exit.
- Wizard toasts sit just above its footer and the setup summary bar, so Continue and upload retry
  stay reachable; from 1400px wide they sit in the corner, above the bar and clear of the footer's
  buttons.
- Show each error once. A message tied to one field (Steps 1, 2 and 6-9, including image selection
  errors) is inline only, with first-error focus/scroll. A missing choice on Steps 3-5 (business
  type, category, product) is a toast only, with no inline message or scroll; the exception is a
  category with no product on Step 5, whose panel still opens and scrolls into view. Plan-limit
  messages stay inline and in the toast. The toast
  supplies the announcement; do not duplicate it in another live region.
- A done Step 5 or 6 whose saved catalog has missing work (a saved category without a saved
  product, a saved product without a saved switched-on size) carries a **Needs attention** marker
  on its stepper dot, after submission too (under review, Step 5 only), once that step's own
  account reads have landed; an unsaved pick never marks another step. The marker is an amber
  (`--md-warning`) ring and a small amber "!" badge in the corner the submitted-store "+" badge
  uses (the current step shows only the badge, keeping its own glow). The bar adds no text; the dot's accessible name and title say "needs attention",
  and the step stays reachable. Inside the step the missing item is marked in place, with no banner:
  a category without a product gets an amber outline and "Needs a product", a product without a
  valid size an amber outline and a warning "Needs a size" badge, and the first such group opens.
- Steps 4-6 mark only an **optional extra the vendor could drop**: an item not saved yet once
  the account already holds one of its kind. On Step 4 that is a pick (or vendor-authored
  category) once a category is saved; on Step 5 a pick (or authored product) in a category that
  already has a saved product; on Step 6 a size added to a product that already has a saved
  size. A first item is never marked: no saved category, a category without a saved product, or
  a product without a saved size (its starter row, filled or not, and sizes added before its
  first save) all look as they will once saved.
- An optional extra wears a **dashed outline only**: no tag, badge, key line or extra colour.
  Cards switch to a 2px dashed border; a Step 6 size row always carries a 2px border and swaps
  it from transparent to a dashed `--ob-brand` one, so marking a row never moves or resizes it.
- A saved Step 6 size with unsaved changes is not outlined. Only each changed control is
  tinted: a changed input or unit takes the `--ob-brand-soft` fill and a light `--ob-brand`
  border, a changed on/off switch a `--ob-brand-soft` halo. Its cross becomes an ↺ Undo
  button ("Undo changes") that restores the saved values, unless that would leave the
  product with no switched-on size; the cross returns after Undo.
- Marks clear once the step saves. They are visual only, so an extra's accessible name ends with
  "not saved" and an edited saved size's with "unsaved changes". Explanations of why a saved
  item can't be removed stay; there is no "Saved to your store" or "Not saved yet" text.
- Successful Continue advances without a toast. Persistent guidance, limits, retryable read errors,
  submission outcomes, and destructive confirmation dialogs keep their contextual presentation.

## Dashboard editing pages

Managed Setup (`ManagedSetupPage`) sets these; when the guard asks is in
[SESSION.md](./SESSION.md#managed-setup-adminstoresvendoridsetup).

- **Unsaved dot.** A section tab holding unsaved edits shows a small amber dot (`bg-amber-500`)
  after its label. The dot is `aria-hidden`; screen-reader text ", unsaved changes" carries it.
- **Leave without saving?** The guard is a `ConfirmDialog` with `tone="danger"`: **Keep editing**
  cancels, **Discard and leave** is the destructive action. Closing it returns focus to the link
  that asked.
- **Sticky save bar.** Under the section, a translucent white bar with a backdrop blur and the lift
  shadow sticks to the bottom of the viewport (above the bottom navigation below `lg`). It holds
  the section's save note and **Save <section>**, off until the section has loaded and changed. The
  one exception is Delivery on a store with no checkout saved: its shown defaults can be saved
  untouched, and are not unsaved work (no dot, no leave prompt) until edited. A read-only section
  shows an info notice instead and no bar.
- **Toast above the bar.** The bar publishes how far its top sits above the viewport's bottom edge,
  plus a 12px gap, as `--managed-setup-save-bar-lift`; the page's toast viewport lifts by it, so
  feedback never covers the save button.

## Overlays: drawers and dialogs

- **Portalled vendor UI needs the token scope.** Radix and vaul portal their content to `<body>`,
  outside `.vendor-console`, so every `--vc-*` token is undefined there: borders fall back to
  `currentColor` and tints vanish with no error. Put `vendor-portal-scope` on the portalled
  content element (see `ProductDetailsEditor`'s `DrawerContent`); it carries the tokens without
  the console background. The admin dashboard shares the shell (`DashboardShell`) and its
  `.vendor-console` tokens, so its drawers, such as `CategoryEditor`, need the same scope.
- **Animate both sides of a dialog.** Content and backdrop fade in and out together. Content with
  no exit animation vanishes in one frame while its backdrop is still fading, which reads as a
  flicker. Reduced-motion classes need `!` to beat the `data-[state]` animation utilities.
- **One dim over a sheet.** A dialog opened over a vaul drawer uses `ConfirmDialog`'s `overSheet`:
  a lighter scrim, so the two backdrops do not stack, and below 640px a bottom action sheet that
  slides with the drawer's curve.
- Check overlay motion with the frame sampling in
  [TESTING.md](./TESTING.md#browser-checks), at phone width with touch on.

## Loading and error states

### Which loader

| Load | Use |
|------|-----|
| Cold start (session restore, then the route chunk, then the page), an in-shell route chunk not loaded yet, the onboarding wizard's draft restore and step loads | `PageLoader` |
| Content whose shape is known: vendor lists, dashboard tiles and queue, Order detail, Plan, Settings, payments made, share QR, the marketing store list, the wizard's load-more tiles | `Skeleton` |
| A refetch indicator or a small inline value | `Spinner` |
| An action in progress | `Button` with `pending` |
| A failed read | `LoadError` |

### Components

| Component | Import | Notes |
|-----------|--------|-------|
| `PageLoader`, `PageLoaderScreen` | `@/shared/components` | [PageLoader.tsx](../src/shared/components/PageLoader.tsx). Logo mark in a ring; only prop is the screen-reader `label`. `PageLoaderScreen` fills the viewport. The ring uses `--loader-ring` (`#4caf50`, the logo green, not `--primary`) and the logo is inlined so it draws with the ring. The show delay counts from the start of a chain of loaders, so a cold start shows one continuous loader. |
| `Skeleton` | `@/shared/components` | [skeleton.tsx](../src/components/ui/skeleton.tsx). `aria-hidden`; shimmer from `.md-skeleton` in `global.css`. |
| `RowSkeleton` | `@/shared/components/RowSkeleton` | [RowSkeleton.tsx](../src/shared/components/RowSkeleton.tsx). Row placeholders under one status label; screen skeletons such as [PlanSkeleton.tsx](../src/modules/vendor/components/PlanSkeleton.tsx) follow the same pattern. |
| `Spinner`, `Button` `pending` | `@/shared/components` | [ui/index.tsx](../src/shared/components/ui/index.tsx). `pending` disables the button, sets `aria-busy` and adds a decorative spinner before the label. |
| `LoadError` | `@/shared/components` | [LoadError.tsx](../src/shared/components/LoadError.tsx). `role="alert"`; defaults to "Something went wrong" and **Try again** (`onRetry`). `message` and `retryLabel` allow contextual failures/retries, such as optional onboarding images; extra actions go in `children`. |
| `RouteErrorBoundary` | `@/app/router/RouteErrorBoundary` | [RouteErrorBoundary.tsx](../src/app/router/RouteErrorBoundary.tsx). Wraps the routes in [router/index.tsx](../src/app/router/index.tsx); a render error or failed route chunk shows `LoadError`, and Try again reloads the page. |
| `useShowAfterDelay` | `@/shared/hooks/useShowAfterDelay` | [useShowAfterDelay.ts](../src/shared/hooks/useShowAfterDelay.ts). Owns the shared delay, `LOADER_SHOW_DELAY_MS`. |

### Rules

- No visible loader text. Each loading region has one `role="status"` with a screen-reader label;
  skeleton blocks are `aria-hidden`.
- `PageLoader` and `Spinner` appear after about 300 ms; skeletons and a button's pending spinner
  appear at once. No minimum display time.
- Under reduced motion, loaders and skeletons are static.
- A skeleton replaces only the region that is loading; `PageLoader` fills the whole content area.
- A refetch (filter or page change, reload after an action) keeps the current results on screen,
  dimmed and `aria-busy`, with a small `Spinner` near the controls.
- Late secondary UI, such as the vendor shell's plan chip and the marketing header's vendor actions,
  intentionally has no placeholder ([SESSION.md](./SESSION.md#temporary-vendor-header-hint--tempvendor-header-hint)).
- A failed read shows `LoadError`. Billing messages that explain a real state stay as they are.
  Exception: a secondary read beside content that did load (the admin Overview tiles, the admin
  Products counts) shows a short inline "unavailable" note
  with a text **Retry** (`RetryButton` in `src/modules/admin/components/`) that repeats only that
  read. A figure the backend did not send is "Unavailable" without Retry, never 0.
- A spinner inside a button carries no status role. A button that already has a pending label, such
  as "Saving…", keeps it.
