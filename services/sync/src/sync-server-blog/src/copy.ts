import { COPY_CODE } from '@orden/markdown/code'

const glyph = (paths: readonly string[]) =>
  `<svg viewBox="${COPY_CODE.box}">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`
const words = {
  label: COPY_CODE.label,
  title: COPY_CODE.title,
  copied: COPY_CODE.copied,
  sheets: glyph(COPY_CODE.sheets),
  tick: glyph(COPY_CODE.tick),
}
export const COPY_SCRIPT = `(() => {
  if (!navigator.clipboard) return
  const words = ${JSON.stringify(words)}
  for (const code of document.querySelectorAll('#write pre > code')) {
    const button = document.createElement('button')
    const show = (copied) => {
      button.classList.toggle('orden-fence-copied', copied)
      button.title = copied ? words.copied : words.title
      button.innerHTML = copied ? words.tick : words.sheets
    }
    button.type = 'button'
    button.className = 'orden-fence-copy'
    button.setAttribute('aria-label', words.label)
    show(false)
    button.addEventListener('click', () => {
      navigator.clipboard.writeText(code.textContent.replace(/\\n$/, '')).then(() => {
        show(true)
        setTimeout(show, ${COPY_CODE.shownFor}, false)
      }, () => {})
    })
    code.before(button)
    code.parentElement.classList.add('orden-fence')
  }
})()`
async function digest(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return btoa(String.fromCharCode(...bytes))
}
let source: Promise<string> | undefined
export function copySource(): Promise<string> {
  return (source ??= digest(COPY_SCRIPT).then((hash) => `'sha256-${hash}'`))
}
