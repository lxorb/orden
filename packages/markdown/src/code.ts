import { escapeAll } from './html'

const TITLED = /^title\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/i
const FIRST_WORD = /^\S+/
export const languageIn = (info: string): string => FIRST_WORD.exec(info.trim())?.[0] ?? ''
export function captionIn(info: string): string {
  const trimmed = info.trim()
  const rest = trimmed.slice(languageIn(trimmed).length).trim()
  const titled = TITLED.exec(rest)
  return titled ? (titled[1] ?? titled[2] ?? titled[3] ?? '') : rest
}
export const COPY_CODE = 'Copy code'
export const COPIED = 'Copied'
const SHEETS =
  '<path d="M4.5 4.5V3a1 1 0 0 1 1-1H10a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1H8.5"/>' +
  '<path d="M3 4.5h4.5a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z"/>'
const TICK = '<path d="M2.8 6.8l2.4 2.4 5-5.4"/>'
const faceOf = (mark: string, words: string): string =>
  `<span class="orden-copy-face"><svg viewBox="0 0 13 13" aria-hidden="true">${mark}</svg><span>${words}</span></span>`
export const copyFace = (label: string): string =>
  `<span class="orden-copy-faces">${faceOf(SHEETS, escapeAll(label))}${faceOf(TICK, COPIED)}</span>`
interface CopyButton {
  title: string
  innerHTML: string
  classList: { add(name: string): void; remove(name: string): void }
  getBoundingClientRect(): unknown
  addEventListener(type: 'animationend', ended: () => void, options: { once: boolean }): void
}
export function dressCopy(button: CopyButton, label: string): void {
  button.classList.add('orden-copy')
  button.title = label
  button.innerHTML = copyFace(label)
}
export function showCopied(button: Pick<CopyButton, 'classList' | 'getBoundingClientRect' | 'addEventListener'>): void {
  button.classList.remove('is-copied')
  button.getBoundingClientRect()
  button.classList.add('is-copied')
  button.addEventListener('animationend', () => button.classList.remove('is-copied'), { once: true })
}
