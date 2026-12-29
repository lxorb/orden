import { hostsReadFor, shownHost } from '@orden/scan/web-address'
import { escapeText, plainWords } from '@orden/markdown/escapes'
import { encodeTarget } from '@orden/markdown/links'
import { bodyFor } from '@orden/markdown/note-name'
import { stemOf } from '@orden/markdown/shown'
import { plainTaskWords, taskWords } from '@orden/markdown/task-line'
import { asWords } from '@orden/markdown/words'
import type { Arrived, Shared, SharedItem } from '@orden/contracts'
import { arrivedFrom, isNote, isPicture } from '../../share-sheet/src/api'
import { writeFresh, writeNewNote } from '../../file-writes/src/api'
import { joinPath, nameOf, shownName } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { busy } from '../../ui-kit/src/api'
import { storeBeside, workspace } from '../../workspace/src/api'
import { arrived as told, UNWRITABLE, writeable } from './apply'
import { dayOf, noteText } from './meta'
import { Names, safeName, titleFrom } from './names'
import type { ImportPlan, Planned } from './plan'
import { decoded } from './sources'
import { linkWords } from './words'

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
  return `[${asWords(linkWords(item.name))}](${at})`
}
function lonePaper(arrived: Arrived): boolean {
  const [only, ...rest] = arrived.items
  return only !== undefined && !rest.length && isPaper(only)
}
const placeIn = (into: string): string => into.replace(/^\/+|\/+$/g, '')
export function sharedPlan(
  arrived: Arrived,
  bytes: ReadonlyMap<number, Uint8Array>,
  on: Date,
  stored: ReadonlyMap<number, string>,
  into = '',
  named = sharedTitle(arrived),
): ImportPlan {
  const place = placeIn(into)
  const inside = (name: string) => (place ? `${place}/${name}` : name)
  const words = sharedWords(arrived)
  const address = ADDRESS.exec(words)?.[0] ?? null
  const paper = bytes.get(0)
  if (lonePaper(arrived) && paper?.length) {
    const name = named.trim() ? safeName(named) : sharedTitle(arrived)
    return {
      format: 'pdf-pages',
      files: [{ kind: 'file', path: inside(`${name}.pdf`), bytes: () => Promise.resolve(paper), pages: true }],
      lost: [],
    }
  }
  const about: Planned[] = []
  const embeds: string[] = []
  const notes: Planned[] = []
  const names = new Names()
  arrived.items.forEach((item, at) => {
    const src = stored.get(at)
    if (src !== undefined) embeds.push(embedFor(item, src))
    const held = bytes.get(at)
    if (!held?.length || !isNote(item)) return
    const own = arrived.items.length === 1 && named.trim() ? named : stemOf(item.name)
    const name = names.free(`${safeName(own)}.md`)
    notes.push({ kind: 'note', path: inside(name), text: decoded(held) })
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
  return { format: 'markdown', files: [...about, ...notes], lost: [] }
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
async function storedBeside(shared: Shared, bytes: ReadonlyMap<number, Uint8Array>, note: string) {
  const stored = new Map<number, string>()
  if (lonePaper(shared)) return stored
  for (const [at, item] of shared.items.entries()) {
    const held = bytes.get(at)
    if (item.text !== null || !held?.length || isNote(item)) continue
    const src = await storeBeside(held.slice().buffer, note, safeName(item.name) || 'shared')
    if (src === null) throw new Error(`${item.name} could not be saved.`)
    stored.set(at, src)
  }
  return stored
}
export async function landShared(
  shared: Shared,
  bytes: ReadonlyMap<number, Uint8Array>,
  root: string,
  into = '',
): Promise<string | null> {
  const stored = await storedBeside(shared, bytes, joinPath(root, `${placeIn(into)}/shared.md`.replace(/^\//, '')))
  const plan = sharedPlan(shared, bytes, new Date(), stored, into, shared.title)
  if (!canWriteAt(joinPath(root, placeIn(into)))) throw new Error(UNWRITABLE)
  const landed: string[] = []
  try {
    await busy.run('Importing', async () => {
      for (const file of plan.files) landed.push(await landedOne(file, joinPath(root, writeable(root)(file.path))))
    })
  } finally {
    workspace.undone.record(...landed.map((path) => ({ kind: 'import' as const, path, folder: false })))
    if (landed.length) await told(landed, 'file')
  }
  return landed[0] ?? null
}
async function landedOne(file: Planned, wanted: string): Promise<string> {
  if (file.kind === 'note') return writeNewNote(wanted, bodyFor(shownName(nameOf(wanted)), file.text))
  const path = await writeFresh(wanted, await file.bytes())
  return file.pages ? ((await workspace.pageNoteForPdf(path)) ?? path) : path
}
