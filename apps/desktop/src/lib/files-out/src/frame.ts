import { invoke, printOut, printsOut } from '../../platform/src/api'

export interface PaperInches {
  width: number
  height: number
  margin: number
  landscape: boolean
}
export const pageBytes = async (page: string | Blob): Promise<Uint8Array> =>
  typeof page === 'string' ? new TextEncoder().encode(page) : new Uint8Array(await page.arrayBuffer())
export function printOnPhone(html: string | Blob, page?: PaperInches): Promise<void> {
  if (printsOut()) return printOut(html, page).then(() => undefined)
  return pageBytes(html)
    .then((bytes) => invoke('print_page', { bytes, page: page ?? null }))
    .then(
      () => undefined,
      () => undefined,
    )
}
export function printInFrame(html: string): Promise<void> {
  return new Promise((resolve) => {
    const from = document.activeElement
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;'
    let done = false
    const finish = () => {
      if (done) return
      done = true
      const ours = document.activeElement === frame
      frame.remove()
      if (ours && from instanceof HTMLElement && from.isConnected) from.focus()
      resolve()
    }
    const show = async () => {
      const inner = frame.contentWindow
      if (!inner) {
        finish()
        return
      }
      await inner.document.fonts.ready.catch(() => undefined)
      inner.addEventListener('afterprint', finish, { once: true })
      inner.focus()
      inner.print()
      window.setTimeout(finish, 5 * 60 * 1000)
    }
    frame.addEventListener('load', () => void show().catch(finish))
    frame.srcdoc = html
    document.body.append(frame)
  })
}
