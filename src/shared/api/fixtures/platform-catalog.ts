/**
 * The demo administrator's sample platform catalog, in backend WIRE shape.
 *
 * Demo services filter and page these rows the way the live endpoints do, then hand the
 * result to the same mappers, so demo and live exercise one read path. Kept in memory for the
 * page's lifetime; nothing is persisted. Demo edits change the rows in place;
 * `resetDemoPlatformCatalog` puts them back.
 */

const photo = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=400&h=400&q=80`

export type PlatformCategoryWire = {
  id: number
  name: string
  business_type: string
  business_type_id: number
  image_path: string | null
  description: string | null
}

export type PlatformProductWire = {
  id: number
  name: string
  description: string | null
  category_id: number
  image_path: string | null
  /** A map (Label → Detail) or, as some stored products hold, a list of unlabelled details. */
  features_map: Record<string, string> | string[] | null
}

export const DEMO_PLATFORM_CATEGORIES: PlatformCategoryWire[] = [
  { id: 1, name: 'Pickles', business_type: 'Home Foods', business_type_id: 1, image_path: photo('photo-1565557623262-b51c2513a641'), description: 'Traditional homemade pickles.' },
  { id: 2, name: 'Spices & Masalas', business_type: 'Home Foods', business_type_id: 1, image_path: null, description: null },
  { id: 3, name: 'Dairy', business_type: 'Grocery', business_type_id: 2, image_path: null, description: 'Milk, curd and ghee.' },
]

function product(
  id: number,
  categoryId: number,
  name: string,
  imageId: string | null,
  features: PlatformProductWire['features_map'],
): PlatformProductWire {
  return {
    id,
    name,
    description: null,
    category_id: categoryId,
    image_path: imageId ? photo(imageId) : null,
    features_map: features,
  }
}

const HOMEMADE = { 'Shelf life': '6 months', Oil: 'Cold-pressed sesame' }

export const DEMO_PLATFORM_PRODUCTS: PlatformProductWire[] = [
  product(101, 1, 'Mango Pickle', 'photo-1565557623262-b51c2513a641', HOMEMADE),
  product(102, 1, 'Lemon Pickle', 'photo-1615485290381-441e4d049735', HOMEMADE),
  product(103, 1, 'Garlic Pickle', 'photo-1596040033229-a9821ebd058d', null),
  product(104, 1, 'Gongura Pickle', null, HOMEMADE),
  product(105, 1, 'Tomato Pickle', null, null),
  product(106, 1, 'Prawn Pickle', 'photo-1565680018434-b513d5e5fd47', null),
  product(107, 1, 'Chicken Pickle', 'photo-1604908176997-125f25cc6f3d', HOMEMADE),
  product(108, 1, 'Mixed Vegetable Pickle', null, null),
  product(109, 1, 'Amla Pickle', null, { 'Shelf life': '4 months' }),
  product(110, 1, 'Red Chilli Pickle', null, null),
  product(111, 1, 'Ginger Pickle', null, null),
  product(112, 1, 'Mango Thokku', 'photo-1546833999-b9f581a1996d', null),
  product(201, 2, 'Sambar Powder', 'photo-1596040033229-a9821ebd058d', { Pack: 'Stone-ground' }),
  product(202, 2, 'Rasam Powder', null, null),
  product(203, 2, 'Garam Masala', null, ['Whole spices, roasted', 'No added colour']),
  product(301, 3, 'Toned Milk 500ml', null, null),
  product(302, 3, 'A2 Ghee 500ml', null, { Source: 'Gir cows' }),
]

const INITIAL_CATEGORIES = structuredClone(DEMO_PLATFORM_CATEGORIES)
const INITIAL_PRODUCTS = structuredClone(DEMO_PLATFORM_PRODUCTS)

/** Puts the sample catalog back as it started, undoing demo edits. */
export function resetDemoPlatformCatalog(): void {
  DEMO_PLATFORM_CATEGORIES.splice(0, DEMO_PLATFORM_CATEGORIES.length, ...structuredClone(INITIAL_CATEGORIES))
  DEMO_PLATFORM_PRODUCTS.splice(0, DEMO_PLATFORM_PRODUCTS.length, ...structuredClone(INITIAL_PRODUCTS))
}
