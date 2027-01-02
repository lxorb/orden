import { sayNotice } from '@orden/contracts'
import { COPIED, showCopied } from '@orden/markdown/code'
import { said } from '../../ui-kit/src/api'

export const act = (way: 'copy' | 'cut' | 'delete' | 'insertText', words?: string): boolean =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else copies, cuts or types as the reader does, with the field's own undo
  document.execCommand(way, false, words)
export const copySelection = (): void => void act('copy')
export const cutSelection = (): void => void act('cut')
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fall through to the selection below.
  }
  const scratch = document.createElement('textarea')
  scratch.value = text
  scratch.setAttribute('readonly', '')
  scratch.style.position = 'fixed'
  scratch.style.opacity = '0'
  const layer = document.activeElement?.closest('[aria-modal="true"]')
  ;(layer ?? document.body).append(scratch)
  scratch.select()
  const copied = act('copy')
  scratch.remove()
  if (!copied) sayNotice('could not copy this')
  return copied
}
export type Copy = string | (() => Promise<boolean>)
export async function copyOn(button: HTMLElement, copy: Copy): Promise<void> {
  if (!(await (typeof copy === 'string' ? copyText(copy) : copy()))) return
  showCopied(button)
  said.say(COPIED)
}
