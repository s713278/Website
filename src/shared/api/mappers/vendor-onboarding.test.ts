import { describe, expect, it } from 'vitest'
import {
  InvalidReferencePayloadError,
  mapCategoryCreateRequest,
  mapCategoryPage,
  mapCheckoutOptionsRequest,
  mapCheckoutOptionsResponse,
  mapCreatedCategory,
  mapCreatedProduct,
  mapMeasurementCatalog,
  mergeMeasurementCatalogDetails,
  mapProductCreateRequest,
  mapProductPage,
  mapStorefrontConfigRequest,
  mapVendorContext,
  mapVendorOnboardingProgress,
  mapVendorProfile,
  mapVendorSkus,
  type CheckoutDeliveryInput,
  type CheckoutPaymentInput,
  type StorefrontConfigInput,
  mapVendorCategories,
  mapVendorProducts,
} from './vendor-onboarding'
import { createEmptyOnboardingDraft, createEmptyRuntimeState } from '@/modules/vendor/data/onboarding-defaults'

describe('catalog reference images', () => {
  it('keeps both icon and image_path for category and product references', () => {
    const categoryIcon = 'https://cdn.example.test/categories/icon.svg'
    const categoryImage = 'https://cdn.example.test/categories/image.jpg'
    const productIcon = 'https://cdn.example.test/products/icon.svg'
    const productImage = 'https://cdn.example.test/products/image.jpg'

    expect(mapCategoryPage({
      data: {
        result: [{
          id: 10,
          name: 'Produce',
          business_type_id: 7,
          description: 'Fresh produce',
          icon: categoryIcon,
          image_path: categoryImage,
        }],
        page_number: 0,
        total_pages: 1,
        last_page: true,
      },
    }).items[0]).toEqual(expect.objectContaining({ icon: categoryIcon, imageUrl: categoryImage }))

    expect(mapProductPage({
      data: {
        result: [{
          id: 20,
          name: 'Tomatoes',
          description: 'Fresh tomatoes',
          icon: productIcon,
          image_path: productImage,
          measurement_id: 2,
          measurement_name: 'COUNT',
        }],
        page_number: 0,
        total_pages: 1,
        last_page: true,
      },
    }).items[0]).toEqual(expect.objectContaining({ icon: productIcon, imageUrl: productImage }))
  })
})

describe('vendor catalog artwork', () => {
  const icon = 'https://cdn.example.test/vendor/icon.svg'
  const image = 'https://cdn.example.test/vendor/image.jpg'

  it('keeps both icon and image_path of assigned categories, and null when absent', () => {
    const [withArtwork, bare] = mapVendorCategories({ data: [
      { id: 501, ref_id: 10, name: 'Juices', icon, image_path: image },
      { id: 502, ref_id: 11, name: 'Pickles' },
    ] })
    expect(withArtwork).toMatchObject({ icon, imageUrl: image })
    expect(bare).toMatchObject({ icon: null, imageUrl: null })
  })

  it('keeps both icon and image_path of assigned products, and null when absent', () => {
    const [withArtwork, bare] = mapVendorProducts({ data: [
      { id: 900, ref_id: 31, category_id: 10, name: 'Orange Juice', measurement_id: 2, icon, image_path: image },
      { id: 901, ref_id: 32, category_id: 10, name: 'Lime Juice', measurement_id: 2 },
    ] })
    expect(withArtwork).toMatchObject({ icon, imageUrl: image })
    expect(bare).toMatchObject({ icon: null, imageUrl: null })
  })
})

describe('measurement catalog detail enrichment', () => {
  it('adds unit_options from the authenticated detail payload omitted by the live list', () => {
    const catalog = mapMeasurementCatalog({
      data: [
        { id: 4, unit: 'Acre,sqft', display_name: 'AREA with Acre,sqft', type: 'AREA' },
        { id: 7, unit: 'Time Slot', display_name: 'SLOT with Time Slot', type: 'SLOT' },
      ],
    })

    expect(mergeMeasurementCatalogDetails(catalog, [
      {
        data: {
          id: 4,
          unit: 'Acre,sqft',
          display_name: 'AREA with Acre,sqft',
          unit_options: [50, 100, 500, 1000],
          type: 'AREA',
        },
      },
      {
        data: {
          id: 7,
          unit: 'Time Slot',
          display_name: 'SLOT with Time Slot',
          unit_options: [],
          type: 'SLOT',
        },
      },
    ])).toEqual([
      { id: 4, type: 'AREA', units: ['Acre', 'sqft'], unitOptions: [50, 100, 500, 1000] },
      { id: 7, type: 'SLOT', units: ['Time Slot'], unitOptions: [] },
    ])
  })

  it('keeps a measurement type the frontend has never seen, and drops a row without one', () => {
    expect(mapMeasurementCatalog({
      data: [
        { id: 20, unit: 'cm,m', type: 'LENGTH' },
        { id: 21, unit: 'x', type: ' ' },
        { id: 22, unit: 'x' },
      ],
    })).toEqual([{ id: 20, type: 'LENGTH', units: ['cm', 'm'], unitOptions: [] }])
  })

  it('offers text unit_options as the units themselves', () => {
    const row = { id: 8, unit: 'SIZE', display_name: 'SIZE with SIZE', type: 'SIZE' }
    const list = mapMeasurementCatalog({ data: [row] })
    // Until its detail is read, `SIZE` is only the type's own name, not a unit to sell in.
    expect(list).toEqual([{ id: 8, type: 'SIZE', units: [], unitOptions: [] }])

    expect(mergeMeasurementCatalogDetails(list, [
      { data: { ...row, unit_options: ['S', 'M', 'L', 'XL', 'XXL'] } },
    ])).toEqual([
      { id: 8, type: 'SIZE', units: ['S', 'M', 'L', 'XL', 'XXL'], unitOptions: [] },
    ])
  })
})

/**
 * These three reads decide whether the wizard thinks a store is finished and whether a
 * resumed SKU survives Step 6. None of them is typed in the OpenAPI document — `data` is
 * a bare object — so the shapes below are the live payloads, and this is the only thing
 * standing between a backend field rename and a silently empty wizard.
 */

describe('mapVendorSkus', () => {
  it('restores structured quantities and the price record needed for edits', () => {
    const [sku] = mapVendorSkus({ data: { result: [{
      vendor_product_id: 900, sku_id: 4021, price_id: 8021,
      sku_name: 'Milk-0.5 L', quantity_value: 0.5, unit: 'L',
      list_price: 60, sale_price: 55, is_active: false,
    }] } })

    expect(sku).toMatchObject({
      vendorProductId: 900, skuId: 4021, priceId: 8021,
      displayName: 'Milk', quantity: 0.5, unit: 'L', size: '0.5 L',
      listPrice: 60, salePrice: 55, isActive: false,
    })
  })

  it('prefers quantity_value and unit over a legacy size label', () => {
    const [sku] = mapVendorSkus({ data: [{
      vendor_product_id: 900, sku_id: 4021, sku_name: 'Milk',
      quantity_value: 250, unit: 'ml', sku_size: '1 L',
    }] })

    expect(sku).toMatchObject({ quantity: 250, unit: 'ml', size: '250 ml' })
  })

  it('splits sku_size and strips the server name suffix', () => {
    const [sku] = mapVendorSkus({
      data: [{
        vendor_product_id: 900,
        sku_id: 4021,
        sku_name: 'Orange Juice-1 L',
        sku_size: '1 L',
        description: 'Cold pressed',
        is_active: true,
        list_price: 180,
        sale_price: 160,
      }],
    })

    expect(sku).toMatchObject({
      vendorProductId: 900,
      skuId: 4021,
      displayName: 'Orange Juice',
      quantity: 1,
      unit: 'L',
      isActive: true,
      listPrice: 180,
      salePrice: 160,
    })
  })

  it('keeps two sizes of one product distinct after the suffix is stripped', () => {
    const skus = mapVendorSkus({
      data: [
        { vendor_product_id: 900, sku_id: 1, sku_name: 'Milk-1 L', sku_size: '1 L', list_price: 60, sale_price: 55 },
        { vendor_product_id: 900, sku_id: 2, sku_name: 'Milk-500 ml', sku_size: '500 ml', list_price: 35, sale_price: 30 },
      ],
    })

    expect(skus.map((sku) => sku.displayName)).toEqual(['Milk', 'Milk'])
    expect(skus.map((sku) => [sku.quantity, sku.unit])).toEqual([[1, 'L'], [500, 'ml']])
  })

  it('reads the { result: [] } container the API also returns', () => {
    const skus = mapVendorSkus({
      data: { result: [{ vendor_product_id: 900, sku_id: 7, sku_name: 'Tea', sku_size: '250 g' }] },
    })
    expect(skus).toHaveLength(1)
  })

  it('treats a missing is_active as active', () => {
    const [sku] = mapVendorSkus({ data: [{ vendor_product_id: 900, sku_id: 7, sku_name: 'Tea', sku_size: '250 g' }] })
    expect(sku.isActive).toBe(true)
  })
})

describe('mapVendorContext', () => {
  it('reads the status fields the completion decision depends on', () => {
    const context = mapVendorContext({
      data: {
        vendor_id: 91,
        business_name: 'SK Organic Store',
        store_identifier: 'sk-organic-store',
        vendor_status: 'ACTIVE',
        approval_status: 'PENDING',
        role: 'OWNER',
        onboarding: { status: 'IN_PROGRESS', description: 'Step 5 is completed' },
        subscription: { tier: 'SILVER', limits: { max_categories: 10 }, usage: { categories: 2 } },
        eligible_features: ['DASHBOARD', 'CATALOG'],
      },
    })

    expect(context).toMatchObject({
      vendorId: '91',
      storeIdentifier: 'sk-organic-store',
      vendorStatus: 'ACTIVE',
      approvalStatus: 'PENDING',
    })
    expect(context.subscription.limits.maxCategories).toBe(10)
    expect(context.eligibleFeatures).toEqual(['DASHBOARD', 'CATALOG'])
  })

  it('reads plan, trial and features from the nested lifecycle shape', () => {
    const context = mapVendorContext({
      data: {
        vendor_id: 273,
        vendor_status: 'ACTIVE',
        approval_status: 'APPROVED',
        onboarding: { status: 'COMPLETED', description: 'Onboarding completed' },
        subscription: {
          lifecycle_status: 'TRIAL_ACTIVE',
          trial: { started_at: '2026-09-24T03:16:30.397Z', ends_at: '2026-10-08T03:16:30.397Z', days_total: 14 },
          plan: { plan_code: 'SOCIAL_STARTER_TRIAL', plan_name: 'Social Starter Trial', currency: 'INR' },
        },
        features: ['STOREFRONT', 'ORDERS'],
      },
    })

    expect(context.subscription).toMatchObject({
      tier: null,
      planName: 'Social Starter Trial',
      currency: 'INR',
      trialEndsAt: '2026-10-08T03:16:30.397Z',
      trialDays: 14,
    })
    expect(context.eligibleFeatures).toEqual(['STOREFRONT', 'ORDERS'])
    expect(context.billingCapabilitiesValid).toBe(true)
  })

  it('reads limits from the flat context, which has no subscription block', () => {
    const context = mapVendorContext({
      success: true,
      data: {
        vendor_id: 9001,
        vendor_status: 'ACTIVE',
        approval_status: 'APPROVED',
        onboarding: { status: 'IN_PROGRESS', next_step: 6 },
        features: ['STOREFRONT', 'ORDERS'],
        limits: {
          max_skus: 250,
          max_products: 100,
          max_categories: 10,
          max_images_per_product: 10,
          max_staff_users: 2,
        },
      },
    })

    expect(context.subscription.limits).toEqual({
      maxCategories: 10,
      maxProducts: 100,
      maxSkus: 250,
      maxImages: 10,
    })
  })

  it('prefers the top-level limits over a nested subscription block', () => {
    const context = mapVendorContext({
      data: {
        vendor_id: 9002,
        limits: { max_categories: 10 },
        subscription: { limits: { max_categories: 2, max_products: 50 } },
      },
    })

    expect(context.subscription.limits).toMatchObject({ maxCategories: 10, maxProducts: null })
  })
})

describe('mapVendorOnboardingProgress', () => {
  it('reads the wire block, with a numeric-string step', () => {
    expect(mapVendorOnboardingProgress({ status: 'COMPLETED', description: 'Onboarding completed', next_step: 11 }))
      .toEqual({ status: 'COMPLETED', description: 'Onboarding completed', nextStep: 11 })
    expect(mapVendorOnboardingProgress({ status: 'IN_PROGRESS', next_step: '5' }))
      .toEqual({ status: 'IN_PROGRESS', description: null, nextStep: 5 })
  })

  it.each([undefined, null, 'nope', 7, [], {}, { status: 'WHATEVER', description: 3, next_step: 'soon' }])(
    'maps %j to UNKNOWN and null',
    (value) => {
      expect(mapVendorOnboardingProgress(value)).toEqual({ status: 'UNKNOWN', description: null, nextStep: null })
    },
  )

  it('is what the vendor context carries as its onboarding', () => {
    const onboarding = { status: 'IN_PROGRESS', description: 'Step 4 is completed', next_step: 5 }
    expect(mapVendorContext({ data: { vendor_id: 1, onboarding } }).onboarding)
      .toEqual(mapVendorOnboardingProgress(onboarding))
    expect(mapVendorContext({ data: { vendor_id: 1, onboarding } }).onboarding)
      .toEqual({ status: 'IN_PROGRESS', description: 'Step 4 is completed', nextStep: 5 })
    expect(mapVendorContext({ data: { vendor_id: 1 } }).onboarding)
      .toEqual({ status: 'UNKNOWN', description: null, nextStep: null })
  })

  it('reads the catalog preview when the context carries one, dropping unusable entries', () => {
    expect(mapVendorContext({ data: { vendor_id: 1 } }).catalogPreview).toBeNull()
    expect(mapVendorContext({ data: { vendor_id: 1, catalog_preview: [] } }).catalogPreview).toBeNull()
    expect(mapVendorContext({
      data: {
        vendor_id: 1,
        catalog_preview: {
          categories: [{ id: 3, name: 'Juices' }, { id: 4 }, 'Snacks'],
          products: [
            { id: 11, name: 'Mango juice', category_id: 3, image_url: 'https://cdn.test/mango.jpg', price: 60 },
            { id: 12, name: 'Lime soda', category_id: null, image_url: null, price: null },
            { name: 'No id' },
          ],
          active_sku_count: 12,
        },
      },
    }).catalogPreview).toEqual({
      categories: [{ id: 3, name: 'Juices' }],
      products: [
        { id: 11, name: 'Mango juice', categoryId: 3, imageUrl: 'https://cdn.test/mango.jpg', price: 60 },
        { id: 12, name: 'Lime soda', categoryId: null, imageUrl: null, price: null },
      ],
      activeSkuCount: 12,
    })
  })
})

describe('mapVendorProfile', () => {
  it('exposes business_type and contact_number, the only source for Steps 3 and 9', () => {
    expect(mapVendorProfile({
      data: {
        business_name: 'SK Organic Store',
        business_type: 'Beverages & Juice Center',
        business_type_id: 6,
        owner_name: 'Sanjay Kumar',
        contact_person: 'Sanjay Kumar',
        contact_number: '9876543210',
      },
    })).toEqual({
      businessName: 'SK Organic Store',
      businessType: 'Beverages & Juice Center',
      businessTypeId: 6,
      contactNumber: '9876543210',
    })
  })

  it.each([[undefined], [null], ['abc'], [0], [-1], [1.5], [{}]])('drops an unusable business_type_id %j', (id) => {
    expect(mapVendorProfile({ data: { business_type: 'Others', business_type_id: id } }).businessTypeId).toBeNull()
  })

  it('accepts a numeric-string business_type_id', () => {
    expect(mapVendorProfile({ data: { business_type_id: '4' } }).businessTypeId).toBe(4)
  })
})

describe('mapCategoryCreateRequest', () => {
  it('sends name and an optional description and icon — no business type', () => {
    expect(mapCategoryCreateRequest({ name: '  Bakery  ', description: '  Fresh  ', icon: '  bread  ' }))
      .toEqual({ name: 'Bakery', description: 'Fresh', icon: 'bread' })
  })

  it('omits empty description and icon', () => {
    expect(mapCategoryCreateRequest({ name: 'Bakery' }))
      .toEqual({ name: 'Bakery', description: undefined })
  })

  it('rejects a blank name', () => {
    expect(() => mapCategoryCreateRequest({ name: '  ' })).toThrow(InvalidReferencePayloadError)
  })
})

describe('mapProductCreateRequest', () => {
  it('sends name, measurement_unit_id and a description that defaults to the name', () => {
    expect(mapProductCreateRequest({ name: '  Sourdough  ', measurementUnitId: 3 }))
      .toEqual({ name: 'Sourdough', measurement_unit_id: 3, description: 'Sourdough' })
  })

  it('keeps an explicit description', () => {
    expect(mapProductCreateRequest({ name: 'Sourdough', measurementUnitId: 3, description: 'Crusty' }))
      .toEqual({ name: 'Sourdough', measurement_unit_id: 3, description: 'Crusty' })
  })

  it('rejects a name shorter than three characters or a missing unit', () => {
    expect(() => mapProductCreateRequest({ name: 'ab', measurementUnitId: 3 })).toThrow(InvalidReferencePayloadError)
    expect(() => mapProductCreateRequest({ name: 'Sourdough', measurementUnitId: 0 })).toThrow(InvalidReferencePayloadError)
  })
})

describe('created-id readers', () => {
  it('read the positive id out of the envelope data object', () => {
    expect(mapCreatedCategory({ data: { id: 5001, name: 'Bakery' } })).toBe(5001)
    expect(mapCreatedProduct({ data: { id: 6001 } })).toBe(6001)
  })

  it('tolerate a bare numeric data payload', () => {
    expect(mapCreatedCategory({ data: 5001 })).toBe(5001)
  })

  it('reject a response with no usable id', () => {
    expect(() => mapCreatedCategory({ data: {} })).toThrow(InvalidReferencePayloadError)
    expect(() => mapCreatedProduct({ data: { id: -1 } })).toThrow(InvalidReferencePayloadError)
    expect(() => mapCreatedCategory(null)).toThrow(InvalidReferencePayloadError)
  })
})

describe('mapStorefrontConfigRequest — national WhatsApp numbers reach the backend in E.164', () => {
  function storefrontInput(overrides: Partial<StorefrontConfigInput> = {}): StorefrontConfigInput {
    return {
      storeName: 'Lakshmi Home Foods',
      tagline: '',
      businessLocation: 'Hyderabad',
      instagram: '',
      orderWhatsapp: '9876543210',
      supportWhatsapp: '',
      welcomeMessage: '',
      announcementBar: '',
      heroBadges: [],
      trustStrip: [],
      theme: {
        primaryColor: '#10b981',
        accentColor: '#f59e0b',
        backgroundColor: '#ffffff',
        textColor: '#111827',
        fontFamily: 'Inter',
        buttonShape: 'ROUNDED',
        cardStyle: 'SHADOW',
        themePreset: 'FRESH',
      },
      ...overrides,
    }
  }

  it('adds the +91 country code to the national order number exactly once', () => {
    const request = mapStorefrontConfigRequest(storefrontInput({ orderWhatsapp: '9876543210' }))
    expect(request.order_whatsapp_number).toBe('+919876543210')
  })

  it('adds +91 to a provided support number', () => {
    const request = mapStorefrontConfigRequest(storefrontInput({ supportWhatsapp: '8123456789' }))
    expect(request.support_whatsapp_number).toBe('+918123456789')
  })

  it('leaves an absent support number absent rather than sending a prefix-only value', () => {
    const request = mapStorefrontConfigRequest(storefrontInput({ supportWhatsapp: '   ' }))
    expect(request.support_whatsapp_number).toBeUndefined()
  })

  // The backend's instagram_url pattern takes no query, fragment or m. host.
  it.each([
    ['https://www.instagram.com/fresh_farm/?igsh=abc123', 'https://www.instagram.com/fresh_farm/'],
    ['https://instagram.com/fresh_farm?utm_source=ig_web_button_share_sheet', 'https://instagram.com/fresh_farm'],
    ['https://m.instagram.com/fresh_farm#about', 'https://www.instagram.com/fresh_farm'],
    ['https://www.instagram.com/fresh_farm/', 'https://www.instagram.com/fresh_farm/'],
    ['@fresh_farm', 'fresh_farm'],
  ])('sends the Instagram value %s as %s', (instagram, sent) => {
    expect(mapStorefrontConfigRequest(storefrontInput({ instagram })).instagram_url).toBe(sent)
  })

  it('leaves out a background or text color the backend would refuse', () => {
    const { theme } = storefrontInput()
    const request = mapStorefrontConfigRequest(storefrontInput({
      theme: { ...theme, backgroundColor: 'ivory', textColor: '#333' },
    }))
    expect(request.theme?.background_color).toBeUndefined()
    expect(request.theme?.text_color).toBe('#333')
  })
})

/**
 * The console has no accept step (docs/adr/0004-new-means-scheduled.md), so a vendor who
 * could still choose manual approval might end up with orders no control can move forward.
 * The choice is gone from setup, and the wire value is a constant here rather than
 * something a caller passes — a save cannot express any other policy.
 */
describe('checkout options — order acceptance is not a vendor choice', () => {
  function deliveryInput(overrides: Partial<CheckoutDeliveryInput> = {}): CheckoutDeliveryInput {
    return {
      fulfillmentType: 'HOME_DELIVERY',
      schedulingStrategy: 'FIXED_WINDOW',
      fixedWindow: { minDeliveryDays: 1, maxDeliveryDays: 4 },
      customerSelectDate: { minAdvanceBookingDays: 0, maxAdvanceBookingDays: 7, cutoffTime: '18:00' },
      predefinedDays: { days: ['MONDAY'], maxOrdersPerDay: 10 },
      instant: {
        minPrepTimeMinutes: 30,
        maxPrepTimeMinutes: 60,
        operatingUntil: '21:00',
        orderCutoffTime: '20:00',
      },
      shippingStrategy: 'FLAT',
      shipping: { charge: 25, freeDeliveryThreshold: 0 },
      slots: [],
      consentTitle: '',
      consentText: '',
      ...overrides,
    }
  }

  const payments: CheckoutPaymentInput = {
    options: [{ type: 'CASH_ON_DELIVERY', enabled: true, isDefault: true }],
    details: {
      upiId: '',
      upiAccountHolderName: '',
      bankAccountHolderName: '',
      bankAccountNumber: '',
      bankIfscCode: '',
      bankName: '',
    },
  }

  it('writes PRE_PAID details without qr_code', () => {
    const request = mapCheckoutOptionsRequest(deliveryInput(), {
      ...payments,
      options: [{ type: 'PRE_PAID', enabled: true, isDefault: true }],
      details: { ...payments.details, upiId: 'shop@upi', upiAccountHolderName: 'Asha Rao' },
    })
    expect(request.payment_options?.[0]?.details).toEqual({
      upi_account: 'shop@upi',
      account_holder_name: 'Asha Rao',
    })
    expect(JSON.stringify(request)).not.toContain('qr_code')
  })

  it('sends blank consent text, which the backend otherwise keeps as saved', () => {
    expect(mapCheckoutOptionsRequest({ ...deliveryInput(), consentTitle: ' ', consentText: '' }, payments))
      .toMatchObject({ customer_consent_title: '', customer_consent_text: '' })
  })

  it('sends AUTO_ACCEPT on every save, whatever else the delivery config says', () => {
    expect(mapCheckoutOptionsRequest(deliveryInput(), payments).order_acceptance_policy)
      .toBe('AUTO_ACCEPT')
    expect(mapCheckoutOptionsRequest(
      deliveryInput({ fulfillmentType: 'STORE_PICKUP', schedulingStrategy: 'INSTANT' }),
      payments,
    ).order_acceptance_policy).toBe('AUTO_ACCEPT')
  })

  it('cannot carry a server-recorded MANUAL_APPROVAL back into the next save', () => {
    // The probe could not flip the one dev vendor that has a checkout config, so a live
    // MANUAL_APPROVAL record is still possible. The read drops it — there is nowhere for it
    // to land — so the config a resumed wizard rebuilds has no policy to hand back.
    const snapshot = mapCheckoutOptionsResponse({
      data: {
        fulfillment_type: 'HOME_DELIVERY',
        order_acceptance_policy: 'MANUAL_APPROVAL',
        delivery_options: {
          scheduling_strategy: 'FIXED_WINDOW',
          scheduling_config: { min_delivery_days: 1, max_delivery_days: 4 },
          shipping_config: { delivery_charge: 25, free_delivery_threshold: 500 },
        },
        delivery_slots: ['09:00 - 12:00'],
        payment_options: [{ type: 'CASH_ON_DELIVERY', default: true }],
      },
    })
    if (!snapshot) throw new Error('the checkout read returned nothing to resume from')

    // Everything the wizard restores from that record, sent again by the next save. The
    // wizard rewrites the whole checkout config, which is what corrects the stored policy.
    const resaved = mapCheckoutOptionsRequest(
      deliveryInput({
        fulfillmentType: snapshot.fulfillmentType ?? 'BOTH',
        schedulingStrategy: snapshot.schedulingStrategy ?? 'INSTANT',
        slots: snapshot.slots,
      }),
      payments,
    )

    expect(resaved.fulfillment_type).toBe('HOME_DELIVERY')
    expect(resaved.delivery_slots).toEqual(['09:00 - 12:00'])
    expect(resaved.order_acceptance_policy).toBe('AUTO_ACCEPT')
  })

  it('sends CALCULATED_AFTER_ORDER with an empty shipping config', () => {
    const request = mapCheckoutOptionsRequest(
      deliveryInput({ shippingStrategy: 'CALCULATED_AFTER_ORDER' }),
      payments,
    )

    expect(request.shipping_strategy_type).toBe('CALCULATED_AFTER_ORDER')
    expect(request.shipping_config).toEqual({})
  })

  it('reads shipping_strategy_type back so a post-order charge resumes as itself', () => {
    const snapshot = mapCheckoutOptionsResponse({
      data: {
        fulfillment_type: 'HOME_DELIVERY',
        delivery_options: {
          shipping_strategy_type: 'calculated_after_order',
          shipping_config: {},
          scheduling_strategy: 'FIXED_WINDOW',
          scheduling_config: { min_delivery_days: 1, max_delivery_days: 4 },
        },
      },
    })

    expect(snapshot?.shippingStrategyType).toBe('CALCULATED_AFTER_ORDER')
  })
})

describe('newer backend values in checkout options and reference pages', () => {
  it('reads enums in any case and keeps every payment type', () => {
    const snapshot = mapCheckoutOptionsResponse({ data: {
      fulfillment_type: 'both', delivery_options: { scheduling_strategy: 'instant' },
      payment_options: [{ type: 'in_store_payment', label: 'Pay at the store' }, { type: 'WALLET' }, { type: 'online' }, {}],
    } })!
    expect(snapshot.fulfillmentType).toBe('BOTH')
    expect(snapshot.schedulingStrategy).toBe('INSTANT')
    expect(snapshot.payments.map(({ type, label }) => [type, label])).toEqual([
      ['IN_STORE_PAYMENT', 'Pay at the store'], ['WALLET', undefined], ['ONLINE', undefined],
    ])
  })

  it('sends a kept method back under its own label', () => {
    const request = mapCheckoutOptionsRequest(
      createEmptyOnboardingDraft().delivery,
      { options: [
        { type: 'IN_STORE_PAYMENT', label: 'Pay at the store', enabled: true, isDefault: true },
        { type: 'WALLET_PAY', enabled: true, isDefault: false },
      ], details: createEmptyRuntimeState().paymentDetails },
    )
    expect(request.payment_options?.map(({ type, label }) => [type, label])).toEqual([
      ['IN_STORE_PAYMENT', 'Pay at the store'], ['WALLET_PAY', 'Wallet pay'],
    ])
  })

  it('degrades a bad optional field to null and skips only the malformed item', () => {
    const page = mapCategoryPage({ data: {
      result: [{ id: 1, name: 'Dairy', description: 4, display_order: 'first' }, null, { id: 'x', name: 'Bad' }, { id: 2, name: 'Bakery' }],
      page_number: 0, total_pages: 1, last_page: true,
    } })
    expect(page.items.map(({ id, description, displayOrder }) => [id, description, displayOrder])).toEqual([[1, null, null], [2, null, null]])
  })

  it('still fails a page without a result list', () => {
    expect(() => mapCategoryPage({ data: { page_number: 0, total_pages: 0, last_page: true } })).toThrow(InvalidReferencePayloadError)
    expect(() => mapCategoryPage({})).toThrow(InvalidReferencePayloadError)
  })
})
