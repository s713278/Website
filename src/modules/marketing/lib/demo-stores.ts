/**
 * Live demo stores shown on /demo-stores.
 *
 * A selling model is listed on a store only when that live store shows it. The seven Demo
 * stores are store websites with home delivery. Their live pages do not show a pre-order
 * choice, Subscribe, or store pickup, so those models are not attached to them.
 * Geeta's Kitchen is pickup-only, and stays out until its checkout shows pickup slots.
 */

export const DEMO_STORE_ORIGIN = 'https://mithradirect.com'
/** Live API host the production demo stores call. Phone preview proxies this origin. */
export const DEMO_FRAME_API_ORIGIN = 'https://api.mithradirect.com'

export type DemoBusinessType =
  | 'cloud-kitchen'
  | 'bakery'
  | 'vegetable-cuts'
  | 'homemade'
  | 'dairy'
  | 'organic'
  | 'eco'

export type DemoSellingModel = 'website' | 'preorder' | 'subscription' | 'delivery' | 'pickup'

export type DemoStore = {
  id: string
  type: DemoBusinessType
  businessType: string
  name: string
  city: string
  pitch: string
  path: string
  /** Selling models the live store actually shows. */
  sellingModels: readonly DemoSellingModel[]
  tags: readonly string[]
  lookAt: readonly string[]
  search: string
}

export const DEMO_BUSINESS_TYPES: readonly { id: DemoBusinessType | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'cloud-kitchen', label: 'Cloud kitchen' },
  { id: 'bakery', label: 'Home bakery' },
  { id: 'vegetable-cuts', label: 'Vegetable cuts' },
  { id: 'homemade', label: 'Homemade food' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'organic', label: 'Organic' },
  { id: 'eco', label: 'Eco products' },
]

export const DEMO_SELLING_MODELS: readonly { id: DemoSellingModel | 'all'; label: string }[] = [
  { id: 'all', label: 'All models' },
  { id: 'website', label: 'Store website' },
  { id: 'preorder', label: 'Pre-order' },
  { id: 'subscription', label: 'Subscription' },
  { id: 'delivery', label: 'Home delivery' },
  { id: 'pickup', label: 'Store pickup' },
]

export const DEMO_STORES: readonly DemoStore[] = [
  {
    id: 'butcher_cloud_kitchen',
    type: 'cloud-kitchen',
    businessType: 'Cloud kitchen',
    name: 'The Butchers Pot Cloud Kitchen (Demo)',
    city: 'Hyderabad, Telangana',
    pitch: 'Party biryani and handi sizes, built for a cloud kitchen.',
    path: '/stores/butcher_cloud_kitchen',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Party orders', 'Home delivery'],
    lookAt: ['Look at handi sizes: 1.5 kg and 3.5 kg', 'Look at menu groups: rice, curry, chutney'],
    search: 'cloud kitchen butchers pot biryani hyderabad party bulk delivery website',
  },
  {
    id: 'mishi_chocos',
    type: 'bakery',
    businessType: 'Home bakery',
    name: 'Mishi Chocos (Demo)',
    city: 'Hyderabad, Telangana',
    pitch: 'Cakes in ½ kg and 1 kg, ready for birthday orders.',
    path: '/stores/mishi_chocos',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Fresh to order', 'Home delivery'],
    lookAt: ['Look at cake kg sizes', 'Look at celebration catalogue and prices'],
    search: 'home bakery mishi chocos cakes cookies hyderabad fresh to order website delivery',
  },
  {
    id: 'raj-store-4',
    type: 'dairy',
    businessType: 'Dairy',
    name: 'Raj Store (Demo)',
    city: 'Hyderabad',
    pitch: 'Daily milk, curd, and eggs with litre and piece sizes.',
    path: '/stores/raj-store-4',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Home delivery'],
    lookAt: ['Look at 1 L milk and 30 pc eggs', 'Look at a simple daily-needs catalogue'],
    search: 'dairy raj store milk curd eggs hyderabad delivery website',
  },
  {
    id: 'snr_vegetable_cuts',
    type: 'vegetable-cuts',
    businessType: 'Vegetable cuts',
    name: 'Choppy Vegetable Cuts (Demo)',
    city: 'Hyderabad, Telangana',
    pitch: 'Chopped veg packs that save morning prep time.',
    path: '/stores/snr_vegetable_cuts',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Home delivery'],
    lookAt: ['Look at gram packs for cut vegetables', 'Look at ready-to-cook kitchen story'],
    search: 'vegetable cuts choppy snr ready to cook hyderabad delivery website',
  },
  {
    id: 'swara_enterprises',
    type: 'homemade',
    businessType: 'Homemade food',
    name: 'Swara Enterprises (Demo)',
    city: 'Siddipet, Telangana',
    pitch: 'Homemade podi and papads from a small Siddipet kitchen.',
    path: '/stores/swara_enterprises',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Home delivery'],
    lookAt: ['Look at a short homemade catalogue', 'Look at spice pack sizes'],
    search: 'homemade food swara enterprises podi papad spices siddipet delivery website',
  },
  {
    id: 'demo-store',
    type: 'organic',
    businessType: 'Organic',
    name: 'SRK Organics (Demo)',
    city: 'Siddipet, Telangana',
    pitch: 'Organic dals in 500 g, 1 kg, and 2 kg packs.',
    path: '/stores/demo-store',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Home delivery'],
    lookAt: ['Look at staple pack sizes', 'Look at farm banner and organic catalogue'],
    search: 'organic srk organics dals pulses siddipet delivery website',
  },
  {
    id: 'tulasi_industries',
    type: 'eco',
    businessType: 'Eco products',
    name: 'Thulasi Industries (Demo)',
    city: 'Hyderabad, Telangana',
    pitch: 'Eco plates sold in 25 / 50 / 100 packs.',
    path: '/stores/tulasi_industries',
    sellingModels: ['website', 'delivery'],
    tags: ['Store website', 'Home delivery'],
    lookAt: ['Look at pack counts, not just food items', 'Look at a manufacturer-style banner'],
    search: 'eco products thulasi tulasi industries areca plates hyderabad handmade delivery website',
  },
]

export function demoStoreUrl(store: Pick<DemoStore, 'path'>): string {
  return `${DEMO_STORE_ORIGIN}${store.path}`
}

export function demoStorePreviewUrl(store: Pick<DemoStore, 'path'>): string {
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin
  if (origin === DEMO_STORE_ORIGIN) return store.path
  return `/demo-frame${store.path}`
}

export function isDemoBusinessType(value: string | null): value is DemoBusinessType {
  return DEMO_BUSINESS_TYPES.some((type) => type.id !== 'all' && type.id === value)
}

export function isDemoSellingModel(value: string | null): value is DemoSellingModel {
  return DEMO_SELLING_MODELS.some((model) => model.id !== 'all' && model.id === value)
}

export function filterDemoStores(
  stores: readonly DemoStore[],
  filters: { type: DemoBusinessType | 'all'; sellingModel: DemoSellingModel | 'all'; query: string },
): DemoStore[] {
  const query = filters.query.trim().toLowerCase()
  return stores.filter((store) => {
    if (filters.type !== 'all' && store.type !== filters.type) return false
    if (filters.sellingModel !== 'all' && !store.sellingModels.includes(filters.sellingModel)) return false
    if (query && !store.search.includes(query) && !store.name.toLowerCase().includes(query)) return false
    return true
  })
}

export function demoStoresEmptyMessage(
  sellingModel: DemoSellingModel | 'all',
  query: string,
): { title: string; copy: string } {
  if (!query.trim()) {
    if (sellingModel === 'pickup') {
      return {
        title: 'No live demo currently offers store pickup.',
        copy: 'You can enable store pickup on your own MithraDirect store. WhatsApp us if you want a walkthrough.',
      }
    }
    if (sellingModel === 'subscription') {
      return {
        title: 'No live demo currently shows a repeating plan.',
        copy: 'Dairy and organic shops are the closest daily-needs fit. WhatsApp us to see how customer subscriptions work.',
      }
    }
    if (sellingModel === 'preorder') {
      return {
        title: 'No live demo matches this pre-order search.',
        copy: 'Home bakery and cloud kitchen are the closest fits. WhatsApp us and we will show a store close to your business.',
      }
    }
  }
  return {
    title: 'No demo for this search yet.',
    copy: 'WhatsApp us and we will show a store close to your business.',
  }
}

export function demoStoreCountLabel(count: number): string {
  return `${count} live demo ${count === 1 ? 'store' : 'stores'}`
}
