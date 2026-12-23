import { shownName, nameOf, quietly } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { type Tab } from '../../documents/src/api'
import { writeFile } from '../../file-writes/src/api'
import { pageLock } from '../../page-lock/src/api'
import { aimWebloc, readWebFile, rewriteShortcut, writeShortcut } from '@orden/scan/shortcut'

export async function aimed(ws: { keep(id: string): void; persist(): void }, tab: Tab, url: string): Promise<void> {
  ws.keep(tab.id)
  if (tab.kind !== 'web' || tab.path === null) return
  if (!canWriteAt(tab.path) || pageLock.state(tab.path) !== null) return
  const was = readWebFile(tab.path, tab.doc)
  if (was?.url === url) return
  const title = was?.title ?? shownName(nameOf(tab.path))
  const content = /\.webloc$/i.test(tab.path.trim())
    ? aimWebloc(tab.doc, url)
    : was
      ? rewriteShortcut(was, { url, title, when: new Date(), home: null, icon: null })
      : writeShortcut(url, title, new Date())
  const before = tab.doc
  tab.note.replace(content, false)
  await writeFile(tab.path, content, 'there').catch((error: unknown) => {
    quietly(error)
    if (tab.doc === content) tab.note.replace(before, false)
  })
  ws.persist()
}
