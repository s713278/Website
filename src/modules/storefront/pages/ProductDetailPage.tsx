import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ProductDetailPanel } from '@/modules/storefront/components/ProductDetailPanel'
import { StorePageStates } from '@/modules/storefront/components/StorePageStates'
import { useStorePage } from '@/modules/storefront/hooks/useStorePage'
import { ungluedSkuId } from '@/modules/storefront/lib/product-variants'
import { storePath } from '@/modules/storefront/lib/store-paths'
import { useCartStore } from '@/modules/storefront/store/cart-store'
import type { Product } from '@/modules/storefront/types'
import { StoreSubscriptionNotice } from '@/modules/storefront/components/StoreSubscriptionNotice'
import { isStoreClosedForSubscription } from '@/modules/storefront/lib/store-subscription'
import { getErrorMessage, getStorefrontProduct, isApiError } from '@/shared/api'
import { Seo } from '@/shared/seo/Seo'
import { notFoundMetadata } from '@/shared/seo/metadata'
import { seoFromProduct } from '@/shared/seo/store-seo'

export function ProductDetailPage() {
  const { storeId = '', productId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const skuId = searchParams.get('sku')?.trim() ?? ''

  const {
    store,
    loading: storeLoading,
    error: storeError,
    availability,
    reload: reloadStore,
    wrapperRef,
  } = useStorePage(storeId, { network: 'cache-first' })
  const itemCount = useCartStore((s) => s.itemCount(store?.id || storeId))
  const shopClosed = Boolean(store && isStoreClosedForSubscription(store.subscriptionStatus))

  const [product, setProduct] = useState<Product | null>(null)
  const [productLoading, setProductLoading] = useState(true)
  const [productError, setProductError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (shopClosed) {
      setProduct(null)
      setProductError('')
      setProductLoading(false)
      return
    }
    if (storeLoading) return
    if (!store) {
      setProduct(null)
      setProductError('')
      setProductLoading(false)
      return
    }
    if (!storeId || !productId) {
      setProduct(null)
      setProductError('Missing product.')
      setProductLoading(false)
      return
    }

    let cancelled = false
    setProductLoading(true)
    setProductError('')

    void getStorefrontProduct(storeId, productId)
      .then((data) => {
        if (cancelled) return
        setProduct(data)
      })
      .catch((err) => {
        if (cancelled) return
        setProduct(null)
        if (isApiError(err) && err.status === 401) {
          setProductError('This product cannot be loaded right now.')
          return
        }
        setProductError(getErrorMessage(err, 'Could not load product.'))
      })
      .finally(() => {
        if (!cancelled) setProductLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [storeId, productId, shopClosed, store, storeLoading, reloadKey])
  useEffect(() => {
    if (!product || !skuId) return
    const healed = ungluedSkuId(product, skuId)
    if (!healed) return
    const next = new URLSearchParams(searchParams)
    next.set('sku', healed)
    setSearchParams(next, { replace: true })
  }, [product, skuId, searchParams, setSearchParams])

  const loading = shopClosed ? storeLoading : storeLoading || productLoading
  const error = shopClosed ? storeError : storeError || productError

  return (
    <>
      {store && product ? (
        <Seo document={seoFromProduct(store, product, storeId)} />
      ) : !loading ? (
        <Seo document={{ ...notFoundMetadata(), title: 'Product unavailable | MithraDirect' }} />
      ) : null}
    <StorePageStates
      storeId={storeId}
      onRetry={() => {
        reloadStore()
        setReloadKey((k) => k + 1)
      }}
      wrapperRef={wrapperRef}
      loading={loading}
      error={error}
      availability={store || storeLoading ? null : availability}
      ready={shopClosed || Boolean(store && product)}
      loadingLabel="Loading product…"
      emptyTitle="Product unavailable"
      emptyDescription="This product is not available."
      backHref={storePath(storeId)}
    >
      {shopClosed && store ? (
        <StoreSubscriptionNotice store={store} />
      ) : store && product ? (
        <ProductDetailPanel
          store={store}
          product={product}
          cartCount={itemCount}
          preferredSkuId={skuId || undefined}
        />
      ) : null}
    </StorePageStates>
    </>
  )
}
