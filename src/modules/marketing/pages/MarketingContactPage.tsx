import { MarketingDocPage } from '@/modules/marketing/components/MarketingDocPage'

export function MarketingContactPage() {
  return (
    <MarketingDocPage
      title="Contact MithraDirect"
      intro="Reach MithraDirect for vendor support, partnerships, privacy questions and store setup help."
    >
      <p>
        Email{' '}
        <a className="font-semibold text-emerald-700 hover:underline" href="mailto:mithradirect@gmail.com">
          mithradirect@gmail.com
        </a>
        .
      </p>
      <p>
        WhatsApp:{' '}
        <a
          className="font-semibold text-emerald-700 hover:underline"
          href="https://wa.me/919912149049"
          target="_blank"
          rel="noopener noreferrer"
        >
          Chat with MithraDirect
        </a>
        .
      </p>
      <p>
        Privacy and terms questions can use the same email with the subject Privacy or Terms. There is no separate
        published policy page yet.
      </p>
    </MarketingDocPage>
  )
}
