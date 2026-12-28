import { sayNotice } from '@orden/contracts'
import { dressCopy, showCopied } from '@orden/markdown/code'

export async function copyWords(words: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(words)
    return true
  } catch {
    sayNotice('could not copy this')
    return false
  }
}
export function copies(button: HTMLElement, label: string): (words: string) => Promise<void> {
  dressCopy(button, label)
  return async (words) => {
    if (await copyWords(words)) showCopied(button)
  }
}
