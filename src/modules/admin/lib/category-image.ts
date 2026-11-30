/** The backend's limits for a platform category image (POST /v1/catalog/categories/{id}/image). */
export const MAX_CATEGORY_IMAGE_BYTES = 1024 * 1024
export const CATEGORY_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'

/**
 * Checked before upload so a wrong file is refused at once. The server checks the file's
 * content again, so a renamed file is still refused there.
 */
export function categoryImageSelectionError(file: Pick<File, 'type' | 'size'>): string | null {
  if (!CATEGORY_IMAGE_ACCEPT.split(',').includes(file.type)) return 'Choose a JPEG, PNG, WebP or GIF image.'
  if (file.size > MAX_CATEGORY_IMAGE_BYTES) return 'Choose an image of 1 MB or smaller.'
  return null
}
