import { MarketingDocPage } from '@/modules/marketing/components/MarketingDocPage'
import { marketingFaqs } from '@/modules/marketing/lib/marketing-faqs'

export function MarketingFaqPage() {
  return (
    <MarketingDocPage
      title="MithraDirect FAQ"
      intro="Direct answers about creating a store, WhatsApp ordering, the local marketplace, subscriptions and charges."
    >
      {marketingFaqs.map((item) => (
        <section key={item.question}>
          <h2 className="font-display text-xl font-bold text-slate-950">{item.question}</h2>
          <p className="mt-2">{item.answer}</p>
        </section>
      ))}
    </MarketingDocPage>
  )
}
