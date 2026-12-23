import { sayNotice } from '@orden/contracts'
import { COPY_CODE } from '@orden/markdown/code'

export async function copyWords(words: string, draw?: (copied: boolean) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(words)
  } catch {
    sayNotice('could not copy this')
    return
  }
  if (!draw) return
  draw(true)
  setTimeout(() => draw(false), COPY_CODE.shownFor)
}
