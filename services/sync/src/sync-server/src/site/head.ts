const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character)
}
interface Head {
  title: string
  site: string
  url: string
  description: string | undefined
  image: string | undefined
  author: string | null
  date: string | undefined
}
function meta(key: 'name' | 'property', name: string, content: string | null | undefined): string {
  return content ? `<meta ${key}="${name}" content="${escape(content)}">` : ''
}
export function headOf(head: Head, sheets: readonly string[]): string {
  return [
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escape(head.title)}</title>`,
    meta('name', 'description', head.description),
    meta('name', 'author', head.author),
    `<link rel="canonical" href="${escape(head.url)}">`,
    meta('property', 'og:type', 'article'),
    meta('property', 'og:title', head.title),
    meta('property', 'og:description', head.description),
    meta('property', 'og:url', head.url),
    meta('property', 'og:site_name', head.site),
    meta('property', 'og:image', head.image),
    meta('property', 'article:published_time', head.date),
    meta('name', 'twitter:card', head.image ? 'summary_large_image' : 'summary'),
    meta('name', 'twitter:title', head.title),
    meta('name', 'twitter:description', head.description),
    meta('name', 'twitter:image', head.image),
    ...sheets.map((href) => `<link rel="stylesheet" href="${escape(href)}">`),
  ]
    .filter(Boolean)
    .join('\n')
}
