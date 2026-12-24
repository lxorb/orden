import { toBase64 } from './bytes'
import { UNKNOWN_TYPE } from './mime'
import { log } from './log'
import { answer, handsOut, method, NoWord, type OrdenSystem, wordNow } from './mobile-bridge'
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
  const word = await wordNow()
  const base64 = toBase64(new Uint8Array(await blob.arrayBuffer()))
  const saved = new Promise<unknown>((done) => answer('__ordenHandedOut', done))
  taken(out(word, name, blob.type || UNKNOWN_TYPE, base64))
  return (await saved) === true
}
function taken(took: boolean): void {
  if (!took) throw new NoWord()
}
interface Paper {
  width: number
  height: number
  landscape: boolean
}
export async function printOut(page: string | Blob, paper?: Paper): Promise<void> {
  const out = method('printOut')
  const html = typeof page === 'string' ? page : await page.text()
  taken(out?.(await wordNow(), html, paper ? JSON.stringify(paper) : '') === true)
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
    .catch((error: unknown) => log('warn', `${name} could not be handed to the phone: ${String(error)}`))
}
let catching = false
export function catchDownloads(): void {
  if (catching || typeof window === 'undefined' || !handsOut()) return
  catching = true
  window.addEventListener('click', caught, { capture: true })
}
