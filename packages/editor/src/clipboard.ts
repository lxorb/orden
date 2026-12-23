import { COPY_CODE } from '@orden/markdown/code'

let refused: () => void = () => undefined
export function onCopyRefused(tell: () => void) {
  refused = tell
}
export async function copyWords(words: string, draw?: (copied: boolean) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(words)
  } catch {
    refused()
    return
  }
  if (!draw) return
  draw(true)
  setTimeout(() => draw(false), COPY_CODE.shownFor)
}
