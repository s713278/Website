export function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function clipText(value: string, max = 160) {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return `${text.slice(0, max - 1).trimEnd()}…`
}

export function firstSentence(value: string | undefined) {
  const text = value?.replace(/\s+/g, ' ').trim() ?? ''
  if (!text) return ''
  const dot = text.indexOf('. ')
  return dot === -1 ? text : text.slice(0, dot + 1)
}
