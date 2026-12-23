import Box from 'lucide/dist/esm/icons/box.mjs'
import Globe from 'lucide/dist/esm/icons/globe.mjs'
import type { IconNode } from 'lucide'
import { menu, prompt } from '../../ui-kit/src/api'
import { asked } from '../../platform/src/api'
import { notices, workspace } from '../../workspace/src/api'
import { changeText } from '../../file-writes/src/api'
import { drop, named, sweep, textOf } from './dropped'
import { keepNow } from './keep'
import { pages } from './pages.svelte'
import { withOwn } from './own-file'
import { readWebFile } from '@orden/scan/shortcut'
import { freshOwn } from './web-data.svelte'

type Where = 'global' | 'separate'
const WHERE: readonly Where[] = ['global', 'separate']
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
  const shared = was !== null && where === 'global' && (await named(was, path, true)) !== false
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
  const given = was !== null && own === null && !shared
  if (given) drop(was, path)
  const moves: Promise<void>[] = []
  for (const tab of workspace.tabs) {
    if (tab.kind !== 'web') continue
    const copy = !shared && tab.path === null && was !== null && tab.apart === was
    if (copy) tab.apart = own
    if (copy || tab.path === path) moves.push(pages.rehouse(tab.id, own))
  }
  await Promise.all(moves)
  if (given) await sweep()
}
