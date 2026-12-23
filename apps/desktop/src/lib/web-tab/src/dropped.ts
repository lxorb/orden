import type { Read } from '@orden/contracts'
import { apartOf, readWebFile } from '@orden/scan/shortcut'
import { invoke, isString, Kept, look, recordOf, samePath, without } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { sitesSince } from './clearing'
import { isCopying, ownStore, webData } from './web-data.svelte'

const given = new Kept('orden:web-data-dropped', (said) => recordOf(said, isString))
export async function textOf(path: string): Promise<Read> {
  const open = workspace.documentAt(path)
  return open ? { kind: 'text', text: open.text } : look(path)
}
export async function named(own: string, note: string, elsewhere = false): Promise<boolean | 'later'> {
  if (isCopying(own)) return 'later'
  const pages = workspace.tabs.filter((tab) => tab.kind === 'web')
  if (!elsewhere && pages.some((tab) => apartOf(tab) === own)) return 'later'
  const links = workspace.files.map((one) => one.path).filter((path) => /\.url$/i.test(path))
  const others = [...links, ...pages.flatMap((tab) => tab.path ?? [])].filter((path) => !samePath(path, note))
  let unread = false
  for (const path of new Set(elsewhere ? others : [...others, note])) {
    const read = await textOf(path)
    if (read.kind === 'text' && readWebFile(path, read.text)?.own === own) return true
    unread ||= read.kind === 'unread'
  }
  return unread && 'later'
}
export function drop(own: string, note: string): void {
  given.change((held) => ({ ...held, [own]: note }))
}
export async function sweep(): Promise<void> {
  for (const [own, note] of Object.entries(given.now)) {
    const still = await named(own, note)
    if (still === 'later') continue
    const asked = { store: ownStore(own), sites: sitesSince([webData.history()], 0) }
    if (still || (await invoke<boolean>('web_drop', asked).catch(() => false)))
      given.change((held) => (held[own] === note ? without(held, own) : held))
  }
}
