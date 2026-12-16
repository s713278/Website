import { beforeEach, describe, expect, it } from 'vitest'
import type { ReferencePage } from '@/shared/api'
import {
  categoryReferenceCacheKey,
  readReferenceCache,
  seedCategoryFirstPage,
  writeReferenceCache,
} from './onboarding-catalog-cache'

type Item = { id: number; name: string }

const item = (id: number): Item => ({ id, name: `Type ${id}` })

function page(count: number, overrides: Partial<ReferencePage<Item>> = {}): ReferencePage<Item> {
  return {
    items: Array.from({ length: count }, (_, index) => item(index + 1)),
    pageNumber: 0,
    pageSize: 100,
    totalElements: count,
    totalPages: 1,
    lastPage: true,
    ...overrides,
  }
}

/**
 * The cache is module-level with no reset. It holds 48 keys and drops the oldest, so writing
 * 48 throwaway keys empties every other entry.
 */
function emptyCache() {
  for (let index = 0; index < 48; index++) {
    writeReferenceCache(`test-filler:${index}`, page(1), false)
  }
}

beforeEach(emptyCache)

describe('seedCategoryFirstPage', () => {
  const key = categoryReferenceCacheKey('account')

  it('files a read that holds the whole catalog, every category of it', () => {
    seedCategoryFirstPage('account', page(14))

    expect(readReferenceCache<Item>(key)).toEqual({ items: page(14).items, pageNumber: 0, lastPage: true })
    expect(readReferenceCache<Item>(categoryReferenceCacheKey('sample'))).toBeNull()
  })

  it('never replaces a page Step 4 already holds', () => {
    writeReferenceCache(key, page(2, { lastPage: false }), false)

    seedCategoryFirstPage('account', page(14))

    expect(readReferenceCache<Item>(key)?.items).toEqual([item(1), item(2)])
  })

  it('ignores a page that is not page 0', () => {
    seedCategoryFirstPage('account', page(14, { pageNumber: 1 }))

    expect(readReferenceCache<Item>(key)).toBeNull()
  })

  it('ignores a partial read, whose missing categories Step 4 would otherwise skip', () => {
    seedCategoryFirstPage('account', page(100, { totalElements: 118, totalPages: 2, lastPage: false }))

    expect(readReferenceCache<Item>(key)).toBeNull()
  })
})
