import { IMAGE_FILE_ACCEPT, imageFileSelectionError } from '@/shared/lib/image-file'

/** The backend's limits for a platform category image (POST /v1/catalog/categories/{id}/image). */
export const MAX_CATEGORY_IMAGE_BYTES = 1024 * 1024
export const CATEGORY_IMAGE_ACCEPT = IMAGE_FILE_ACCEPT

export function categoryImageSelectionError(file: Pick<File, 'type' | 'size'>): string | null {
  return imageFileSelectionError(file, MAX_CATEGORY_IMAGE_BYTES, 'image')
}
