import { escapeHtml } from './escape'
import type { SeoDocument } from './metadata'
import { absoluteUrl, PREFERRED_SITE_ORIGIN, SITE_LOCALE, SITE_NAME } from './site'

export function seoHeadTags(doc: SeoDocument, origin = PREFERRED_SITE_ORIGIN) {
  const canonical = absoluteUrl(doc.canonicalPath, origin)
  const image = doc.image ? absoluteUrl(doc.image, origin) : ''
  const tags = [
    `<title>${escapeHtml(doc.title)}</title>`,
    `<meta name="description" content="${escapeHtml(doc.description)}">`,
    `<meta name="robots" content="${doc.robots}">`,
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    `<meta property="og:type" content="${doc.ogType}">`,
    `<meta property="og:title" content="${escapeHtml(doc.title)}">`,
    `<meta property="og:description" content="${escapeHtml(doc.description)}">`,
    `<meta property="og:url" content="${escapeHtml(canonical)}">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    `<meta property="og:locale" content="${SITE_LOCALE}">`,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escapeHtml(doc.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(doc.description)}">`,
  ]
  if (image) {
    tags.push(`<meta property="og:image" content="${escapeHtml(image)}">`)
    tags.push(`<meta name="twitter:image" content="${escapeHtml(image)}">`)
  }
  for (const block of doc.jsonLd) {
    tags.push(`<script type="application/ld+json">${JSON.stringify(block).replace(/</g, '\\u003c')}</script>`)
  }
  return tags.join('\n')
}

export function seoNoscript(doc: SeoDocument) {
  const paragraphs = doc.body.map((line) => `<p>${escapeHtml(line)}</p>`).join('')
  const links = doc.links
    .map((link) => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`)
    .join('')
  return `<noscript data-seo-fallback="true"><article><h1>${escapeHtml(doc.heading)}</h1>${paragraphs}${
    links ? `<nav><ul>${links}</ul></nav>` : ''
  }</article></noscript>`
}

/** Rewrite the SPA shell so crawlers receive unique titles, canonicals and JSON-LD. */
export function injectSeoIntoHtml(html: string, doc: SeoDocument, origin = PREFERRED_SITE_ORIGIN) {
  let next = html
  next = next.replace(/<title>[\s\S]*?<\/title>/i, '')
  next = next.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, '')
  next = next.replace(/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i, '')
  next = next.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, '')
  const head = seoHeadTags(doc, origin)
  if (/<\/head>/i.test(next)) next = next.replace(/<\/head>/i, `${head}\n</head>`)
  else next = `${head}\n${next}`
  const fallback = seoNoscript(doc)
  if (/<div id="root"><\/div>/i.test(next)) {
    next = next.replace(/<div id="root"><\/div>/i, `<div id="root"></div>\n${fallback}`)
  } else if (/<\/body>/i.test(next)) {
    next = next.replace(/<\/body>/i, `${fallback}\n</body>`)
  }
  return next
}

export function standaloneSeoDocument(doc: SeoDocument, origin = PREFERRED_SITE_ORIGIN) {
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${seoHeadTags(doc, origin)}
</head>
<body>
${seoNoscript(doc).replace('noscript', 'div')}
</body>
</html>`
}
