import { afterEach, describe, expect, it, vi } from 'vitest'
import { addressFromPhoton, reverseVendorPlace, searchVendorPlaces } from './vendor-address-location'

afterEach(() => {
  vi.unstubAllGlobals()
})

function photonResponse(features: unknown[]) {
  return {
    ok: true,
    json: async () => ({ features }),
  }
}

describe('vendor address location', () => {
  it('maps a Photon place onto the vendor address fields', () => {
    expect(addressFromPhoton({
      housenumber: '1-23',
      street: 'Main Road',
      type: 'house',
      city: 'Mirdoddi',
      district: 'Siddipet District',
      state: 'Telangana',
      postcode: '502108',
      country: 'India',
    }, 18.04, 78.82)).toEqual({
      address1: '1-23 Main Road',
      city: 'Mirdoddi',
      district: 'Siddipet',
      state: 'Telangana',
      zipCode: '502108',
      country: 'India',
      latitude: 18.04,
      longitude: 78.82,
    })
  })

  it('searches Indian places and reads a pin back into address fields', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('bigdatacloud.net')) {
        return {
          ok: true,
          json: async () => ({
            city: 'Mirdoddi',
            principalSubdivision: 'Telangana',
            postcode: '502108',
            countryName: 'India',
            localityInfo: { administrative: [{ name: 'Siddipet district', adminLevel: 5 }] },
          }),
        }
      }
      if (url.includes('/api/')) {
        return photonResponse([{
          properties: {
            name: 'Main Road',
            type: 'street',
            city: 'Mirdoddi',
            district: 'Siddipet',
            state: 'Telangana',
            postcode: '502108',
            country: 'India',
            countrycode: 'IN',
          },
          geometry: { coordinates: [78.8215, 18.0415] },
        }])
      }
      return photonResponse([{
        properties: {
          street: 'Main Road',
          type: 'street',
          city: 'Mirdoddi',
          county: 'Siddipet',
          state: 'Telangana',
          postcode: '502108',
          country: 'India',
          countrycode: 'IN',
        },
        geometry: { coordinates: [78.8215, 18.0415] },
      }])
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(searchVendorPlaces('Mirdoddi')).resolves.toEqual([{
      id: '18.0415,78.8215,0',
      label: 'Main Road, Mirdoddi, Siddipet, Telangana, 502108',
      detail: 'Telangana, India',
      place: {
        address1: 'Main Road',
        city: 'Mirdoddi',
        district: 'Siddipet',
        state: 'Telangana',
        zipCode: '502108',
        country: 'India',
        latitude: 18.0415,
        longitude: 78.8215,
      },
    }])

    await expect(reverseVendorPlace(18.0415, 78.8215)).resolves.toMatchObject({
      address1: 'Main Road',
      city: 'Mirdoddi',
      district: 'Siddipet',
      state: 'Telangana',
      zipCode: '502108',
      country: 'India',
    })
  })
})
