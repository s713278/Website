/** Request options the admin platform services accept. */
export type PlatformRequestConfig = { signal?: AbortSignal }

/** One page of demo matches in the backend's `PaginationResponse` wire shape. `page` is 0-based. */
export function demoPage<T>(matches: readonly T[], query: { page: number; pageSize: number }) {
  const start = query.page * query.pageSize
  return {
    result: matches.slice(start, start + query.pageSize),
    page_number: query.page,
    page_size: query.pageSize,
    total_elements: matches.length,
    total_pages: Math.max(1, Math.ceil(matches.length / query.pageSize)),
  }
}
