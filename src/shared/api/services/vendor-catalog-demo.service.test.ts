import { getHttp } from '@mithra/api-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_MEASUREMENT_CATALOG } from '@/modules/vendor/data/onboarding-measurement-sample'
import { resetDemoState } from '../fixtures/demo-state'
import { platformCategoriesService } from './platform-categories.service'
import { platformProductsService } from './platform-products.service'
import { vendorImagesService } from './vendor-images.service'
import { vendorOnboardingService as setup } from './vendor-onboarding.service'
import { vendorProductsService } from './vendor-products.service'

vi.mock('../mode', () => ({ isLiveApi: () => false }))
vi.mock('./demo-delay', () => ({ demoDelay: () => Promise.resolve() }))

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

beforeEach(() => {
  resetDemoState()
  for (const method of METHODS) {
    vi.spyOn(getHttp(), method).mockRejectedValue(new Error('Demo mode must not reach the backend.'))
  }
})

afterEach(() => {
  for (const method of METHODS) expect(getHttp()[method]).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

const PICKLES = 9001
const SPICES = 9002
const UNDER_REVIEW = 9003
const SETTING_UP = 9004

const oneSize = (quantity: number, unit = 'gr') => ({
  active: true,
  homeDelivery: true,
  storePickup: true,
  sizes: [{ measurementType: 'WEIGHT' as const, unit, quantity, listPrice: 100, salePrice: 90 }],
})

describe('demo platform catalog', () => {
  it('pages and sorts the categories', async () => {
    const first = await setup.getCategories({ pageNumber: 0, pageSize: 2, sortBy: 'id', sortOrder: 'ASC' })
    expect(first).toMatchObject({ totalElements: 3, totalPages: 2, lastPage: false })
    expect(first.items.map((item) => item.name)).toEqual(['Pickles', 'Spices & Masalas'])
    const second = await setup.getCategories({ pageNumber: 1, pageSize: 2 })
    expect(second).toMatchObject({ pageNumber: 1, lastPage: true })
    expect(second.items.map((item) => item.name)).toEqual(['Dairy'])
    const byName = await setup.getCategories({ sortBy: 'name', sortOrder: 'ASC' })
    expect(byName.items.map((item) => item.name)).toEqual(['Dairy', 'Pickles', 'Spices & Masalas'])
  })

  it('searches and pages one category\'s products, with their measurement', async () => {
    const page = await setup.getProductsByCategory(1, { pageNumber: 1, pageSize: 9, sortBy: 'name', sortOrder: 'ASC' })
    expect(page).toMatchObject({ totalElements: 12, lastPage: true })
    expect(page.items).toHaveLength(3)
    const found = await setup.getProductsByCategory(1, { keyword: 'MANGO' })
    expect(found.items.map((item) => item.name)).toEqual(['Mango Pickle', 'Mango Thokku'])
    expect(found.items[0]).toMatchObject({ measurementId: 1, measurementName: 'WEIGHT' })
  })

  it('offers the units the setup sample offers', async () => {
    await expect(setup.getMeasurements()).resolves.toEqual(SAMPLE_MEASUREMENT_CATALOG)
  })

  it('shows an authored category and product on the admin lists, and a reset removes them', async () => {
    const categoryId = await setup.createCategory({ name: 'Bakery', description: 'Breads' })
    const productId = await setup.createProduct(categoryId, { name: 'Milk Bread', measurementUnitId: 3 })

    const categories = await platformCategoriesService.listAll()
    expect(categories.find((item) => item.id === categoryId)).toMatchObject({ name: 'Bakery', description: 'Breads', businessType: null })
    await expect(platformCategoriesService.getTotal()).resolves.toBe(4)
    await expect(platformCategoriesService.listBusinessTypes()).resolves.toHaveLength(2)
    const products = await platformProductsService.list({ categoryId, page: 0, pageSize: 10 })
    expect(products.items).toMatchObject([{ id: productId, name: 'Milk Bread', categoryName: 'Bakery', needsPhoto: true }])
    expect((await setup.getProductsByCategory(categoryId)).items).toMatchObject([
      { id: productId, description: 'Milk Bread', measurementId: 3 },
    ])

    resetDemoState()
    await expect(platformCategoriesService.getTotal()).resolves.toBe(3)
  })

  it('refuses duplicate names and an unknown category as the contract does', async () => {
    await expect(setup.createCategory({ name: ' pickles ' })).rejects.toMatchObject({ status: 409 })
    await expect(setup.createProduct(1, { name: 'mango pickle', measurementUnitId: 1 })).rejects.toMatchObject({ status: 400 })
    await expect(setup.createProduct(999, { name: 'Mango Pickle', measurementUnitId: 1 })).rejects.toMatchObject({ status: 404 })
  })
})

describe('demo managed store catalog', () => {
  it('seeds from the platform catalog, consistently across setup, Products and the context', async () => {
    const [categories, products, skus, listed, context] = await Promise.all([
      setup.getVendorCategories(PICKLES),
      setup.getVendorProducts(PICKLES),
      setup.getVendorSkus(PICKLES),
      vendorProductsService.listSizes(PICKLES),
      setup.getVendorContext(PICKLES),
    ])
    expect(categories).toMatchObject([{ platformCategoryId: 1, name: 'Pickles' }])
    expect(products.map((product) => product.platformProductId)).toEqual([101, 102, 103])
    expect(skus[0]).toMatchObject({ displayName: 'Mango Pickle', quantity: 250, unit: 'gr', size: '250 gr' })
    expect(listed.map((size) => size.skuId)).toEqual(skus.map((sku) => String(sku.skuId)))
    expect(context.subscription.usage).toEqual({ categories: 1, products: 3, skus: 4, images: 0 })
    expect(context.subscription.limits).toMatchObject({ maxCategories: 3, maxProducts: 10, maxSkus: 25 })
  })

  it('starts a store that is still setting up with no catalog', async () => {
    await expect(setup.getVendorCategories(SETTING_UP)).resolves.toEqual([])
    await expect(vendorProductsService.listSizes(SETTING_UP)).resolves.toEqual([])
    expect((await setup.getVendorContext(SETTING_UP)).subscription.usage).toMatchObject({ categories: 0, products: 0, skus: 0 })
  })

  it('answers 404 for a store that does not exist', async () => {
    await expect(setup.getVendorCategories(123456)).rejects.toMatchObject({ status: 404 })
    await expect(vendorProductsService.listSizes('123456')).rejects.toMatchObject({ status: 404 })
  })

  it('carries an authored category, product and size through to Products, in that store only', async () => {
    const before = await setup.getVendorContext(SPICES)
    const categoryId = await setup.createCategory({ name: 'Bakery' })
    const productId = await setup.createProduct(categoryId, { name: 'Milk Bread', measurementUnitId: 1 })
    await setup.saveCategories(PICKLES, [categoryId])
    await setup.assignProducts(PICKLES, categoryId, [productId])
    const product = (await setup.getVendorProducts(PICKLES)).find((item) => item.platformProductId === productId)!
    expect(product).toMatchObject({ platformCategoryId: categoryId, name: 'Milk Bread', measurementId: 1 })
    await setup.createSkus(PICKLES, oneSize(400), product.vendorProductId)

    const listed = (await vendorProductsService.listSizes(PICKLES)).find((size) => size.productId === String(product.vendorProductId))
    expect(listed).toMatchObject({ size: '400 gr', listPrice: 100, salePrice: 90, active: true })
    expect((await setup.getVendorContext(PICKLES)).subscription.usage).toMatchObject({ categories: 2, products: 4, skus: 5 })

    expect((await setup.getVendorContext(SPICES)).subscription.usage).toEqual(before.subscription.usage)
    expect((await setup.getVendorCategories('r1')).map((item) => item.name)).toEqual(['Groceries'])
  })

  it('refuses a repeated category, adding none of the request, and products outside the store', async () => {
    await expect(setup.saveCategories(PICKLES, [2, 1])).rejects.toMatchObject({ status: 417, message: expect.stringContaining('Pickles') })
    await expect(setup.getVendorCategories(PICKLES)).resolves.toHaveLength(1)
    await expect(setup.assignProducts(PICKLES, 3, [301])).rejects.toMatchObject({ status: 400 })
    await setup.assignProducts(PICKLES, 1, [101, 104])
    await expect(setup.getVendorProducts(PICKLES)).resolves.toHaveLength(4)
  })

  it('edits, reprices and deletes a size', async () => {
    const [size] = await setup.getVendorSkus(PICKLES)
    await setup.updateSku(PICKLES, size.skuId, { quantity: 1, unit: 'kg', active: true })
    await setup.updateSkuPrice(size.skuId, size.priceId!, { listPrice: 400, salePrice: 350 })
    expect((await setup.getVendorSkus(PICKLES))[0]).toEqual({
      ...size, name: 'Mango Pickle-1 kg', size: '1 kg', quantity: 1, unit: 'kg', listPrice: 400, salePrice: 350,
    })

    // A price edit on Products reaches setup too.
    await vendorProductsService.updatePrice(String(size.priceId), { skuId: String(size.skuId), listPrice: 300, salePrice: 290 })
    await expect(setup.getVendorSku(PICKLES, size.skuId, { withPrice: true })).resolves.toMatchObject({ listPrice: 300, salePrice: 290 })

    await setup.deleteSku(PICKLES, size.skuId)
    await expect(setup.getVendorSku(PICKLES, size.skuId)).resolves.toBeNull()
    await expect(setup.getVendorSkus(PICKLES)).resolves.toHaveLength(3)
    await expect(setup.deleteSku(PICKLES, size.skuId)).rejects.toMatchObject({ status: 404 })
  })

  it('never reaches a size through another store or the wrong price record', async () => {
    const [size, other] = await setup.getVendorSkus(PICKLES)
    await expect(setup.getVendorSku(SPICES, size.skuId)).resolves.toBeNull()
    await expect(setup.updateSkuStatus(SPICES, size.skuId, false)).rejects.toMatchObject({ status: 404 })
    await expect(setup.deleteSku(SPICES, size.skuId)).rejects.toMatchObject({ status: 404 })
    await expect(setup.updateSkuPrice(size.skuId, other.priceId!, { listPrice: 1, salePrice: 1 })).rejects.toMatchObject({ status: 404 })
    await expect(setup.getVendorSkus(PICKLES)).resolves.toHaveLength(4)
  })

  it('hides a switched-off size from both lists, keeps it readable by id, and still holds its slot', async () => {
    const [size] = await setup.getVendorSkus(PICKLES)
    await setup.updateSkuStatus(PICKLES, size.skuId, false)

    expect((await setup.getVendorSkus(PICKLES)).some((sku) => sku.skuId === size.skuId)).toBe(false)
    expect((await vendorProductsService.listSizes(PICKLES)).some((sku) => sku.skuId === String(size.skuId))).toBe(false)
    await expect(setup.getVendorSku(PICKLES, size.skuId, { withPrice: true })).resolves.toEqual({ ...size, isActive: false })
    await expect(setup.getVendorSku(PICKLES, size.skuId)).resolves.toMatchObject({ isActive: false, priceId: null, listPrice: null })
    expect((await setup.getVendorContext(PICKLES)).subscription.usage.skus).toBe(4)
    await expect(setup.createSkus(PICKLES, oneSize(250), size.vendorProductId)).rejects.toMatchObject({ status: 417 })

    await setup.updateSkuStatus(PICKLES, size.skuId, true)
    await expect(setup.getVendorSkus(PICKLES)).resolves.toContainEqual(size)
  })

  it('creates every size in a request or none', async () => {
    const [size] = await setup.getVendorSkus(PICKLES)
    const input = oneSize(750)
    input.sizes.push({ ...input.sizes[0], quantity: 500 })
    await expect(setup.createSkus(PICKLES, input, size.vendorProductId)).rejects.toMatchObject({ status: 417 })
    await expect(setup.createSkus(PICKLES, oneSize(0), size.vendorProductId)).rejects.toMatchObject({ status: 400 })
    await expect(setup.updateSku(PICKLES, size.skuId, { quantity: 500, unit: 'gr', active: true })).rejects.toMatchObject({ status: 417 })
    await expect(setup.getVendorSkus(PICKLES)).resolves.toHaveLength(4)
  })

  it('refuses new sizes while the store is under review, as live does, but not new products', async () => {
    const [product] = await setup.getVendorProducts(UNDER_REVIEW)
    await expect(setup.createSkus(UNDER_REVIEW, oneSize(750, 'ml'), product.vendorProductId)).rejects.toMatchObject({ status: 417 })
    await expect(setup.saveCategories(UNDER_REVIEW, [1])).resolves.toBeUndefined()
  })

  it('shows a managed product its platform text, and saves the store\'s own', async () => {
    const [product] = await setup.getVendorProducts(PICKLES)
    const id = String(product.vendorProductId)
    const before = await vendorProductsService.getProductDetails(String(PICKLES), id)
    expect(before.features).toContainEqual({ label: 'Shelf life', detail: '6 months' })
    await vendorProductsService.updateProductDetails(String(PICKLES), id, { description: 'Our own.' })
    await expect(vendorProductsService.getProductDetails(String(PICKLES), id)).resolves.toEqual({ ...before, description: 'Our own.' })
    await expect(vendorProductsService.getProductDetails(String(SPICES), id)).rejects.toThrow('No such product.')
  })

  it('counts an uploaded product photo as used', async () => {
    const [product] = await setup.getVendorProducts(PICKLES)
    await vendorImagesService.uploadProductImage(String(PICKLES), String(product.vendorProductId), new File(['x'], 'p.png', { type: 'image/png' }))
    expect((await setup.getVendorContext(PICKLES)).subscription.usage.images).toBe(1)
  })

  it('hands out copies, so a caller cannot change the stored catalog', async () => {
    const reads = () => Promise.all([
      setup.getCategories(), setup.getProductsByCategory(1), setup.getMeasurements(), setup.getVendorCategories(PICKLES),
      setup.getVendorProducts(PICKLES), setup.getVendorSkus(PICKLES), vendorProductsService.listSizes(PICKLES),
    ])
    const first = await reads()
    const kept = structuredClone(first)
    first[0].items[0].name = 'Changed'
    first[1].items.length = 0
    first[2][0].unitOptions.push(99)
    first[3][0].name = 'Changed'
    first[4].length = 0
    first[5][0].listPrice = 1
    first[6][0].active = false
    await expect(reads()).resolves.toEqual(kept)
  })

  it('ends a cancelled read in an abort', async () => {
    const controller = new AbortController()
    controller.abort()
    const config = { signal: controller.signal }
    for (const read of [
      setup.getCategories({}, config), setup.getProductsByCategory(1, {}, config), setup.getMeasurements(config),
      setup.getVendorContext(PICKLES, config), setup.getVendorCategories(PICKLES, config),
      setup.getVendorProducts(PICKLES, config), setup.getVendorSkus(PICKLES, config),
    ]) await expect(read).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('regular demo vendor', () => {
  it('keeps its seeded products, sizes and prices', async () => {
    const sizes = await vendorProductsService.listSizes('r1')
    expect(sizes.map((size) => [size.productId, size.skuId, size.priceId, size.name, size.size, size.salePrice, size.active])).toEqual([
      ['201', '501', '901', 'Fresh Tomatoes', '1 kg', 70, true],
      ['201', '503', '903', 'Fresh Tomatoes', '500 g', 40, true],
      ['202', '502', '902', 'Organic Rice', '5 kg', 180, true],
      ['203', '504', '904', 'Cold-pressed Groundnut Oil', '1 L', 320, false],
    ])
    expect((await setup.getVendorProducts('r1')).map((product) => product.vendorProductId)).toEqual([201, 202, 203])
  })

  it('leaves its switched-off size out of the setup list, and readable by id', async () => {
    expect((await setup.getVendorSkus('r1')).map((sku) => sku.skuId)).toEqual([501, 503, 502])
    await expect(setup.getVendorSku('r1', 504)).resolves.toMatchObject({ isActive: false, size: '1 L' })
  })

  it('is untouched by a managed store\'s writes, and a reset restores both', async () => {
    const before = await vendorProductsService.listSizes('r1')
    for (const sku of await setup.getVendorSkus(PICKLES)) await setup.deleteSku(PICKLES, sku.skuId)
    await expect(vendorProductsService.listSizes('r1')).resolves.toEqual(before)
    await vendorProductsService.updatePrice('901', { skuId: '501', listPrice: 999, salePrice: 888 })
    resetDemoState()
    await expect(vendorProductsService.listSizes('r1')).resolves.toEqual(before)
    await expect(setup.getVendorSkus(PICKLES)).resolves.toHaveLength(4)
  })
})
