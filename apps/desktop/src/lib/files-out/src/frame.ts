import { invoke, printOut, printsOut } from '../../platform/src/api'

export interface PaperInches {
  width: number
  height: number
  margin: number
  landscape: boolean
}
export async function printOnPhone(html: Blob, page?: PaperInches): Promise<void> {
  if (printsOut()) await printOut(html, page)
  else await invoke('print_page', { bytes: new Uint8Array(await html.arrayBuffer()), page: page ?? null })
}
export function printInFrame(html: string): Promise<void> {
  const from = document.activeElement
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;'
  const show = async (finish: () => void) => {
    const inner = frame.contentWindow
    if (!inner) throw new Error('the print frame has no window')
    await inner.document.fonts.ready
    inner.addEventListener('afterprint', finish, { once: true })
    inner.focus()
    inner.print()
    window.setTimeout(finish, 5 * 60 * 1000)
  }
  return new Promise<void>((resolve, reject) => {
    frame.addEventListener('load', () => void show(resolve).catch(reject))
    frame.srcdoc = html
    document.body.append(frame)
  }).finally(() => {
    const ours = document.activeElement === frame
    frame.remove()
    if (ours && from instanceof HTMLElement && from.isConnected) from.focus()
  })
}
