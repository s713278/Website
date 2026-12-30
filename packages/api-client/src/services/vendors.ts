import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../client/http';
import type { ApiEnvelope, RequestConfig } from '../client/types';
import type { components, operations } from '../schema';

type HomeQuery = operations['getHomePageData']['parameters']['query'];
export type VendorListQuery = NonNullable<operations['getAllVendors']['parameters']['query']>;
export type VendorCustomerQuery = Omit<
  NonNullable<operations['getVendorCustomers']['parameters']['query']>,
  'mobile'
> & {
  /** Optional mobile number to filter customers. Accepts digits string or number on the query string. */
  mobile?: number | string;
};

/** Vendor profile + catalog assignment (tag 07) + public listing (tag 02) */
export const vendorsService = {
  /** Every vendor, or those matching `search_key` (business name, phone number or id); ADMIN. */
  list: (params: VendorListQuery = {}, config: Pick<RequestConfig, 'signal'> = {}) =>
    apiGet<ApiEnvelope>('/v1/vendors/', { ...config, params }),
  create: (body: Record<string, unknown>, config: Pick<RequestConfig, 'signal'> = {}) =>
    apiPost<ApiEnvelope>('/v1/vendors/', body, config),
  getById: (vendorId: number | string, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}`, config),
  update: (vendorId: number | string, body: Record<string, unknown>) =>
    apiPut<ApiEnvelope>(`/v1/vendors/${vendorId}`, body),
  getByMobile: (params?: Record<string, unknown>) =>
    apiGet<ApiEnvelope>('/v1/vendors/search', { params }),
  patchStatus: (vendorId: number | string, body: Record<string, unknown>) =>
    apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/vendor_status`, body),
  patchApproval: (vendorId: number | string, body: Record<string, unknown>) =>
    apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/approval_status`, body),
  addLegalDetails: (vendorId: number | string, body: Record<string, unknown>) =>
    apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/legal_details`, body),

  updateBusinessType: (
    vendorId: number | string,
    body: components['schemas']['VendorBusinessTypeRequest'],
  ) => apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/business-type`, body),
  getContext: (vendorId: number | string, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/context`, config),
  saveStorefront: (
    vendorId: number | string,
    body: components['schemas']['SaveStorefrontConfigRequest'],
  ) => apiPut<ApiEnvelope>(`/v1/vendors/${vendorId}/storefront`, body),
  goLive: (vendorId: number | string) =>
    apiPost<ApiEnvelope>(`/v1/vendors/${vendorId}/go-live`),

  getCheckoutOptions: (vendorId: number | string, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/checkout_options`, config),
  saveCheckoutOptions: (
    vendorId: number | string,
    body: components['schemas']['SaveVendorDeliveryConfigRequest'],
  ) => apiPut<ApiEnvelope>(`/v1/vendors/${vendorId}/checkout_options`, body),

  getProducts: (vendorId: number | string, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/products`, { ...config, skipAuth: true }),
  /** Public by default; the vendor console passes `skipAuth: false` to read its own catalog. */
  getProductSkus: (
    vendorId: number | string,
    config?: Pick<RequestConfig, 'signal' | 'params' | 'skipAuth'>,
  ) => apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/products/skus`, { skipAuth: true, ...config }),
  searchSkus: (
    vendorId: number | string,
    queryOrParams?: string | { keyword?: string; page_number?: number; page_size?: number },
  ) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/skus/search`, {
      skipAuth: true,
      params:
        typeof queryOrParams === 'string'
          ? queryOrParams
            ? { keyword: queryOrParams }
            : undefined
          : queryOrParams,
    }),
  /** Vendor product details; `productId` is the vendor product id (`getVendorProductDetails`). */
  getProduct: (
    vendorId: number | string,
    productId: number | string,
    config?: Pick<RequestConfig, 'signal'>,
  ) => apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/products/${productId}`, config),
  /** PDP — GET /v1/vendors/products/{product_id}/skus/{sku_id} (`fetchSkuDetails`). */
  getSkuDetails: (productId: number | string, skuId: number | string) =>
 apiGet<ApiEnvelope>(`/v1/vendors/products/${productId}/skus/${skuId}`, { skipAuth: true }),
  /** Description and/or features of a vendor product; omitted fields are unchanged (`updateVendorProduct`). */
  updateProduct: (
    vendorId: number | string,
    productId: number | string,
    // The generated `JsonNode` is `Record<string, never>`; the contract accepts any object or array.
    body: Omit<components['schemas']['UpdateVendorProductRequest'], 'features'> & {
      features?: Record<string, unknown> | unknown[] | null
    },
  ) => apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/products/${productId}`, body),
  assignProducts: (
    vendorId: number | string,
    body: components['schemas']['AssignProductsRequest'],
  ) => apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/assign/products`, body),
  unassignProducts: (
    vendorId: number | string,
    body: operations['unAssignProducts']['requestBody']['content']['application/json'],
  ) =>
    apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/delete/products`, body),

  createSku: (
    vendorId: number | string,
    body: components['schemas']['ItemSkuCreateRequest'],
  ) => apiPost<ApiEnvelope>(`/v1/vendors/${vendorId}/skus`, body),
  getSku: (vendorId: number | string, skuId: number | string) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/skus/${skuId}`),
  updateSku: (
    vendorId: number | string,
    skuId: number | string,
    body: components['schemas']['SkuInfoUpdateRequest'],
  ) =>
    apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/skus/${skuId}`, body),
  deleteSku: (vendorId: number | string, skuId: number | string) =>
    apiDelete<ApiEnvelope>(`/v1/vendors/${vendorId}/skus/${skuId}`),

  getCategories: (vendorId: number | string, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/categories`, config),
  assignCategories: (
    vendorId: number | string,
    body: components['schemas']['AssignCategoriesRequest'],
  ) => apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/categories`, body),

  getServiceArea: (vendorId: number | string) =>
    apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/geo/service_area`),
  updateServiceArea: (vendorId: number | string, body: Record<string, unknown>) =>
    apiPatch<ApiEnvelope>(`/v1/vendors/${vendorId}/geo/service_area`, body),

  getCustomers: (
    vendorId: number | string,
    params: VendorCustomerQuery = {},
    config: Pick<RequestConfig, 'signal'> = {},
  ) => apiGet<ApiEnvelope>(`/v1/vendors/${vendorId}/customers`, { ...config, params }),
  createCustomers: (vendorId: number | string, body: unknown) =>
    apiPost<ApiEnvelope>(`/v1/vendors/${vendorId}/customers`, body),
  inviteCustomer: (vendorId: number | string, body: Record<string, unknown>) =>
    apiPost<ApiEnvelope>(`/v1/vendors/${vendorId}/customers/invite`, body),

  searchByServiceArea: (serviceArea: string) =>
    apiGet<ApiEnvelope>(`/v1/vendors/search/${encodeURIComponent(serviceArea)}`, { skipAuth: true }),
  searchByKeyword: (params?: Record<string, unknown>) =>
    apiGet<ApiEnvelope>('/v1/vendors/search/keyword', { skipAuth: true, params }),
  searchShops: (params?: Record<string, unknown>, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>('/v1/vendors/shops', { ...config, skipAuth: true, params }),
  categoriesByZip: (params?: Record<string, unknown>) =>
    apiGet<ApiEnvelope>('/v1/vendors/categories', { skipAuth: true, params }),
  home: (params: HomeQuery, config?: Pick<RequestConfig, 'signal'>) =>
    apiGet<ApiEnvelope>('/v1/home', { ...config, skipAuth: true, params }),
};
