import { instagramProfileUrl } from '@/shared/lib/instagram'
import type { components } from '@mithra/api-client'
import {
  optionalTrimmed,
} from './vendor-onboarding-shared'

export type StorefrontConfigInput = {
  storeName: string
  tagline: string
  businessLocation: string
  instagram: string
  orderWhatsapp: string
  supportWhatsapp: string
  welcomeMessage: string
  announcementBar: string
  heroBadges: string[]
  trustStrip: Array<{
    icon: string
    title: string
    subtitle: string
    enabled: boolean
  }>
  theme: {
    primaryColor: string
    accentColor: string
    backgroundColor: string
    textColor: string
    fontFamily: string
    buttonShape: 'PILL' | 'ROUNDED' | 'SQUARE'
    cardStyle: 'FLAT' | 'SHADOW' | 'BORDER'
    themePreset: 'WARM' | 'FRESH' | 'MINIMAL' | 'BOLD' | null
  }
  uploadedLogoUrl?: string | null
  uploadedBannerUrl?: string | null
}

export type StorefrontConfigRequest =
  components['schemas']['SaveStorefrontConfigRequest']

/** India's country calling code. The wizard collects ten national digits; the backend
 *  contract wants E.164, so the code is added here — once — just before the request goes out. */
const INDIA_DIALING_CODE = '+91'

function toIndianE164(nationalNumber: string): string {
  return `${INDIA_DIALING_CODE}${nationalNumber.trim()}`
}

/** An omitted optional number stays omitted rather than becoming a bare `+91`. */
function optionalIndianE164(value: string): string | undefined {
  return value.trim() ? toIndianE164(value) : undefined
}

function normalizeInstagram(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return instagramProfileUrl(trimmed) ?? (trimmed.startsWith('@') ? trimmed.slice(1) : trimmed)
}

/** The backend refuses anything but 3- or 6-digit hex; an unusable value is left out of the save. */
function hexColor(value: string): string | undefined {
  return /^#(?:[\da-f]{3}){1,2}$/i.test(value) ? value : undefined
}

function uploadedImageUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('Storefront image URLs must come from a completed HTTP upload.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Local object URLs cannot be sent to the storefront API.')
  }
  return url.toString()
}

/**
 * Pure future mapper for the protected storefront-save contract. The local prototype deliberately
 * does not call the endpoint; this keeps wire naming and enum alignment reviewable in one place.
 */
export function mapStorefrontConfigRequest(
  input: StorefrontConfigInput,
): StorefrontConfigRequest {
  return {
    business_name: input.storeName.trim(),
    tagline: optionalTrimmed(input.tagline),
    business_location: optionalTrimmed(input.businessLocation),
    order_whatsapp_number: toIndianE164(input.orderWhatsapp),
    instagram_url: normalizeInstagram(input.instagram),
    support_whatsapp_number: optionalIndianE164(input.supportWhatsapp),
    welcome_message: optionalTrimmed(input.welcomeMessage),
    announcement_bar: optionalTrimmed(input.announcementBar),
    hero_badges: input.heroBadges.map((badge) => badge.trim()).filter(Boolean),
    trust_strip: input.trustStrip
      .filter((badge) => badge.enabled)
      .map((badge) => ({
        icon: badge.icon.trim(),
        title: badge.title.trim(),
        subtitle: badge.subtitle.trim(),
      })),
    theme: {
      primary_color: input.theme.primaryColor,
      accent_color: input.theme.accentColor,
      background_color: hexColor(input.theme.backgroundColor),
      text_color: hexColor(input.theme.textColor),
      font_family: input.theme.fontFamily,
      logo_image: uploadedImageUrl(input.uploadedLogoUrl),
      banner_image: uploadedImageUrl(input.uploadedBannerUrl),
      button_shape: input.theme.buttonShape,
      card_style: input.theme.cardStyle,
      theme_preset: input.theme.themePreset ?? undefined,
    },
  }
}
