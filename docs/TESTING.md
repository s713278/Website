# Testing

Owns the test tiers, the rules for writing in each, and what this repository deliberately does not
have. [README.md](../README.md) owns the command list and [AGENTS.md](../AGENTS.md) owns the
verification baseline; both link here instead of restating it.

## Tiers

`npm run test` runs all Vitest tiers. The local billing helper has a separate Node HTTP
test command because it binds a loopback socket and reopens a durable store.

| Tier | Environment | Files | Covers |
|------|-------------|-------|--------|
| Logic | node (default) | `src/**/*.test.ts` | Pure domain and presentation logic — onboarding resume, validation, entry routing, payload mapping, wire-to-view-model mappers |
| API client | node | `packages/api-client/src/**/*.test.ts` | Transport: token storage and parsing, single-flight refresh, interceptors, envelope errors |
| Component | jsdom (opt-in per file) | `src/**/*.test.tsx` | React effect lifecycle: what a page fetches, when it refetches, and what it does with the response |

There is **no end-to-end runner**. Full-journey behaviour is still verified by running the app; see
[Browser checks](#browser-checks).

### Environment and network isolation

`vitest.config.ts` starts every worker with `VITE_USE_API=false` and `TZ=UTC`, whatever the shell or
a local `.env` says. A test that needs live mode asks for it with
`configureApiClient({ useApi: true })` and undoes it with `useApi: undefined`.

`src/test/setup.ts` (`setupFiles`) replaces `fetch` and `axios.defaults.adapter` with guards that
reject any unstubbed request, naming its method and URL. `vi.restoreAllMocks()` and
`vi.unstubAllGlobals()` return to the guards. Code under test may catch that rejection, so a test
still asserts the outcome it expects.

### Node's built-in `localStorage`

Node 25 and later define a global `localStorage` that shadows jsdom's and breaks every suite that
touches storage. `vitest.config.ts` starts the workers with `--no-experimental-webstorage` when the
running Node knows the flag, so `npm run test` needs no extra environment.

### Worker cap

`vitest.config.ts` sets `maxWorkers: 6`. At Vitest's default of one worker per core, a 12-core
machine saturated its own CPU: jsdom renders slowed until Testing Library queries passed their 1 s
`findBy*`/`waitFor` default or the 5 s test timeout, and every full run failed 1–3 different tests.
With six workers, five consecutive runs passed in the same ~60 s. Fix a load flake by capping
contention, not by raising a timeout for one file — a larger timeout hides real slowness.

## Browser checks

A UI change is checked in a real browser before anyone is asked to look at it. jsdom has no layout,
animation, touch or on-screen keyboard, so styling, motion and gesture bugs reach it unseen.

1. Start the app in demo mode on a fixed port: `VITE_USE_API=false npx vite --port 5199 --strictPort`.
2. Sign in at `/vendor/login` (or `/login`) with any valid-format 10-digit mobile number and OTP
   `1234`; see [README.md](../README.md#authentication-status).
3. Check each layout the change affects, each in a fresh browser context:
   - Desktop: 1280 × 800.
   - Tablet: 768 × 1024 with `hasTouch: true`.
   - Phone: 390 × 844 with `isMobile: true`, `hasTouch: true` and an iPhone user agent. A plain
     resize to 390 misses touch and mobile code paths; vaul, for one, branches on the user agent.
4. Take a screenshot of every visual change and look at it before reporting.

Motion and gesture bugs need more than a screenshot:

- **Swipes:** send real touch events over CDP (`Input.dispatchTouchEvent`: `touchStart`, a series
  of `touchMove` about 16 ms apart, `touchEnd`). Mouse drags take a different path.
- **Flicker:** sample the opacity and transform of the moving layers in a `requestAnimationFrame`
  loop during the transition. A jump between two frames is the bug, even when the first and last
  frames look right.
- **On-screen keyboard:** Chrome has none. Simulate one by redefining `visualViewport.height` and
  dispatching `resize` on `visualViewport`. Real iOS and Android keyboard timing still needs a
  device.

Playwright needs Chrome installed in the environment that runs it (under WSL:
`sudo npx playwright install --with-deps chrome`, using an absolute `npx` path if `sudo` loses
nvm's `PATH`).

## Local billing helper HTTP test

The helper is the local Razorpay Test stand-in for the backend's billing API that development demo
mode reads. `npm run test:billing-helper` drives it through real loopback HTTP requests with a
temporary store and an injected fake Razorpay client. It checks the plans list and envelope, the
early first fee (upfront addon, `start_at` = T + one month, reads unchanged until capture, repeat
subscribe), an uncaptured fee, cancelling a free-days subscription at T and paying after T with an
immediate start, Stop the plan's immediate cancel and idempotent repeat, Keep shop open's new
period, renewals on the original cycle, `PAST_DUE`, `HALTED` with its cancel, a cancel from outside,
Checkout signature checks with one `PAYMENT_AUTHORIZED` per payment, scenario seeding and switching,
simulated payment outcomes (pending, succeed, fail and delivery, with an injected clock and no
Razorpay writes), a foreign origin and a Razorpay timeout. No test reaches
Razorpay. It is separate from the Vitest app tiers. A sandbox that forbids loopback
listening will report `EPERM`; run it in an environment that permits local sockets.

## Choosing a tier

Push a test as far down as it will go.

- Logic that can be lifted out of a component belongs in a `lib/` module with a node test. Most
  vendor-onboarding rules already live this way.
- Reach for a component test only when the behaviour **is** the React lifecycle — effect re-runs,
  cleanup, teardown ordering, a response arriving after the component moved on. None of that is
  observable without rendering.

## Writing a component test

Opt into the DOM with a docblock on the first line. The default environment stays node, so the
logic suites are never slowed by a DOM they do not touch:

```tsx
// @vitest-environment jsdom
```

Five rules, each with its reason:

1. **Clean up by hand.** Vitest globals are off, so Testing Library's automatic cleanup never
   registers itself. Without an explicit `afterEach(cleanup)` the previous render stays mounted and
   `screen` queries match two copies of the page.

2. **Stub at the `src/shared/api` service seam** with `vi.spyOn` on the exported service object —
   not `vi.mock` of the whole facade, which would also stub helpers like `getErrorMessage` that the
   page imports from that same module.

3. **Stub every request the test causes.** The [network guard](#environment-and-network-isolation)
   rejects an escaped one, which the page may show as an ordinary load failure.

4. **Change the session through `applySession()` / `clearSession()`.** A test that writes to the
   auth store directly takes a path production never takes, and can pass while the real one is
   broken.

5. **Wait for what an effect does.** A `findBy*` resolves on the render that shows an element;
   focus moves and observers built in passive effects can land after it. Assert them inside
   `waitFor`, or the test passes on an idle machine and fails under load.

ESLint enforces part of rules 2 and 4 in test files: `npm run lint` rejects `vi.mock('@/shared/api')`
and `useAuthStore.setState()`.

## Controlling response order

Effect-lifecycle bugs are ordering bugs, so the test has to own the ordering. Hand back promises it
settles itself rather than already-resolved values:

```ts
import { deferred } from '@/test/deferred'

const first = deferred<Order[]>() // { promise, resolve, reject }
```

Resolving them out of order reproduces a stale response landing after the component moved on.
`src/modules/vendor/pages/VendorProductsPage.test.tsx` is the worked example: it locks the
contract that all three vendor pages depend on — a torn-down fetch must not overwrite fresh state.

## StrictMode

`src/main.tsx` wraps the app in `<StrictMode>`, which double-invokes effects **in development
only**. A page that fetches in an effect therefore issues two requests per mount under
`npm run dev`, and one in a production build.

Testing Library does not render in StrictMode, so component tests observe a single invocation. Do
not add an assertion that a page fetches exactly once and then read it as evidence about what the
dev server does — the two measure different things.
