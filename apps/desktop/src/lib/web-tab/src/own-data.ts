import Box from 'lucide/dist/esm/icons/box.mjs'
import Globe from 'lucide/dist/esm/icons/globe.mjs'
import type { IconNode } from 'lucide'
import type { Read } from '@orden/contracts'
import { menu, prompt } from '../../ui-kit/src/api'
import { asked, samePath, invoke, look } from '../../platform/src/api'
import { notices, workspace } from '../../workspace/src/api'
import { changeText } from '../../file-writes/src/api'
import { sitesSince } from './clearing'
import { keepNow } from './keep'
import { pages } from './pages.svelte'
import { withOwn } from './own-file'
import { readWebFile } from '@orden/scan/shortcut'
import { freshOwn, isCopying, ownStore, webData } from './web-data.svelte'

type Where = 'global' | 'separate'
const WHERE: readonly Where[] = ['global', 'separate']
async function textOf(path: string): Promise<Read> {
  const open = workspace.documentAt(path)
  return open ? { kind: 'text', text: open.text } : look(path)
}
async function namedElsewhere(path: string, own: string): Promise<boolean> {
  if (isCopying(own)) return true
  const others = new Set<string>()
  for (const tab of workspace.tabs) {
    if (tab.kind === 'web' && tab.path !== null) others.add(tab.path)
  }
  for (const one of workspace.files) if (/\.url$/i.test(one.path)) others.add(one.path)
  for (const other of others) {
    if (samePath(other, path)) continue
    const read = await textOf(other)
    if (read.kind === 'unread' || (read.kind === 'text' && readWebFile(other, read.text)?.own === own)) return true
  }
  return false
}
export async function showWebData(path: string): Promise<void> {
  const read = await textOf(path)
  if (read.kind !== 'text') {
    await (await notices()).unread.there(path)
    return
  }
  const now: Where = readWebFile(path, read.text)?.own ? 'separate' : 'global'
  const said: Record<Where, string> = { global: 'Global', separate: 'Separate' }
  const marks: Record<Where, IconNode> = { global: Globe, separate: Box }
  menu.replace(
    WHERE.map((where) => ({
      label: said[where],
      icon: marks[where],
      checked: where === now,
      run: () => void choose(path, where),
    })),
  )
}
async function choose(path: string, where: Where): Promise<void> {
  if (!(await workspace.takesWritesAt(path))) return
  keepNow(path)
  const read = await textOf(path)
  if (read.kind !== 'text') return
  const was = readWebFile(path, read.text)?.own ?? null
  if ((was !== null) === (where === 'separate')) return
  const shared = was !== null && where === 'global' && (await namedElsewhere(path, was))
  if (where === 'global' && !shared) {
    const sure = await prompt.confirm({
      title: 'Share this note’s web data again?',
      detail: 'What its pages are signed in to on this computer is deleted.',
      confirmLabel: 'Share again',
      danger: true,
    })
    if (!sure) return
  }
  const own = where === 'separate' ? freshOwn() : null
  const make = (now: string) => ((readWebFile(path, now)?.own ?? null) === was ? withOwn(path, now, own) : null)
  const wrote = await asked(() => changeText(workspace, path, make))
  if (!wrote || wrote.kind === 'left') return
  const said = own ? 'This note keeps its own web data now' : 'Back on the shared web data'
  for (const tab of workspace.tabs) {
    if (tab.kind !== 'web') continue
    const copy = !shared && tab.path === null && was !== null && tab.apart === was
    if (copy) tab.apart = own
    if (copy || tab.path === path) await pages.rehouse(tab.id, own, said)
  }
  if (was !== null && own === null && !shared) {
    await invoke('web_clear', {
      stores: [ownStore(was)],
      clearing: { since: 0, site: true, cache: true },
      sites: sitesSince([webData.history()], 0),
    }).catch(() => undefined)
  }
}
