import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../client/http";
import type { ApiEnvelope, RequestConfig } from "../client/types";
import type { components, operations } from "../schema";

export type BusinessTypeQuery = NonNullable<
    operations["getBusinessTypes"]["parameters"]["query"]
>;
export type CategoryQuery = NonNullable<
    operations["getCategories"]["parameters"]["query"]
>;
export type ProductsByCategoryQuery = NonNullable<
    operations["getProductsByCategory"]["parameters"]["query"]
>;

export type PublicCatalogRequestConfig = Pick<RequestConfig, "signal">;
/** The fields a category update sends; `image_path` is read-only (400 if sent). */
export type CategoryUpdateBody = Pick<
    components["schemas"]["CategoryDTO"],
    "name" | "business_type_id" | "description" | "icon"
>;
export type CatalogProductStatsQuery = NonNullable<
    operations["getCatalogProductStats"]["parameters"]["query"]
>;

/**
 * The platform product PATCH body the admin editor sends. The generated `ProductDTO` types
 * features as `JsonNode` (`Record<string, never>`) and omits the `features` alias the contract
 * accepts; `image_path` is refused (400), so it is not offered.
 */
export type PlatformProductUpdate = {
    description?: string;
    features?: Record<string, unknown> | unknown[] | null;
};

/** Platform catalog (tag 11) */
export const catalogService = {
    getBusinessTypes: (
        params: BusinessTypeQuery = {},
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiGet<ApiEnvelope>("/v1/business-types/", {
            ...config,
            params,
            skipAuth: true,
        }),
    getCategories: (
        params: CategoryQuery = {},
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiGet<ApiEnvelope>("/v1/categories/", {
            ...config,
            params,
            skipAuth: true,
        }),
    getCategoriesGrouped: () =>
        apiGet<ApiEnvelope>("/v1/categories/grouped", { skipAuth: true }),
    createCategory: (body: Record<string, unknown>) =>
        apiPost<ApiEnvelope>("/v1/categories/", body),
    getCategory: (categoryId: number | string) =>
        apiGet<ApiEnvelope>(`/v1/categories/${categoryId}`, { skipAuth: true }),
    updateCategory: (
        categoryId: number | string,
        body: Record<string, unknown>,
    ) => apiPatch<ApiEnvelope>(`/v1/categories/${categoryId}`, body),
    deleteCategory: (categoryId: number | string) =>
        apiDelete<ApiEnvelope>(`/v1/categories/${categoryId}`),

    getProductsByCategory: (
        categoryId: number | string,
        params: ProductsByCategoryQuery = {},
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiGet<ApiEnvelope>(`/v1/categories/${categoryId}/products`, {
            ...config,
            params,
            skipAuth: true,
        }),
    searchProducts: (
        categoryId: number | string,
        params?: Record<string, unknown>,
    ) =>
        apiGet<ApiEnvelope>(`/v1/categories/${categoryId}/products/search`, {
            skipAuth: true,
            params,
        }),
    addProduct: (categoryId: number | string, body: Record<string, unknown>) =>
        apiPost<ApiEnvelope>(`/v1/categories/${categoryId}/products/`, body),
    getProduct: (categoryId: number | string, productId: number | string) =>
        apiGet<ApiEnvelope>(
            `/v1/categories/${categoryId}/products/${productId}`,
            { skipAuth: true },
        ),
    updateProduct: (
        categoryId: number | string,
        productId: number | string,
        body: Record<string, unknown>,
    ) =>
        apiPatch<ApiEnvelope>(
            `/v1/categories/${categoryId}/products/${productId}`,
            body,
        ),
    deleteProduct: (categoryId: number | string, productId: number | string) =>
        apiDelete<ApiEnvelope>(
            `/v1/categories/${categoryId}/products/${productId}`,
        ),
    updateProductImage: (
        categoryId: number | string,
        productId: number | string,
        body: unknown,
    ) =>
        apiPut<ApiEnvelope>(
            `/v1/categories/${categoryId}/products/${productId}/image`,
            body,
        ),
};

/**
 * Platform catalog reads for the admin dashboard. Unlike `catalogService`'s public reads, these
 * send the session's token: the contract scopes them to ADMIN / CUSTOMER_CARE.
 */
export const platformCatalogService = {
    listCategories: (
        params: CategoryQuery = {},
        config: PublicCatalogRequestConfig = {},
    ) => apiGet<ApiEnvelope>("/v1/categories/", { ...config, params }),
    listProducts: (
        categoryId: number | string,
        params: ProductsByCategoryQuery = {},
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiGet<ApiEnvelope>(`/v1/categories/${categoryId}/products`, {
            ...config,
            params,
        }),
    getProductStats: (
        params: CatalogProductStatsQuery = {},
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiGet<ApiEnvelope>("/v1/categories/products/stats", {
            ...config,
            params,
        }),
    /** `fetchProductInfo`: ADMIN only, unlike the list, stats and upload. */
    getProduct: (
        categoryId: number | string,
        productId: number | string,
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiGet<ApiEnvelope>(
            `/v1/categories/${categoryId}/products/${productId}`,
            config,
        ),
    /** `updateProduct`: partial; features replace the stored set, and `{}` clears it. */
    updateProduct: (
        categoryId: number | string,
        productId: number | string,
        body: PlatformProductUpdate,
    ) =>
        apiPatch<ApiEnvelope>(
            `/v1/categories/${categoryId}/products/${productId}`,
            body,
        ),
    /** `uploadProductImage`: multipart `file`, keyed by the platform product id. */
    uploadProductImage: (
        productId: number | string,
        body: FormData,
        config: PublicCatalogRequestConfig = {},
    ) =>
        apiPost<ApiEnvelope>(
            `/v1/catalog/products/${productId}/image`,
            body,
            config,
        ),
    getCategory: (
        categoryId: number | string,
        config: PublicCatalogRequestConfig = {},
    ) => apiGet<ApiEnvelope>(`/v1/categories/${categoryId}`, config),
    /** Multipart `file`; JPEG, PNG, WebP or GIF up to 1 MB. Answers with `data.image_url`. */
    uploadCategoryImage: (categoryId: number | string, body: FormData) =>
        apiPost<ApiEnvelope>(`/v1/catalog/categories/${categoryId}/image`, body),
    updateCategory: (categoryId: number | string, body: CategoryUpdateBody) =>
        apiPatch<ApiEnvelope>(`/v1/categories/${categoryId}`, body),
};
