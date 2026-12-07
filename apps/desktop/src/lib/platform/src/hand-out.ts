import { toBase64 } from './bytes'
import { UNKNOWN_TYPE } from './mime'
import { answer, frameWord, handsOut, method, type OrdenSystem } from './mobile-bridge'
import { isMobile } from './tauri'

let turn: Promise<unknown> = Promise.resolve()
export function handOut(name: string, blob: Blob): Promise<boolean | null> {
  const out = method('handOut')
  if (!out) return isMobile ? shared(name, blob) : Promise.resolve(null)
  const mine = turn.then(() => bridged(out, name, blob))
  turn = mine.catch(() => undefined)
  return mine
}
async function bridged(out: OrdenSystem['handOut'], name: string, blob: Blob): Promise<boolean> {
  const said = await frameWord()
  if (!said) return false
  const base64 = toBase64(new Uint8Array(await blob.arrayBuffer()))
  return new Promise((done) => {
    const settle = (saved: boolean) => {
      answer('__ordenHandedOut', undefined)
      done(saved)
    }
    answer('__ordenHandedOut', (saved: unknown) => settle(saved === true))
    if (!asks(() => out(said, name, blob.type || UNKNOWN_TYPE, base64))) settle(false)
  })
}
interface Paper {
  width: number
  height: number
  landscape: boolean
}
export async function printOut(page: string | Blob, paper?: Paper): Promise<boolean> {
  const out = method('printOut')
  if (!out) return false
  const said = await frameWord()
  if (!said) return false
  const html = typeof page === 'string' ? page : await page.text()
  return asks(() => out(said, html, paper ? JSON.stringify(paper) : ''))
}
function asks(ask: () => boolean): boolean {
  try {
    return ask()
  } catch {
    return false
  }
}
async function shared(name: string, blob: Blob): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return null
  const file = new File([blob], name, { type: blob.type || UNKNOWN_TYPE })
  if (!navigator.canShare({ files: [file] })) return null
  try {
    await navigator.share({ files: [file] })
    return true
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? false : null
  }
}
function caught(event: MouseEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return
  const link = event.target.closest('a[download]')
  if (!(link instanceof HTMLAnchorElement) || !link.href) return
  event.preventDefault()
  const name = link.download || decodeURIComponent(link.pathname.split('/').pop() ?? '') || 'File'
  void fetch(link.href)
    .then((answered) => answered.blob())
    .then((blob) => handOut(name, blob))
    .catch(() => undefined)
}
let catching = false
export function catchDownloads(): void {
  if (catching || typeof window === 'undefined' || !handsOut()) return
  catching = true
  window.addEventListener('click', caught, { capture: true })
}
