import type { VendorImageKind } from '@/shared/api'
import { IMAGE_FILE_ACCEPT, imageFileSelectionError } from '@/shared/lib/image-file'

/** Limits for store branding uploads (`THUMBNAIL` logo and `HOMEBANNER` home banner). */
export const MAX_STORE_LOGO_BYTES = 1 * 1024 * 1024
export const MAX_STORE_BANNER_BYTES = 5 * 1024 * 1024
export const STORE_IMAGE_ACCEPT = IMAGE_FILE_ACCEPT

const MAX_STORE_IMAGE_BYTES: Record<VendorImageKind, number> = {
  logo: MAX_STORE_LOGO_BYTES,
  banner: MAX_STORE_BANNER_BYTES,
}

export function storeImageSelectionError(
  kind: VendorImageKind,
  file: Pick<File, 'type' | 'size'>,
): string | null {
  return imageFileSelectionError(file, MAX_STORE_IMAGE_BYTES[kind], 'image')
}
