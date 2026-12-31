import { useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { classifyPath } from './paths'
import { pageMetadata } from './metadata'
import { Seo } from './Seo'

/** Default titles and robots for the current route. Store and product pages replace this after data loads. */
export function RouteSeo() {
  const { pathname, search } = useLocation()
  const kind = classifyPath(pathname)
  const seo = useMemo(() => pageMetadata(pathname, search), [pathname, search])
  if (kind === 'store' || kind === 'product' || kind === 'store-contact') return null
  return <Seo document={seo} />
}
