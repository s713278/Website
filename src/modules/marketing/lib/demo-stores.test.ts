import { describe, expect, it } from 'vitest'
import {
  DEMO_FRAME_API_ORIGIN,
  DEMO_STORE_ORIGIN,
  DEMO_STORES,
  demoStoreUrl,
  demoStoresEmptyMessage,
  filterDemoStores,
} from './demo-stores'

describe('demo stores', () => {
  it('keeps the live store and API origins used by Open store and phone preview', () => {
    expect(DEMO_STORE_ORIGIN).toBe('https://mithradirect.com')
    expect(DEMO_FRAME_API_ORIGIN).toBe('https://api.mithradirect.com')
  })

  it('lists the seven live Demo stores on their production links', () => {
    expect(DEMO_STORES.map((store) => [store.businessType, store.name, demoStoreUrl(store)])).toEqual([
      ['Cloud kitchen', 'The Butchers Pot Cloud Kitchen (Demo)', 'https://mithradirect.com/stores/butcher_cloud_kitchen'],
      ['Home bakery', 'Mishi Chocos (Demo)', 'https://mithradirect.com/stores/mishi_chocos'],
      ['Dairy', 'Raj Store (Demo)', 'https://mithradirect.com/stores/raj-store-4'],
      ['Vegetable cuts', 'Choppy Vegetable Cuts (Demo)', 'https://mithradirect.com/stores/snr_vegetable_cuts'],
      ['Homemade food', 'Swara Enterprises (Demo)', 'https://mithradirect.com/stores/swara_enterprises'],
      ['Organic', 'SRK Organics (Demo)', 'https://mithradirect.com/stores/demo-store'],
      ['Eco products', 'Thulasi Industries (Demo)', 'https://mithradirect.com/stores/tulasi_industries'],
    ])
  })

  it('labels each store only with store website and home delivery', () => {
    for (const store of DEMO_STORES) {
      expect(store.sellingModels).toEqual(['website', 'delivery'])
      expect(store.tags).not.toContain('Pre-order')
      expect(store.tags).not.toContain('Subscription')
      expect(store.tags).not.toContain('Store pickup')
    }
    expect(DEMO_STORES.some((store) => store.path.includes('geetas-kitchen'))).toBe(false)
  })

  it('filters by business type, selling model, and search', () => {
    const all = { type: 'all', sellingModel: 'all', query: '' } as const
    expect(filterDemoStores(DEMO_STORES, { ...all, type: 'bakery' }).map((store) => store.id)).toEqual(['mishi_chocos'])
    expect(filterDemoStores(DEMO_STORES, { ...all, sellingModel: 'delivery' })).toHaveLength(7)
    expect(filterDemoStores(DEMO_STORES, { ...all, sellingModel: 'preorder' })).toHaveLength(0)
    expect(filterDemoStores(DEMO_STORES, { ...all, sellingModel: 'subscription' })).toHaveLength(0)
    expect(filterDemoStores(DEMO_STORES, { ...all, sellingModel: 'pickup' })).toHaveLength(0)
    expect(filterDemoStores(DEMO_STORES, { ...all, query: 'Siddipet' }).map((store) => store.id)).toEqual([
      'swara_enterprises',
      'demo-store',
    ])
    expect(filterDemoStores(DEMO_STORES, { ...all, type: 'dairy', query: 'bakery' })).toHaveLength(0)
  })

  it('explains an empty selling-model filter and offers help for an empty search', () => {
    expect(demoStoresEmptyMessage('pickup', '').title).toBe('No live demo currently offers store pickup.')
    expect(demoStoresEmptyMessage('subscription', '').title).toBe('No live demo currently shows a repeating plan.')
    expect(demoStoresEmptyMessage('preorder', '').title).toBe('No live demo matches this pre-order search.')
    expect(demoStoresEmptyMessage('all', 'flowers')).toEqual({
      title: 'No demo for this search yet.',
      copy: 'WhatsApp us and we will show a store close to your business.',
    })
  })
})
