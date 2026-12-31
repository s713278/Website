import { lazy, Suspense, useState, type ComponentType } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { RootLayout } from '@/app/layouts'
import { ProtectedRoute } from '@/app/router/ProtectedRoute'
import { RouteErrorBoundary } from '@/app/router/RouteErrorBoundary'
import {
  loadManagedSetupPage,
  loadManagedStoreShell,
  loadVendorCustomersPage,
  loadVendorOrderDetailPage,
  loadVendorOrdersPage,
  loadVendorOverviewPage,
  loadVendorPlanPage,
  loadVendorProductsPage,
  loadVendorSettingsPage,
  loadVendorShell,
  loadVendorStorefrontPage,
  loadVendorSubscriptionsPage,
  preloadVendorPage,
  type PageChunk,
} from '@/app/router/vendor-dashboard-chunks'
import { MarketingLayout } from '@/modules/marketing/components/MarketingLayout'
import { MarketingHomePage } from '@/modules/marketing/pages/MarketingHomePage'
import { MarketingAboutPage } from '@/modules/marketing/pages/MarketingAboutPage'
import { MarketingContactPage } from '@/modules/marketing/pages/MarketingContactPage'
import { MarketingFaqPage } from '@/modules/marketing/pages/MarketingFaqPage'
import { MarketingFeaturesPage } from '@/modules/marketing/pages/MarketingFeaturesPage'
import { MarketingPricingPage } from '@/modules/marketing/pages/MarketingPricingPage'
import { DemoStoresPage } from '@/modules/marketing/pages/DemoStoresPage'
import { NotFoundPage } from '@/modules/marketing/pages/NotFoundPage'
import { RouteSeo } from '@/shared/seo/RouteSeo'
import { StorefrontLayout } from '@/modules/storefront/components'
import { CartPage } from '@/modules/storefront/pages/CartPage'
import { CheckoutPage } from '@/modules/storefront/pages/CheckoutPage'
import { LocationMapPage } from '@/modules/storefront/pages/LocationMapPage'
import { OrderDetailPage } from '@/modules/storefront/pages/OrderDetailPage'
import { OrderSuccessPage } from '@/modules/storefront/pages/OrderSuccessPage'
import { OrdersPage } from '@/modules/storefront/pages/OrdersPage'
import { ProductDetailPage } from '@/modules/storefront/pages/ProductDetailPage'
import { StoreContactPage } from '@/modules/storefront/pages/StoreContactPage'
import { StoreDetailPage } from '@/modules/storefront/pages/StoreDetailPage'
import { StoreListPage } from '@/modules/storefront/pages/StoreListPage'
import { LoginPage } from '@/shared/auth/pages/LoginPage'
import { RegisterPage } from '@/shared/auth/pages/RegisterPage'
import { VendorLoginPage } from '@/shared/auth/pages/VendorLoginPage'
import { PageLoader, PageLoaderScreen } from '@/shared/components'

const VendorShell = lazy(() => {
  // The first page's chunk downloads alongside the shell's instead of after the account read.
  preloadVendorPage(window.location.pathname)
  return loadVendorShell().then((module) => ({
    default: module.VendorShell,
  }))
})

const ManagedStoreShell = lazy(() => {
  preloadVendorPage(window.location.pathname)
  return loadManagedStoreShell().then((module) => ({
    default: module.ManagedStoreShell,
  }))
})

/**
 * An in-shell page that renders at once when its chunk has already arrived. A `lazy()` page
 * suspends on its first render even then, which shows a loader for a beat.
 *
 * Each page has its own boundary: the router navigates in a transition, which keeps the previous
 * page on screen under the new address while only an already shown boundary can catch the load.
 */
function shellPage<M>(load: PageChunk<M>, pick: (module: M) => ComponentType) {
  const LazyPage = lazy(() => load().then((module) => ({ default: pick(module) })))
  return function ShellPage() {
    // Chosen once per instance: switching from the lazy page to the loaded one would remount it.
    const [Page] = useState<ComponentType>(() => {
      const module = load.loaded()
      return module ? pick(module) : LazyPage
    })
    return (
      <Suspense fallback={<PageLoader />}>
        <Page />
      </Suspense>
    )
  }
}

const AdminShell = lazy(() =>
  import('@/modules/admin/components/AdminShell').then((module) => ({ default: module.AdminShell })),
)
const AdminProductsPage = lazy(() =>
  import('@/modules/admin/pages/AdminProductsPage').then((module) => ({ default: module.AdminProductsPage })),
)
const AdminCategoriesPage = lazy(() =>
  import('@/modules/admin/pages/AdminCategoriesPage').then((module) => ({ default: module.AdminCategoriesPage })),
)
const AdminOverviewPage = lazy(() =>
  import('@/modules/admin/pages/AdminOverviewPage').then((module) => ({ default: module.AdminOverviewPage })),
)
const AdminVendorsPage = lazy(() =>
  import('@/modules/admin/pages/AdminVendorsPage').then((module) => ({ default: module.AdminVendorsPage })),
)
const AdminCatalogImportPage = lazy(() =>
  import('@/modules/admin/pages/AdminCatalogImportPage').then((module) => ({ default: module.AdminCatalogImportPage })),
)
const AdminVendorCreatePage = lazy(() =>
  import('@/modules/admin/pages/AdminVendorCreatePage').then((module) => ({ default: module.AdminVendorCreatePage })),
)

const VendorOverviewPage = shellPage(loadVendorOverviewPage, (module) => module.VendorOverviewPage)
const VendorOrdersPage = shellPage(loadVendorOrdersPage, (module) => module.VendorOrdersPage)
const VendorOrderDetailPage = shellPage(loadVendorOrderDetailPage, (module) => module.VendorOrderDetailPage)
const VendorSubscriptionsPage = shellPage(loadVendorSubscriptionsPage, (module) => module.VendorSubscriptionsPage)
const VendorCustomersPage = shellPage(loadVendorCustomersPage, (module) => module.VendorCustomersPage)
const VendorProductsPage = shellPage(loadVendorProductsPage, (module) => module.VendorProductsPage)
const VendorPlanPage = shellPage(loadVendorPlanPage, (module) => module.VendorPlanPage)
const VendorBillingPreviewPage = import.meta.env.DEV
  ? lazy(() => import('@/modules/vendor/pages/VendorBillingPreviewPage').then((module) => ({ default: module.VendorBillingPreviewPage })))
  : null
const VendorStorefrontPage = shellPage(loadVendorStorefrontPage, (module) => module.VendorStorefrontPage)
const VendorSettingsPage = shellPage(loadVendorSettingsPage, (module) => module.VendorSettingsPage)
const ManagedSetupPage = shellPage(loadManagedSetupPage, (module) => module.ManagedSetupPage)
const VendorOnboardingPage = lazy(() =>
  import('@/modules/vendor/pages/VendorOnboardingPage').then((module) => ({
    default: module.VendorOnboardingPage,
  })),
)
const VendorOnboardingPreviewPage = lazy(() =>
  import('@/modules/vendor/pages/VendorOnboardingPreviewPage').then((module) => ({
    default: module.VendorOnboardingPreviewPage,
  })),
)

export function AppRouter() {
  return (
    <BrowserRouter>
      <RouteErrorBoundary>
        <RouteSeo />
        <Routes>
          {VendorBillingPreviewPage ? (
            <Route path="dev/vendor-billing" element={<Suspense fallback={<PageLoaderScreen />}><VendorBillingPreviewPage /></Suspense>} />
          ) : null}
          {/* Local-only vendor onboarding prototype: outside auth guards, with its shared public header owned by the page. */}
          <Route path="onboarding" element={<Suspense fallback={<PageLoaderScreen />}><VendorOnboardingPage /></Suspense>} />
          <Route path="onboarding/preview/:draftSlug" element={<Suspense fallback={<PageLoaderScreen />}><VendorOnboardingPreviewPage /></Suspense>} />

          {/* Vendor dashboard — its own chrome, outside the customer header and cart. */}
          <Route element={<ProtectedRoute roles={['vendor']} />}>
            <Route
              path="vendor"
              element={
                <Suspense fallback={<PageLoaderScreen />}>
                  <VendorShell />
                </Suspense>
              }
            >
              <Route index element={<VendorOverviewPage />} />
              <Route path="orders" element={<VendorOrdersPage />} />
              <Route path="orders/subscriptions" element={<VendorSubscriptionsPage />} />
              <Route path="orders/:orderId" element={<VendorOrderDetailPage />} />
              <Route path="customers" element={<VendorCustomersPage />} />
              <Route path="products" element={<VendorProductsPage />} />
              <Route path="plan" element={<VendorPlanPage />} />
              <Route path="storefront" element={<VendorStorefrontPage />} />
              <Route path="settings" element={<VendorSettingsPage />} />
            </Route>
          </Route>

          {/* Admin dashboard — the shared dashboard chrome with the admin navigation. */}
          <Route element={<ProtectedRoute roles={['admin']} />}>
            <Route
              path="admin"
              element={
                <Suspense fallback={<PageLoaderScreen />}>
                  <AdminShell />
                </Suspense>
              }
            >
              <Route index element={<Navigate to="overview" replace />} />
              <Route path="overview" element={<AdminOverviewPage />} />
              <Route path="categories" element={<AdminCategoriesPage />} />
              <Route path="products" element={<AdminProductsPage />} />
              <Route path="vendors" element={<AdminVendorsPage />} />
              <Route path="vendors/new" element={<AdminVendorCreatePage />} />
              <Route path="vendors/catalog" element={<AdminCatalogImportPage />} />
              <Route path="vendors/catalog/:vendorId" element={<AdminCatalogImportPage />} />
            </Route>
            <Route
              path="admin/stores/:vendorId"
              element={
                <Suspense fallback={<PageLoaderScreen />}>
                  <ManagedStoreShell />
                </Suspense>
              }
            >
              <Route index element={<Navigate to="overview" replace />} />
              <Route path="overview" element={<VendorOverviewPage />} />
              <Route path="orders" element={<VendorOrdersPage />} />
              <Route path="orders/subscriptions" element={<VendorSubscriptionsPage />} />
              <Route path="orders/:orderId" element={<VendorOrderDetailPage />} />
              <Route path="customers" element={<VendorCustomersPage />} />
              <Route path="products" element={<VendorProductsPage />} />
              <Route path="storefront" element={<VendorStorefrontPage />} />
              <Route path="settings" element={<VendorSettingsPage />} />
              <Route path="setup" element={<ManagedSetupPage />} />
              <Route path="*" element={<Navigate to="../overview" relative="route" replace />} />
            </Route>
          </Route>

          {/* Marketing homepage — own chrome matching brand landing */}
          <Route element={<MarketingLayout />}>
            <Route index element={<MarketingHomePage />} />
            <Route path="about" element={<MarketingAboutPage />} />
            <Route path="features" element={<MarketingFeaturesPage />} />
            <Route path="pricing" element={<MarketingPricingPage />} />
            <Route path="faq" element={<MarketingFaqPage />} />
            <Route path="contact" element={<MarketingContactPage />} />
            <Route path="stores" element={<StoreListPage />} />
            <Route path="demo-stores" element={<DemoStoresPage />} />
          </Route>

          <Route path="login" element={<LoginPage />} />
          <Route path="vendor/login" element={<VendorLoginPage />} />
          <Route path="register" element={<RegisterPage />} />

          <Route element={<StorefrontLayout />}>
            <Route path="stores/:storeId" element={<StoreDetailPage />} />
            <Route path="stores/:storeId/contact" element={<StoreContactPage />} />
            <Route path="stores/:storeId/products/:productId" element={<ProductDetailPage />} />
            <Route path="stores/:storeId/cart" element={<CartPage />} />
            <Route path="stores/:storeId/location" element={<LocationMapPage />} />
            <Route path="stores/:storeId/checkout" element={<CheckoutPage />} />
            <Route path="stores/:storeId/orders/:orderId/success" element={<OrderSuccessPage />} />
            <Route path="stores/:storeId/orders/:orderId" element={<OrderDetailPage />} />
            <Route path="stores/:storeId/orders" element={<OrdersPage />} />
          </Route>

          <Route element={<RootLayout />}>
            <Route path="cart" element={<CartPage />} />
            <Route element={<ProtectedRoute roles={['customer']} />}>
              <Route path="checkout" element={<CheckoutPage />} />
              <Route path="orders" element={<OrdersPage />} />
            </Route>

            <Route path="home" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </RouteErrorBoundary>
    </BrowserRouter>
  )
}
