import { drawing, viewHtml } from '../../../chat-kit/src/api'
import { imageUrl, picturesDrawn } from '../../../platform/src/api'
import { host } from './host'

const MOST_KEPT = 2000
const kept = new Map<string, string>()
let keptAt = ''
export function bodyHtml(body: string, from: string | null = null): string {
  const at = `${String(host().linksVersion())} ${drawing.version} ${String(picturesDrawn())}`
  if (keptAt !== at) {
    kept.clear()
    keptAt = at
  }
  const key = `${from ?? ''}\0${body}`
  const known = kept.get(key)
  if (known !== undefined) return known
  const html = viewHtml(body, {
    escapeHtml: true,
    breaks: true,
    resolvePicture: (src) => imageUrl(src),
    resolveLink: (link) => {
      if (!link.target) return null
      const found = host().linkTarget(from, link.target)
      return found === null ? null : { href: found }
    },
  })
  if (kept.size >= MOST_KEPT) {
    const oldest = kept.keys().next().value
    if (oldest !== undefined) kept.delete(oldest)
  }
  kept.set(key, html)
  return html
}
export function firstLine(body: string): string {
  const end = body.indexOf('\n')
  return end === -1 ? body : body.slice(0, end)
}
export function onlyEmoji(body: string): boolean {
  const trimmed = body.trim()
  if (!trimmed || trimmed.length > 24) return false
  return (
    /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u.test(trimmed) &&
    !/^[\d#*\s]+$/.test(trimmed)
  )
}
