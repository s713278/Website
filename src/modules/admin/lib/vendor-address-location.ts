/** Address lookup for vendor create. Reuses the storefront location sources: browser/IP coords and Photon. */

import { requestBrowserCoords } from '@/shared/lib/customer-location'

const PHOTON_BASE_URL = 'https://photon.komoot.io'

export type VendorAddressPlace = {
  address1: string
  city: string
  district: string
  state: string
  zipCode: string
  country: string
  latitude: number
  longitude: number
}

export type VendorAddressSuggestion = {
  id: string
  label: string
  detail: string
  place: VendorAddressPlace
}

type PhotonProperties = {
  name?: unknown
  housenumber?: unknown
  street?: unknown
  city?: unknown
  locality?: unknown
  district?: unknown
  county?: unknown
  state?: unknown
  country?: unknown
  postcode?: unknown
  countrycode?: unknown
  type?: unknown
}

type PhotonFeature = {
  properties?: PhotonProperties
  geometry?: { coordinates?: unknown[] }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function pin(value: unknown): string {
  const digits = text(value).replace(/\D/g, '').slice(0, 6)
  return digits.length === 6 ? digits : ''
}

function coordinate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function featurePoint(feature: PhotonFeature): { latitude: number; longitude: number } | null {
  const longitude = coordinate(feature.geometry?.coordinates?.[0])
  const latitude = coordinate(feature.geometry?.coordinates?.[1])
  if (latitude == null || longitude == null) return null
  return { latitude, longitude }
}

function districtName(properties: PhotonProperties): string {
  const district = text(properties.district)
  if (district) return district.replace(/\s+district$/i, '')
  const county = text(properties.county)
  if (!county || /mandal|taluka/i.test(county)) return ''
  return county.replace(/\s+district$/i, '')
}

function settlement(properties: PhotonProperties): boolean {
  return ['city', 'town', 'village', 'hamlet', 'locality', 'suburb'].includes(text(properties.type))
}

/** Turns one Photon result into the vendor address fields. Missing parts stay blank and editable. */
export function addressFromPhoton(
  properties: PhotonProperties,
  latitude: number,
  longitude: number,
): VendorAddressPlace {
  const street = [text(properties.housenumber), text(properties.street)].filter(Boolean).join(' ')
  const name = text(properties.name)
  const place = settlement(properties)
  const city = text(properties.city) || text(properties.locality) || (place ? name : '')
  const address1 = street || (!place && name && name !== city ? name : '')
  return {
    address1,
    city,
    district: districtName(properties),
    state: text(properties.state),
    zipCode: pin(properties.postcode),
    country: text(properties.country) || 'India',
    latitude,
    longitude,
  }
}

function suggestionLabel(place: VendorAddressPlace): string {
  return [place.address1, place.city, place.district, place.state, place.zipCode].filter(Boolean).join(', ')
}

async function photonFeatures(path: '/api/' | '/reverse', params: Record<string, string>, signal?: AbortSignal) {
  const url = new URL(path, PHOTON_BASE_URL)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Could not look up that location.')
  const body = (await response.json()) as { features?: PhotonFeature[] }
  return Array.isArray(body.features) ? body.features : []
}

function indianFeature(feature: PhotonFeature): boolean {
  const code = text(feature.properties?.countrycode).toUpperCase()
  return !code || code === 'IN'
}

/** Place search for the address field. */
export async function searchVendorPlaces(query: string, signal?: AbortSignal): Promise<VendorAddressSuggestion[]> {
  const textQuery = query.trim()
  if (textQuery.length < 3) return []
  const features = await photonFeatures('/api/', { q: `${textQuery}, India`, limit: '5', lang: 'en' }, signal)
  const suggestions: VendorAddressSuggestion[] = []
  const seen = new Set<string>()
  features.forEach((feature, index) => {
    const point = featurePoint(feature)
    if (!point || !indianFeature(feature)) return
    const place = addressFromPhoton(feature.properties ?? {}, point.latitude, point.longitude)
    const label = suggestionLabel(place) || text(feature.properties?.name) || 'Location'
    const key = label.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    suggestions.push({
      id: `${point.latitude},${point.longitude},${index}`,
      label,
      detail: [place.state, place.country].filter(Boolean).join(', '),
      place,
    })
  })
  return suggestions
}

type BigDataPlace = {
  city?: unknown
  locality?: unknown
  principalSubdivision?: unknown
  postcode?: unknown
  countryName?: unknown
  localityInfo?: { administrative?: Array<{ name?: unknown; adminLevel?: unknown }> }
}

function districtFromBigData(data: BigDataPlace): string {
  const match = data.localityInfo?.administrative?.find((item) => item.adminLevel === 5)
  return text(match?.name).replace(/\s+district$/i, '')
}

async function reverseBigData(latitude: number, longitude: number, signal?: AbortSignal): Promise<BigDataPlace | null> {
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`
  const response = await fetch(url, { signal })
  if (!response.ok) return null
  return (await response.json()) as BigDataPlace
}

/** Reads the street from Photon and city, district, state, and PIN from the storefront reverse lookup. */
export async function reverseVendorPlace(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<VendorAddressPlace> {
  const [photon, area] = await Promise.all([
    photonFeatures(
      '/reverse',
      { lat: String(latitude), lon: String(longitude), limit: '5', lang: 'en' },
      signal,
    ).catch(() => [] as PhotonFeature[]),
    reverseBigData(latitude, longitude, signal).catch(() => null),
  ])
  const feature = photon.find((item) => indianFeature(item) && text(item.properties?.street))
    ?? photon.find((item) => indianFeature(item))
    ?? photon[0]
  const fromPhoton = feature
    ? addressFromPhoton(feature.properties ?? {}, latitude, longitude)
    : {
        address1: '',
        city: '',
        district: '',
        state: '',
        zipCode: '',
        country: 'India',
        latitude,
        longitude,
      }
  return {
    ...fromPhoton,
    city: text(area?.city) || text(area?.locality) || fromPhoton.city,
    district: (area ? districtFromBigData(area) : '') || fromPhoton.district,
    state: text(area?.principalSubdivision) || fromPhoton.state,
    zipCode: pin(area?.postcode) || fromPhoton.zipCode,
    country: text(area?.countryName) || fromPhoton.country,
  }
}

async function ipCoords(): Promise<{ latitude: number; longitude: number }> {
  const response = await fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en')
  if (!response.ok) throw new Error('Could not read your location.')
  const data = (await response.json()) as { latitude?: unknown; longitude?: unknown }
  if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') {
    throw new Error('Could not read your location.')
  }
  return { latitude: data.latitude, longitude: data.longitude }
}

/** Re-reads the pin so city, district, state, and PIN come from the location lookup. */
export async function completeVendorPlace(place: VendorAddressPlace, signal?: AbortSignal): Promise<VendorAddressPlace> {
  const reversed = await reverseVendorPlace(place.latitude, place.longitude, signal)
  return {
    address1: place.address1 || reversed.address1,
    city: reversed.city || place.city,
    district: reversed.district || place.district,
    state: reversed.state || place.state,
    zipCode: reversed.zipCode || place.zipCode,
    country: reversed.country || place.country,
    latitude: place.latitude,
    longitude: place.longitude,
  }
}

/** Current browser location. If the browser blocks GPS, use the same IP lookup the storefront falls back to. */
export async function currentVendorPlace(signal?: AbortSignal): Promise<VendorAddressPlace> {
  let coords: { latitude: number; longitude: number }
  try {
    coords = await requestBrowserCoords()
  } catch {
    coords = await ipCoords()
  }
  return reverseVendorPlace(coords.latitude, coords.longitude, signal)
}
