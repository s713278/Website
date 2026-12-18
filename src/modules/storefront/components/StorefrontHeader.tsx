import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, Phone, Search, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canShopAsCustomer } from '@/app/router/role-home'
import { canHoldCart, customerLoginLink } from '@/modules/storefront/lib/cart-nav'
import { storeContactHeaderProps } from '@/modules/storefront/lib/store-contact'
import { storeOwnerWhatsAppDigits } from '@/modules/storefront/lib/store-owner-whatsapp'
import {
  isStoreContactPath,
  storeBackFallback,
  storeCartPath,
  storeOrdersPath,
  storeContactPath,
  storePath,
  storeSearchPath,
} from '@/modules/storefront/lib/store-paths'
import { isLiveApi } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { Store } from '@/modules/storefront/types'
import { AccountMenu, CartButton, HeaderButton } from '@/shared/components'
import { StoreBrandLogo } from './StoreBrandLogo'
import { StoreOwnerWhatsApp } from './StoreOwnerWhatsApp'

type StorefrontHeaderProps = {
  store?: Store | null
  /** When the shop record is still loading. */
  storeId?: string
  /** Fallback name while the shop record is still loading. */
  storeName?: string
  storeLoading?: boolean
  cartCount?: number
  searchOpen?: boolean
  /** Shop home only. Other pages open the shop search. */
  onToggleSearch?: () => void
  onBack?: () => void
}

const BACK_BUTTON_CLASS =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 sm:size-10'

function ContactUsLink({ href, active }: { href: string; active: boolean }) {
  return (
    <Link
      to={href}
      aria-current={active ? 'page' : undefined}
      aria-label="Contact us"
      // Below sm an icon, so the shop name keeps its room beside Sign in.
      className={cn(
        'relative inline-flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition sm:h-10 sm:w-auto sm:px-3.5',
        active
          ? 'bg-[var(--store-theme,var(--md-green-800))] text-white ring-2 ring-[var(--store-theme,var(--md-green-700))]/35 ring-offset-2 ring-offset-white'
          : 'bg-[var(--store-theme,var(--md-green-700))] text-white hover:opacity-90',
      )}
    >
      <Phone className="size-[1.125rem] sm:hidden" strokeWidth={1.75} aria-hidden />
      <span className="hidden sm:inline">Contact us</span>
    </Link>
  )
}

function AccountControl({
  loginTo,
  loginState,
  ordersHref,
}: {
  loginTo: string
  loginState: { from: string; shopName?: string; shopLogoUrl?: string }
  ordersHref?: string
}) {
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const from = `${location.pathname}${location.search}`
  const signInState = { ...loginState, from }

  if (!canShopAsCustomer(user)) {
    return (
      // Below sm an outlined icon, so the shop name keeps its room; the label stays for screen readers.
      <HeaderButton
        to={loginTo}
        state={signInState}
        emphasis="secondary"
        className="max-sm:!size-9 max-sm:!border-0 max-sm:!bg-transparent max-sm:!px-0 max-sm:!shadow-none max-sm:text-slate-800"
      >
        <User className="size-[1.125rem] sm:hidden" strokeWidth={1.75} aria-hidden />
        <span className="max-sm:sr-only">Sign in</span>
      </HeaderButton>
    )
  }

  return (
    <AccountMenu
      // Without a store there is no store's orders page, so an administrator keeps Dashboard.
      onStorefront={ordersHref !== undefined}
      ordersHref={ordersHref}
      className="!bg-transparent text-slate-800 hover:!bg-transparent"
    />
  )
}

function HeaderActions({
  contact,
  searchOpen,
  onToggleSearch,
  cartCount = 0,
  cartHref = '/cart',
  storeId,
  storeName,
  logoUrl,
}: {
  contact: ReactNode
  searchOpen: boolean
  onToggleSearch: () => void
  cartCount?: number
  cartHref?: string
  storeId?: string | null
  storeName?: string
  logoUrl?: string
}) {
  const user = useAuthStore((s) => s.user)
  const shop = { name: storeName, logoUrl }
  const ordersHref = storeId ? storeOrdersPath(storeId) : undefined
  const login = customerLoginLink(storeId ? storePath(storeId) : '/', shop)
  const account = (
    <AccountControl loginTo={login.to} loginState={login.state} ordersHref={ordersHref} />
  )
  // Search first and the cart last. Sign in sits before Contact us; the account menu sits after it.
  const signedIn = canShopAsCustomer(user)

  return (
    <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
      <button
        type="button"
        onClick={onToggleSearch}
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-800 transition hover:bg-transparent sm:size-10',
          searchOpen && 'text-slate-950',
        )}
        aria-label={searchOpen ? 'Close search' : 'Search products'}
        aria-pressed={searchOpen}
      >
        <Search className="size-5 sm:size-[1.125rem]" strokeWidth={1.75} />
      </button>

      {signedIn ? null : account}
      {contact}
      {signedIn ? account : null}

      {/* A live guest or vendor session cannot hold a cart; Sign in beside it is their way in. */}
      {canHoldCart(user) ? (
        <CartButton
          to={cartHref}
          count={cartCount}
          className="!bg-transparent text-slate-800 hover:!bg-transparent"
        />
      ) : null}
    </div>
  )
}

/** Shop header — pass `store`. Only the shop home overrides search. */
export function StorefrontHeader({
  store,
  storeId: storeIdProp,
  storeName: storeNameProp,
  storeLoading = false,
  cartCount = 0,
  searchOpen = false,
  onToggleSearch,
  onBack,
}: StorefrontHeaderProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const shopId = store?.id ?? storeIdProp
  const storeName = store?.name ?? storeNameProp ?? 'Store'
  const place = store?.location?.trim() || undefined
  const logoUrl = store?.theme?.logoImage
  const cartHref = shopId ? storeCartPath(shopId) : '/cart'
  const shopHref = shopId ? storePath(shopId) : '/'
  const contactActive = isStoreContactPath(location.pathname)
  const { contactHref } = storeContactHeaderProps(store)
  const publishedContactHref =
    contactHref ?? (shopId && isLiveApi() ? storeContactPath(shopId) : undefined)
  const ownerWhatsApp = storeOwnerWhatsAppDigits(store)
  const backTo = storeBackFallback(`${location.pathname}${location.search}`)

  function goBack() {
    // A fresh visit has nothing behind it. Replace so Back does not return to this shop.
    if (location.key === 'default') {
      if (backTo) navigate(backTo, { replace: true })
      return
    }
    navigate(-1)
  }

  const handleSearch =
    onToggleSearch ??
    (() => {
      if (shopId) navigate(storeSearchPath(shopId))
    })

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/95 shadow-sm backdrop-blur-sm">
        <div className="store-shell-inner overflow-visible max-sm:!px-3">
          <div
            className={cn(
              'flex min-w-0 items-center gap-2 sm:gap-3 lg:gap-6',
              // A place line sits under the name, so the bar can grow. Without one it stays the usual height.
              place ? 'min-h-16 py-1.5 lg:min-h-[4.5rem]' : 'h-16 lg:h-[4.5rem]',
            )}
          >
            {searchOpen ? (
              <button
                type="button"
                onClick={handleSearch}
                className={BACK_BUTTON_CLASS}
                aria-label="Go back"
              >
                <ChevronLeft className="size-6" strokeWidth={1.75} />
              </button>
            ) : onBack ? (
              <button
                type="button"
                onClick={onBack}
                className={BACK_BUTTON_CLASS}
                aria-label="Go back"
              >
                <ChevronLeft className="size-6" strokeWidth={1.75} />
              </button>
            ) : backTo ? (
              <button type="button" onClick={goBack} className={BACK_BUTTON_CLASS} aria-label="Go back">
                <ChevronLeft className="size-6" strokeWidth={1.75} />
              </button>
            ) : null}

            <Link
              to={shopHref}
              onClick={(event) => {
                if (!onBack) return
                event.preventDefault()
                onBack()
              }}
              className="flex min-w-0 flex-1 items-center overflow-hidden lg:min-w-[220px] lg:flex-none"
            >
              <StoreBrandLogo
                storeName={storeName}
                logoUrl={logoUrl}
                location={place}
                pending={storeLoading && !logoUrl}
                variant="full"
              />
            </Link>

            <HeaderActions
              contact={
                publishedContactHref ? (
                  <ContactUsLink href={publishedContactHref} active={contactActive} />
                ) : null
              }
              searchOpen={searchOpen}
              onToggleSearch={handleSearch}
              cartCount={cartCount}
              cartHref={cartHref}
              storeId={shopId}
              storeName={storeName}
              logoUrl={logoUrl}
            />
          </div>
        </div>
      </header>
      {ownerWhatsApp ? (
        <StoreOwnerWhatsApp
          phoneDigits={ownerWhatsApp}
          storeName={storeName}
          storeId={shopId}
        />
      ) : null}
    </>
  )
}
