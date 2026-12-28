import { COPY_CODE, copyFace, showCopied } from '@orden/markdown/code'
import { base64Of, digestOf } from '../../sync-server/src/api'

export const COPY_SCRIPT = `(() => {
  if (!navigator.clipboard) return
  const showCopied = ${String(showCopied)}
  for (const code of document.querySelectorAll('#write pre > code')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'orden-copy orden-fence-copy'
    button.title = ${JSON.stringify(COPY_CODE)}
    button.innerHTML = ${JSON.stringify(copyFace(COPY_CODE))}
    button.addEventListener('click', () => {
      navigator.clipboard.writeText(code.textContent.replace(/\\n$/, '')).then(() => showCopied(button), () => {})
    })
    code.before(button)
    code.parentElement.classList.add('orden-fence')
  }
})()`
let source: Promise<string> | undefined
export function copySource(): Promise<string> {
  return (source ??= digestOf(COPY_SCRIPT).then((digest) => `'sha256-${base64Of(digest)}'`))
}
