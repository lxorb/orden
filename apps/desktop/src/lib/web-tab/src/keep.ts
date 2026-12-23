import { SAVE_AT_MOST, SAVE_DELAY, afterQuiet, type Later, quietly } from '../../platform/src/api'
import { changeText } from '../../file-writes/src/api'
import { protection } from '../../protect/src/api'
import { writing } from '../../parting/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { pageLock } from '../../page-lock/src/api'
import { workspace } from '../../workspace/src/api'
import { isWebAddress } from '@orden/scan/web-address'
import { aimWebloc, readWebFile, rewriteShortcut } from '@orden/scan/shortcut'

export interface Kept {
  path: string
  text: () => string
  url: string
  icon: string | null
}
const waiting = new Map<string, { later: Later; write: () => void }>()
export function keepPage(kept: Kept) {
  if (!isWebAddress(kept.url)) return
  if (!canWriteAt(kept.path) || pageLock.state(kept.path) !== null) return
  const said = readWebFile(kept.path, kept.text())
  if (!said) return
  const held = waiting.get(kept.path)
  if (said.url === kept.url && (!kept.icon || said.icon === kept.icon || holdsPicture(said.icon))) {
    held?.later.cancel()
    waiting.delete(kept.path)
    return
  }
  const write = () => {
    waiting.delete(kept.path)
    writing(keptAgain(kept))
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
async function keptAgain({ path, url, icon }: Kept): Promise<void> {
  if (!canWriteAt(path) || pageLock.state(path) !== null || protection.locked(path)) return
  await changeText(workspace, path, (now) => {
    const said = readWebFile(path, now)
    if (!said) return null
    if (/\.webloc$/i.test(path.trim())) return aimWebloc(now, url)
    return rewriteShortcut(said, { url, home: said.home ?? said.url, icon: icon ?? said.icon })
  }).catch(quietly)
}
