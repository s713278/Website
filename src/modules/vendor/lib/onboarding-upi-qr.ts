import { getErrorMessage, isApiError, vendorImagesService } from '@/shared/api'
import { IMAGE_FILE_ACCEPT, imageFileSelectionError } from '@/shared/lib/image-file'
import type { OnboardingRuntimeState, ValidationIssue, VendorOnboardingDraftV1 } from '../types/onboarding'
import { assertImageSaveCurrent, type ImageSaveOptions } from './onboarding-images'

/** Controller and prompt limit for `image_type=UPI_QR`. */
export const MAX_UPI_QR_BYTES = 1 * 1024 * 1024
export const UPI_QR_ACCEPT = IMAGE_FILE_ACCEPT

export function upiQrSelectionError(file: Pick<File, 'type' | 'size'>): string | null {
  const invalid = imageFileSelectionError(file, MAX_UPI_QR_BYTES, 'image')
  return invalid && `${invalid} Your previous QR is unchanged.`
}

export function upiQrSaveMessage(error: unknown): string {
  if (isApiError(error) && error.status === 403) return 'Only the store owner can manage the payment QR code.'
  if (isApiError(error) && error.status === 400) return 'Upload a JPEG/PNG/WebP/GIF image up to 1 MB.'
  return getErrorMessage(error, 'Could not upload this QR code. Please try again.')
}

export class UpiQrSaveError extends Error {
  readonly issues: ValidationIssue[]

  constructor(issues: ValidationIssue[]) {
    super(issues.map((issue) => issue.message).join(' '))
    this.name = 'UpiQrSaveError'
    this.issues = issues
  }
}

export function upiEnabled(draft: VendorOnboardingDraftV1): boolean {
  return draft.payments.some((payment) => payment.type === 'PRE_PAID' && payment.enabled)
}

/** Upload a pending QR before the checkout PUT. A later PUT failure keeps the uploaded URL. */
export async function savePendingUpiQr(
  vendorId: string,
  draft: VendorOnboardingDraftV1,
  runtime: OnboardingRuntimeState,
  options: ImageSaveOptions & { onUploadedQr?: (file: File, url: string) => void } = {},
): Promise<string | null> {
  const file = runtime.upiQrFile
  if (!file || !upiEnabled(draft)) return runtime.savedUpiQrUrl
  assertImageSaveCurrent(options)
  const invalid = upiQrSelectionError(file)
  if (invalid) throw new UpiQrSaveError([{ step: 8, field: 'upi-qr-file', message: invalid }])
  try {
    const url = await vendorImagesService.uploadUpiQr(vendorId, file, { signal: options.signal })
    assertImageSaveCurrent(options)
    options.onUploadedQr?.(file, url)
    return url
  } catch (error) {
    assertImageSaveCurrent(options)
    throw new UpiQrSaveError([{ step: 8, field: 'upi-qr-file', message: upiQrSaveMessage(error) }])
  }
}
