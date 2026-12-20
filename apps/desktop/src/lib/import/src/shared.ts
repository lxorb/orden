import { hostsReadFor, shownHost } from '@orden/scan/web-address'
import { escapeText, plainWords } from '@orden/markdown/escapes'
import { encodeTarget } from '@orden/markdown/links'
import { stemOf } from '@orden/markdown/shown'
import { plainTaskWords, taskWords } from '@orden/markdown/task-line'
import { asWords, OPENS_MARKUP } from '@orden/markdown/words'
import type { Arrived, Shared, SharedItem } from '@orden/contracts'
import { arrivedFrom, isNote, isPicture } from '../../share-sheet/src/api'
import { busy } from '../../ui-kit/src/api'
import { applyImport } from './apply'
import { dayOf, noteText } from './meta'
import { Names, safeName, titleFrom } from './names'
import type { ImportPlan, Planned } from './plan'
import { decoded } from './sources'

export { arrivedFrom, isNote, isPicture }
const ADDRESS = /https?:\/\/[^\s<>"')]+/
function isPaper(item: SharedItem): boolean {
  if (item.text !== null) return false
  return item.mime === 'application/pdf' || /\.pdf$/i.test(item.name)
}
export const sharedWords = (arrived: Arrived): string =>
  arrived.items
    .map((one) => one.text)
    .filter((one): one is string => one !== null)
    .join('\n\n')
    .trim()
function saysMarkdown(item: SharedItem): boolean {
  return item.mime.includes('markdown') || /\.(md|markdown|mdown|mkd)$/i.test(item.name)
}
export const sharedMarkdown = (arrived: Arrived): string =>
  arrived.items
    .flatMap((one) => (one.text === null ? [] : [saysMarkdown(one) ? one.text : plainWords(one.text)]))
    .join('\n\n')
    .trim()
export function sharedTitle(arrived: Arrived): string {
  const subject = arrived.subject.trim()
  if (subject) return safeName(subject)
  const words = sharedWords(arrived)
  const address = ADDRESS.exec(words)?.[0]
  if (words && words !== address) {
    const found = titleFrom(words)
    if (found) return found
  }
  const first = arrived.items.find((one) => one.text === null)
  if (first?.name) return safeName(stemOf(first.name))
  if (address) return safeName(shownHost(address))
  return 'Shared'
}
export function sharedTask(arrived: Arrived): string {
  const words = sharedWords(arrived)
  const address = ADDRESS.exec(words)?.[0]
  const title = sharedTitle(arrived).replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()
  return address ? `[${taskWords(escapeText(title, { addresses: false }))}](${address})` : plainTaskWords(title)
}
export function embedFor(item: SharedItem, src: string): string {
  const at = encodeTarget(src)
  if (isPicture(item)) return `![](${at})`
  return `[${asWords(item.name.replace(LITERAL, (one) => `\\${one}`))}](${at})`
}
const LITERAL = new RegExp(`\\\\(?!\\\\*${OPENS_MARKUP.source})|[[\\]]`, 'g')
export function sharedPlan(
  arrived: Arrived,
  bytes: ReadonlyMap<number, Uint8Array>,
  on: Date,
  folder: string,
  into = '',
  named = sharedTitle(arrived),
): ImportPlan {
  const place = into.replace(/^\/+|\/+$/g, '')
  const inside = (name: string) => (place ? `${place}/${name}` : name)
  const up = place ? '../'.repeat(place.split('/').length) : ''
  const words = sharedWords(arrived)
  const address = ADDRESS.exec(words)?.[0] ?? null
  const [only] = arrived.items
  const paper = bytes.get(0)
  if (arrived.items.length === 1 && only && isPaper(only) && paper?.length && !words) {
    const name = named.trim() ? safeName(named) : sharedTitle(arrived)
    return {
      format: 'pdf-pages',
      files: [{ kind: 'file', path: inside(`${name}.pdf`), bytes: paper, pages: true }],
      lost: [],
    }
  }
  const about: Planned[] = []
  const embeds: string[] = []
  const notes: Planned[] = []
  const beside: Planned[] = []
  const under = folder.replace(/^\/+|\/+$/g, '')
  const names = new Names()
  arrived.items.forEach((item, at) => {
    const held = bytes.get(at)
    if (item.text !== null || !held?.length) return
    if (isNote(item)) {
      const own = arrived.items.length === 1 && named.trim() ? named : stemOf(item.name)
      const name = names.free(`${safeName(own)}.md`)
      notes.push({ kind: 'note', path: inside(name), text: decoded(held) })
      return
    }
    const name = safeName(item.name) || 'shared'
    const path = names.free(under ? `${under}/${name}` : name)
    beside.push({ kind: 'file', path, bytes: held })
    embeds.push(embedFor(item, `${up}${path}`))
  })
  const body = [sharedMarkdown(arrived), ...embeds].filter(Boolean).join('\n\n')
  if (body) {
    const title = named.trim() ? safeName(named) : sharedTitle(arrived)
    about.push({
      kind: 'note',
      path: inside(names.free(`${title}.md`)),
      text: noteText(title, body, {
        date: dayOf(on.getTime()),
        ...(address ? { extra: [['source', address]] as const } : {}),
      }),
    })
  }
  return { format: 'markdown', files: [...about, ...notes, ...beside], lost: [] }
}
export async function readShared(json: string): Promise<Shared | null> {
  const arrived = arrivedFrom(json)
  if (!arrived) return null
  await hostsReadFor(json)
  return {
    ...arrived,
    title: sharedTitle(arrived),
    words: sharedWords(arrived),
    markdown: sharedMarkdown(arrived),
    task: sharedTask(arrived),
    fitsInNote: arrived.items.every((one) => one.text !== null || isPicture(one)),
  }
}
export async function landShared(
  shared: Shared,
  bytes: ReadonlyMap<number, Uint8Array>,
  root: string,
  folder: string,
  into = '',
): Promise<string | null> {
  const plan = sharedPlan(shared, bytes, new Date(), folder, into, shared.title)
  if (!plan.files.length) return null
  const landed = await busy.run('Importing', () => applyImport(plan, { root, folder: '' }))
  return landed.paths[0] ?? null
}
