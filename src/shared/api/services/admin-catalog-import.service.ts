import { adminService, ApiError } from '@mithra/api-client'
import { isLiveApi } from '../mode'
import type { RequestOptions } from '../types'
import { demoDelay } from './demo-delay'

const TEMPLATE_PATH = '/v1/admin/vendors/catalog-import/template'
const UTF8_BOM = '\uFEFF'

export const CATALOG_IMPORT_TEMPLATE_FILENAME = 'vendor-catalog-import-template.csv'

const DEMO_CATALOG_TEMPLATE_CSV = [
  'category,product,qty,unit,price,mrp,description,sku_code',
  'Pickles & Podi,Amla Pickle,500,gr,200,220,Homemade amla pickle,AML-500',
  'Pickles & Podi,Gunpowder,250,gr,140,150,Homemade podi,GUN-250',
  'Breakfast Items,Idli,2,pcs,30,30,Soft steamed rice cakes,IDL-2PC',
].join('\n')

function ensureUtf8Bom(csv: string): string {
  return csv.startsWith(UTF8_BOM) ? csv : `${UTF8_BOM}${csv}`
}

/** Downloads the UTF-8 CSV template for admin catalog import. */
async function downloadTemplate(config: RequestOptions = {}): Promise<string> {
  if (!isLiveApi()) {
    await demoDelay(config.signal)
    return ensureUtf8Bom(DEMO_CATALOG_TEMPLATE_CSV)
  }

  const raw = await adminService.downloadCatalogTemplate(config)
  if (typeof raw !== 'string') {
    throw new ApiError(
      'The catalog template could not be read. Please try again.',
      502,
      raw,
      TEMPLATE_PATH,
      'server',
    )
  }
  if (!raw.replace(/^\uFEFF/, '').trim()) {
    throw new ApiError(
      'The catalog template was empty. Please try again.',
      502,
      raw,
      TEMPLATE_PATH,
      'server',
    )
  }
  return ensureUtf8Bom(raw)
}

export const adminCatalogImportService = { downloadTemplate }
