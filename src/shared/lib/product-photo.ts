import { IMAGE_FILE_ACCEPT, imageFileSelectionError } from '@/shared/lib/image-file'

/** The backend's limits for a vendor product photo (`image_type=PRODUCT`). */
export const MAX_PRODUCT_PHOTO_BYTES = 3 * 1024 * 1024
export const PRODUCT_PHOTO_ACCEPT = IMAGE_FILE_ACCEPT

export function productPhotoSelectionError(file: Pick<File, 'type' | 'size'>): string | null {
  return imageFileSelectionError(file, MAX_PRODUCT_PHOTO_BYTES, 'photo')
}
