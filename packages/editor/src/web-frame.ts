import { element } from './element'

const SANDBOX = new Set([
  'allow-scripts',
  'allow-same-origin',
  'allow-presentation',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-forms',
])
export const FRAME_REFERRER = 'origin'
const ALLOW = new Set([
  'accelerometer',
  'autoplay',
  'clipboard-write',
  'encrypted-media',
  'fullscreen',
  'gyroscope',
  'picture-in-picture',
  'web-share',
])
export function framedPage(
  address: string,
  own: string | undefined = typeof location === 'undefined' ? undefined : location.origin,
): string | null {
  try {
    const url = new URL(address)
    if (url.protocol !== 'https:' || url.origin === own) return null
    return url.toString()
  } catch {
    return null
  }
}
const allowed = (written: string | undefined, list: ReadonlySet<string>, between: string): string =>
  (written ?? '')
    .split(/[\s;]+/)
    .filter((one) => list.has(one))
    .join(between)
export const frameSandbox = (written: string | undefined): string => allowed(written, SANDBOX, ' ')
function known(frame: HTMLIFrameElement, sandbox: string): string {
  try {
    return sandbox
      .split(' ')
      .filter((one) => frame.sandbox.supports(one))
      .join(' ')
  } catch {
    return sandbox
  }
}
export const framePermissions = (written: string | undefined): string => allowed(written, ALLOW, '; ')
function pageFrame(card: HTMLElement, title: string): HTMLIFrameElement | null {
  const source = framedPage(card.dataset.frame ?? '')
  if (source === null) return null
  const frame = element('iframe', 'embed-frame', {
    allow: framePermissions(card.dataset.allow) || null,
    referrerpolicy: FRAME_REFERRER,
    loading: 'lazy',
    title,
  })
  frame.setAttribute('sandbox', known(frame, frameSandbox(card.dataset.sandbox)))
  frame.src = source
  return frame
}
export function loadEmbed(card: HTMLElement): boolean {
  if (card.dataset.loaded !== undefined) return false
  const said = card.textContent.trim()
  const title = said || (card.dataset.provider ?? 'embed')
  const frame = pageFrame(card, title)
  if (frame === null) return false
  card.textContent = ''
  card.dataset.loaded = ''
  card.append(frame)
  return true
}
export function embedClicks(root: HTMLElement): () => void {
  const clicked = (event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const card = target.closest('.embed-web')
    if (!(card instanceof HTMLElement)) return
    if (loadEmbed(card)) event.preventDefault()
  }
  root.addEventListener('click', clicked)
  return () => root.removeEventListener('click', clicked)
}
