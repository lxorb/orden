export const act = (way: 'copy' | 'cut' | 'delete' | 'insertText', words?: string): boolean =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else copies, cuts or types as the reader does, with the field's own undo
  document.execCommand(way, false, words)
export const copySelection = (): void => void act('copy')
export const cutSelection = (): void => void act('cut')
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // Fall through to the selection below.
  }
  const scratch = document.createElement('textarea')
  scratch.value = text
  scratch.setAttribute('readonly', '')
  scratch.style.position = 'fixed'
  scratch.style.opacity = '0'
  document.body.append(scratch)
  scratch.select()
  copySelection()
  scratch.remove()
}
