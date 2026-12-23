import { SAVE_AT_MOST, SAVE_DELAY, afterQuiet, type Later, quietly, writeTaking } from '../../platform/src/api'
import { links } from '../../link-index/src/api'
import { protection } from '../../protect/src/api'
import { writing } from '../../parting/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { pageLock } from '../../page-lock/src/api'
import { isWebAddress } from '@orden/scan/web-address'
import { aimWebloc, readWebFile, rewriteShortcut, writeShortcut } from '@orden/scan/shortcut'

export interface Kept {
  path: string
  text: () => string
  url: string
  icon: string | null
  wrote: (text: string) => void
}
const waiting = new Map<string, { later: Later; write: () => void }>()
export function keepPage(kept: Kept) {
  if (!isWebAddress(kept.url)) return
  if (!canWriteAt(kept.path) || pageLock.state(kept.path) !== null) return
  const said = readWebFile(kept.path, kept.text())
  if (!said) return
  const home = said.home ?? said.url
  const icon = kept.icon ?? said.icon
  const held = waiting.get(kept.path)
  if (said.url === kept.url && (said.icon === icon || holdsPicture(said.icon))) {
    held?.later.cancel()
    waiting.delete(kept.path)
    return
  }
  const write = () => {
    waiting.delete(kept.path)
    writing(keptAgain(kept, home, icon))
  }
  if (held) {
    held.write = write
    held.later()
    return
  }
  const one = { later: afterQuiet(() => one.write(), SAVE_DELAY, SAVE_AT_MOST), write }
  waiting.set(kept.path, one)
  one.later()
}
function holdsPicture(icon: string | null): boolean {
  return icon?.startsWith('data:') === true
}
export function keepNow(path: string) {
  const held = waiting.get(path)
  if (!held) return
  held.later.cancel()
  held.write()
}
async function keptAgain(kept: Kept, home: string | null, icon: string | null): Promise<void> {
  if (!canWriteAt(kept.path) || pageLock.state(kept.path) !== null) return
  const text = kept.text()
  const content = /\.webloc$/i.test(kept.path.trim()) ? aimWebloc(text, kept.url) : shortcutFor(kept, text, home, icon)
  if (content === text) return
  if (protection.locked(kept.path)) return
  kept.wrote(content)
  links.noteSaved(kept.path, content)
  await writeTaking(kept.path, content, 'there').catch((error: unknown) => {
    quietly(error)
    if (kept.text() === content) kept.wrote(text)
  })
}
function shortcutFor(kept: Kept, text: string, home: string | null, icon: string | null): string {
  const said = readWebFile(kept.path, text)
  if (!said) return writeShortcut(kept.url, '', new Date(), home, icon)
  return rewriteShortcut(said, { url: kept.url, home, icon })
}
