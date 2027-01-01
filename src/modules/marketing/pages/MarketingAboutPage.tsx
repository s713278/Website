import { Link } from 'react-router-dom'
import { MarketingDocPage } from '@/modules/marketing/components/MarketingDocPage'

export function MarketingAboutPage() {
  return (
    <MarketingDocPage
      title="About MithraDirect"
      intro="MithraDirect is an online store builder and local marketplace for small businesses in India, especially Telangana."
    >
      <p>
        The product promise is simple: <strong>Your Own Online Store. Your Local Marketplace.</strong> The brand line
        is SHOP LOCAL. SUPPORT LOCAL. GROW TOGETHER!
      </p>
      <section>
        <h2 className="font-display text-xl font-bold text-slate-950">Vendor storefront and local marketplace</h2>
        <p className="mt-2">
          A vendor storefront is the business’s own branded shop, with its name, products, prices and a link the
          vendor can share. The MithraDirect local marketplace is the shop directory, where nearby customers search
          by location and category. A marketplace listing helps discovery. It does not guarantee orders or sales.
        </p>
      </section>
      <section>
        <h2 className="font-display text-xl font-bold text-slate-950">Who it is for</h2>
        <p className="mt-2">
          MithraDirect is built for neighbourhood businesses such as home food sellers, cloud kitchens, grocery
          stores, fruit and vegetable vendors, dairy shops, bakeries, clothing and fashion sellers, handicrafts,
          farm products, pickles and traditional foods, gifts, beauty, and plant or home-product businesses.
        </p>
      </section>
      <section>
        <h2 className="font-display text-xl font-bold text-slate-950">What a store can do today</h2>
        <p className="mt-2">
          A vendor can publish a branded storefront, manage a product catalogue with photos, descriptions, prices
          and sizes, share store and product links, show a store QR code, receive WhatsApp enquiries and orders,
          and view incoming orders. Delivery and pickup appear where the store supports them.
        </p>
      </section>
      <p>
        Read the <Link to="/faq" className="font-semibold text-emerald-700 hover:underline">FAQ</Link>, see{' '}
        <Link to="/pricing" className="font-semibold text-emerald-700 hover:underline">pricing</Link>, or browse the{' '}
        <Link to="/stores" className="font-semibold text-emerald-700 hover:underline">local marketplace</Link>.
      </p>
    </MarketingDocPage>
  )
}
