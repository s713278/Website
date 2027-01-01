import type { SeoDocument } from './metadata'
import { absoluteUrl, PREFERRED_SITE_ORIGIN, SITE_LOCALE, SITE_NAME } from './site'

const JSON_LD_ATTR = 'data-mithra-jsonld'

/** Keep the open document aligned with the current public page. */
export function applySeo(doc: SeoDocument, origin = currentOrigin()) {
  const previousTitle = document.title
  document.title = doc.title
  const canonical = absoluteUrl(doc.canonicalPath, origin)
  const image = doc.image ? absoluteUrl(doc.image, origin) : ''
  const restore = [
    setMeta('name', 'description', doc.description),
    setMeta('name', 'robots', doc.robots),
    setCanonical(canonical),
    setMeta('property', 'og:type', doc.ogType),
    setMeta('property', 'og:title', doc.title),
    setMeta('property', 'og:description', doc.description),
    setMeta('property', 'og:url', canonical),
    setMeta('property', 'og:site_name', SITE_NAME),
    setMeta('property', 'og:locale', SITE_LOCALE),
    setMeta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
    setMeta('name', 'twitter:title', doc.title),
    setMeta('name', 'twitter:description', doc.description),
    image ? setMeta('property', 'og:image', image) : null,
    image ? setMeta('name', 'twitter:image', image) : null,
    setJsonLd(doc.jsonLd),
  ]
  return () => {
    document.title = previousTitle
    for (const undo of restore) undo?.()
  }
}

function currentOrigin() {
  const configured = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_PUBLIC_SITE_URL?.trim() : ''
  if (configured && /^https?:\/\//i.test(configured)) return configured.replace(/\/+$/, '')
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin
  return PREFERRED_SITE_ORIGIN
}

function setCanonical(href: string) {
  let element = document.head.querySelector('link[rel="canonical"]')
  const created = !element
  if (!element) {
    element = document.createElement('link')
    element.setAttribute('rel', 'canonical')
    document.head.append(element)
  }
  const previous = element.getAttribute('href')
  element.setAttribute('href', href)
  return () => {
    if (created) element?.remove()
    else if (previous == null) element?.removeAttribute('href')
    else element?.setAttribute('href', previous)
  }
}

function setJsonLd(blocks: SeoDocument['jsonLd']) {
  for (const node of document.head.querySelectorAll(`script[${JSON_LD_ATTR}]`)) node.remove()
  const created: HTMLScriptElement[] = []
  for (const block of blocks) {
    const script = document.createElement('script')
    script.type = 'application/ld+json'
    script.setAttribute(JSON_LD_ATTR, 'true')
    script.textContent = JSON.stringify(block)
    document.head.append(script)
    created.push(script)
  }
  return () => {
    for (const script of created) script.remove()
  }
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  const selector = `meta[${attr}="${key}"]`
  let element = document.head.querySelector(selector)
  const created = !element
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attr, key)
    document.head.append(element)
  }
  const previous = element.getAttribute('content')
  element.setAttribute('content', content)
  return () => {
    if (created) element?.remove()
    else if (previous == null) element?.removeAttribute('content')
    else element?.setAttribute('content', previous)
  }
}
