import { useEffect } from 'react'
import { applySeo } from './apply-seo'
import type { SeoDocument } from './metadata'

export function Seo({ document: seo }: { document: SeoDocument }) {
  useEffect(() => applySeo(seo), [seo])
  return null
}
