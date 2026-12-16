import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiErrorFromResponse, getHttp } from '@mithra/api-client'
import { resetDemoState } from '../fixtures/demo-state'
import { vendorImagesService } from './vendor-images.service'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))
beforeEach(() => {
  live = true
  resetDemoState()
})
afterEach(() => {
  vi.restoreAllMocks()
  resetDemoState()
})

describe('vendor image contract', () => {
  it('keeps a 404 as a failed read while a sibling image can succeed independently', async () => {
    vi.spyOn(getHttp(), 'get').mockImplementation(async (_path, config) => {
      const params = config?.params
      if (params && typeof params === 'object' && 'image_type' in params && params.image_type === 'THUMBNAIL') {
        throw apiErrorFromResponse(404, { success: false, failure_reason: 'Vendor #91 not found', user_message: 'No data found!!' })
      }
      return { data: { success: true, data: { image_url: 'https://images.example.test/banner.png' } } }
    })
    await expect(vendorImagesService.getImage('91', 'logo')).rejects.toMatchObject({ status: 404 })
    await expect(vendorImagesService.getImage('91', 'banner')).resolves.toBe('https://images.example.test/banner.png')
  })

  it('reads a never-uploaded image as no image', async () => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue({ data: { success: true, data: {
      message: 'Vendor logo image not found', image_url: null, image_type: 'THUMBNAIL', reference_id: 620,
    } } })
    await expect(vendorImagesService.getImage('91', 'logo')).resolves.toBeNull()
  })

  it('keeps other read failures as errors', async () => {
    vi.spyOn(getHttp(), 'get').mockRejectedValue(apiErrorFromResponse(500, { success: false, failure_reason: 'boom' }))
    await expect(vendorImagesService.getImage('91', 'logo')).rejects.toMatchObject({ status: 500 })
  })
  it('stores and replaces demo logo and banner in memory per vendor, off the network', async () => {
    live = false
    const get = vi.spyOn(getHttp(), 'get').mockRejectedValue(new Error('Unexpected request'))
    const post = vi.spyOn(getHttp(), 'post').mockRejectedValue(new Error('Unexpected request'))
    const revoke = vi.spyOn(URL, 'revokeObjectURL')

    await expect(vendorImagesService.getImage('demo-1', 'logo')).resolves.toBeNull()
    await expect(vendorImagesService.getImage('demo-1', 'banner')).resolves.toBeNull()

    const firstLogo = await vendorImagesService.uploadImage(
      'demo-1',
      'logo',
      new File(['png'], 'logo-1.png', { type: 'image/png' }),
    )
    expect(firstLogo).toMatch(/^blob:/)
    await expect(vendorImagesService.getImage('demo-1', 'logo')).resolves.toBe(firstLogo)
    // Sibling slot and other vendors remain independent.
    await expect(vendorImagesService.getImage('demo-1', 'banner')).resolves.toBeNull()
    await expect(vendorImagesService.getImage('demo-2', 'logo')).resolves.toBeNull()

    const bannerUrl = await vendorImagesService.uploadImage(
      'demo-1',
      'banner',
      new File(['webp'], 'banner.webp', { type: 'image/webp' }),
    )
    expect(bannerUrl).toMatch(/^blob:/)
    await expect(vendorImagesService.getImage('demo-1', 'banner')).resolves.toBe(bannerUrl)

    const replacedLogo = await vendorImagesService.uploadImage(
      'demo-1',
      'logo',
      new File(['png'], 'logo-2.png', { type: 'image/png' }),
    )
    expect(replacedLogo).toMatch(/^blob:/)
    expect(replacedLogo).not.toBe(firstLogo)
    expect(revoke).toHaveBeenCalledWith(firstLogo)
    await expect(vendorImagesService.getImage('demo-1', 'logo')).resolves.toBe(replacedLogo)

    expect(get).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it('aborts demo store image reads and uploads when signal is aborted', async () => {
    live = false
    const controller = new AbortController()
    controller.abort()

    await expect(vendorImagesService.getImage('demo-1', 'logo', { signal: controller.signal }))
      .rejects.toThrow()
    await expect(
      vendorImagesService.uploadImage(
        'demo-1',
        'logo',
        new File(['png'], 'logo.png', { type: 'image/png' }),
        { signal: controller.signal },
      ),
    ).rejects.toThrow()
    await expect(vendorImagesService.getImage('demo-1', 'logo')).resolves.toBeNull()
  })

  it('reads both image types with query parameters and preserves an absent image', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockImplementation(async (_path, config) => ({
      data: { success: true, data: { image_url: config?.params && typeof config.params === 'object' && 'image_type' in config.params && config.params.image_type === 'THUMBNAIL' ? 'https://images.example.test/logo.png' : null } },
    }))
    const controller = new AbortController()
    await expect(vendorImagesService.getImage('91', 'logo', { signal: controller.signal })).resolves.toBe('https://images.example.test/logo.png')
    await expect(vendorImagesService.getImage('91', 'banner', { signal: controller.signal })).resolves.toBeNull()
    expect(get.mock.calls.map(([path, config]) => [path, config?.params, config?.signal])).toEqual([
      ['/v1/vendors/91/images', { image_type: 'THUMBNAIL' }, controller.signal],
      ['/v1/vendors/91/images', { image_type: 'HOMEBANNER' }, controller.signal],
    ])
  })

  it('uploads logo as THUMBNAIL and banner as HOMEBANNER in multipart for any vendorId', async () => {
    const post = vi.spyOn(getHttp(), 'post')
      .mockResolvedValueOnce({ data: { success: true, data: { image_url: 'https://images.example.test/logo.png' } } })
      .mockResolvedValueOnce({ data: { success: true, data: { image_url: 'https://images.example.test/banner.gif' } } })
    const logoFile = new File(['png'], 'logo.png', { type: 'image/png' })
    const bannerFile = new File(['gif'], 'banner.gif', { type: 'image/gif' })
    const controller = new AbortController()

    await expect(vendorImagesService.uploadImage('42', 'logo', logoFile, { signal: controller.signal }))
      .resolves.toBe('https://images.example.test/logo.png')
    await expect(vendorImagesService.uploadImage('91', 'banner', bannerFile, { signal: controller.signal }))
      .resolves.toBe('https://images.example.test/banner.gif')

    const [logoPath, logoBody, logoConfig] = post.mock.calls[0]
    expect(logoPath).toBe('/v1/vendors/42/images')
    expect(logoBody).toBeInstanceOf(FormData)
    if (!(logoBody instanceof FormData)) throw new Error('Expected multipart body')
    expect(logoBody.get('file')).toBe(logoFile)
    expect([...logoBody.keys()]).toEqual(['file'])
    expect(logoConfig).toMatchObject({ params: { image_type: 'THUMBNAIL' }, signal: controller.signal })

    const [bannerPath, bannerBody, bannerConfig] = post.mock.calls[1]
    expect(bannerPath).toBe('/v1/vendors/91/images')
    expect(bannerBody).toBeInstanceOf(FormData)
    if (!(bannerBody instanceof FormData)) throw new Error('Expected multipart body')
    expect(bannerBody.get('file')).toBe(bannerFile)
    expect([...bannerBody.keys()]).toEqual(['file'])
    expect(bannerConfig).toMatchObject({ params: { image_type: 'HOMEBANNER' }, signal: controller.signal })
  })

  it.each([{}, { image_url: 'blob:local' }, { image_url: 123 }])('rejects unreadable responses rather than clearing a saved image: %j', async (data) => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue({ data: { success: true, data } })
    await expect(vendorImagesService.getImage('91', 'logo')).rejects.toThrow('Could not read the saved image')
  })

  it('does not report an upload as saved without a returned URL', async () => {
    vi.spyOn(getHttp(), 'post').mockResolvedValue({ data: { success: true, data: { image_url: null } } })
    await expect(vendorImagesService.uploadImage('91', 'logo', new File(['png'], 'logo.png', { type: 'image/png' })))
      .rejects.toThrow('did not return an image URL')
  })

  it('rejects a success:false response even over HTTP 200', async () => {
    vi.spyOn(getHttp(), 'post').mockResolvedValue({ data: { success: false, message: 'Upload refused' } })
    await expect(vendorImagesService.uploadImage('91', 'logo', new File(['png'], 'logo.png', { type: 'image/png' })))
      .rejects.toThrow()
  })

  it('reads a product photo by vendor product id and keeps an absent one as no photo', async () => {
    const get = vi.spyOn(getHttp(), 'get')
      .mockResolvedValueOnce({ data: { success: true, data: { image_url: 'https://images.example.test/p418.webp', image_type: 'PRODUCT', reference_id: 418 } } })
      .mockResolvedValueOnce({ data: { success: true, data: { image_url: null, image_type: 'PRODUCT', reference_id: 419 } } })
    const controller = new AbortController()
    await expect(vendorImagesService.getProductImage('91', '418', { signal: controller.signal })).resolves.toBe('https://images.example.test/p418.webp')
    await expect(vendorImagesService.getProductImage('91', '419')).resolves.toBeNull()
    expect(get.mock.calls[0]).toEqual([
      '/v1/vendors/91/images',
      expect.objectContaining({ params: { image_type: 'PRODUCT', reference_id: 418 }, signal: controller.signal }),
    ])
  })

  it('uploads a product photo with only the file in multipart and the product in the query', async () => {
    const post = vi.spyOn(getHttp(), 'post').mockResolvedValue({ data: {
      success: true, data: { image_url: 'https://images.example.test/p418-new.webp', image_type: 'PRODUCT', reference_id: 418 },
    } })
    const file = new File(['webp'], 'tomato.webp', { type: 'image/webp' })
    await expect(vendorImagesService.uploadProductImage('91', '418', file)).resolves.toBe('https://images.example.test/p418-new.webp')
    const [path, body, config] = post.mock.calls[0]
    expect(path).toBe('/v1/vendors/91/images')
    if (!(body instanceof FormData)) throw new Error('Expected multipart body')
    expect([...body.keys()]).toEqual(['file'])
    expect(body.get('file')).toBe(file)
    expect(config).toMatchObject({ params: { image_type: 'PRODUCT', reference_id: 418 } })
  })

  it('does not report a product photo as saved without a returned URL', async () => {
    vi.spyOn(getHttp(), 'post').mockResolvedValue({ data: { success: true, data: { image_url: null } } })
    await expect(vendorImagesService.uploadProductImage('91', '418', new File(['png'], 'p.png', { type: 'image/png' })))
      .rejects.toThrow('did not return a photo URL')
  })

  it('keeps demo product photos in this tab, off the network', async () => {
    live = false
    const get = vi.spyOn(getHttp(), 'get').mockRejectedValue(new Error('Unexpected request'))
    const post = vi.spyOn(getHttp(), 'post').mockRejectedValue(new Error('Unexpected request'))
    await expect(vendorImagesService.getProductImage('demo', 'demo-p1')).resolves.toBeNull()
    const url = await vendorImagesService.uploadProductImage('demo', 'demo-p1', new File(['png'], 'p.png', { type: 'image/png' }))
    expect(url).toMatch(/^blob:/)
    await expect(vendorImagesService.getProductImage('demo', 'demo-p1')).resolves.toBe(url)
    expect(get).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })
})
