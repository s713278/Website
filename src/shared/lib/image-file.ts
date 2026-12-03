/** The image types the backend accepts for a product photo or a category image. */
export const IMAGE_FILE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'

const MB = 1024 * 1024

/**
 * Checked before upload so a wrong file is refused at once. The server checks the file's
 * content again, so a renamed file is still refused there.
 */
export function imageFileSelectionError(
  file: Pick<File, 'type' | 'size'>,
  maxBytes: number,
  noun: 'photo' | 'image',
): string | null {
  if (!IMAGE_FILE_ACCEPT.split(',').includes(file.type)) return `Choose a JPEG, PNG, WebP or GIF ${noun}.`
  if (file.size > maxBytes) return `Choose ${noun === 'image' ? 'an' : 'a'} ${noun} of ${maxBytes / MB} MB or smaller.`
  return null
}
