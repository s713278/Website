import { formatPlanPrice, starterPlan } from './pricing-plans'

export type MarketingFaq = {
  question: string
  answer: string
}

/** Factual homepage and FAQ-page answers. Pricing comes from the marketed starter plan. */
export const marketingFaqs: MarketingFaq[] = [
  {
    question: 'What is MithraDirect?',
    answer:
      'MithraDirect gives a local business its own online store and a listing in a local marketplace, so nearby customers can find the business and send WhatsApp enquiries and orders. The brand line is SHOP LOCAL. SUPPORT LOCAL. GROW TOGETHER!',
  },
  {
    question: 'How can I create an online store?',
    answer:
      'Open Start Your Free Store, sign in with your mobile number, and add your business details, photos and products. After setup is complete and the store is approved, you can share the public store link and QR code.',
  },
  {
    question: 'How does WhatsApp ordering work?',
    answer:
      'A customer opens your store link or QR code, chooses products, and sends the order or enquiry to you on WhatsApp. You continue the conversation with the customer from there.',
  },
  {
    question: 'What is the MithraDirect local marketplace?',
    answer:
      'The local marketplace is the MithraDirect shop directory. Customers search nearby businesses by location and category. A vendor storefront is that business’s own branded store. A marketplace listing helps discovery and does not guarantee orders or sales.',
  },
  {
    question: 'Which businesses can use MithraDirect?',
    answer:
      'MithraDirect is built for small and neighbourhood businesses, including home food businesses, cloud kitchens, grocery stores, fruit and vegetable sellers, dairy vendors, bakeries, clothing and fashion shops, handicrafts, farm products, pickles and traditional foods, gifts, beauty, and plant or home-product sellers.',
  },
  {
    question: 'Does MithraDirect support recurring subscriptions?',
    answer:
      'A vendor can open Subscriptions in the vendor dashboard to see customer subscription records when that store uses them. The customer storefront does not currently offer a Subscribe button, so customers cannot start a recurring subscription from the public shop pages.',
  },
  {
    question: 'What are the subscription charges?',
    answer: `Vendors pay MithraDirect a platform fee of ${formatPlanPrice(starterPlan.price)} a month after a ${starterPlan.trialDays}-day free trial, before applicable taxes. MithraDirect charges no sales commission. This platform fee is separate from any customer-to-vendor payments.`,
  },
  {
    question: 'Do I need coding or a website team?',
    answer: 'No. You set up your store with your mobile number, business details and products.',
  },
  {
    question: 'Does a marketplace listing guarantee orders?',
    answer:
      'No. The marketplace helps nearby customers discover local businesses. Orders still depend on your products, prices, service and customer demand.',
  },
  {
    question: 'When does the free trial start?',
    answer:
      'The trial starts after your store setup is complete and the store is approved. You can then share your public store link.',
  },
]
