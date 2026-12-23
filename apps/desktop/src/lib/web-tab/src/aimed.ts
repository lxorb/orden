import { shownName, nameOf, quietly } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { type Tab } from '../../documents/src/api'
import { changeText, type HoldsOpen } from '../../file-writes/src/api'
import { pageLock } from '../../page-lock/src/api'
import { aimWebloc, readWebFile, rewriteShortcut, writeShortcut } from '@orden/scan/shortcut'

type Aims = HoldsOpen & { keep(id: string): void; persist(): void }
export async function aimed(ws: Aims, tab: Tab, url: string): Promise<void> {
  ws.keep(tab.id)
  const { path } = tab
  if (tab.kind !== 'web' || path === null) return
  if (!canWriteAt(path) || pageLock.state(path) !== null) return
  await changeText(ws, path, (now) => {
    const was = readWebFile(path, now)
    if (was?.url === url) return null
    if (/\.webloc$/i.test(path.trim())) return aimWebloc(now, url)
    const title = was?.title ?? shownName(nameOf(path))
    return was
      ? rewriteShortcut(was, { url, title, when: new Date(), home: null, icon: null })
      : writeShortcut(url, title, new Date())
  }).catch(quietly)
  ws.persist()
}
