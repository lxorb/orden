import { escapeText, plainWords } from '@orden/markdown/escapes'
import { plainTaskWords } from '@orden/markdown/task-line'
import { folderOf, isRecord, nameOf } from '../../platform/src/api'
import { archivedLine, binnedLine, missingLine, unreadLine } from './counted'
import { dayOf, noteText } from './meta'
import { joined, Names, safeName, titleFrom } from './names'
import type { ImportPlan, Planned } from './plan'
import { list, oneLine, parsedJson, type Said, text } from './said'
import type { Source } from './sources'
import { linkPath } from './words'

const KEEPS_OWN = /(^|\/)(archive_browser\.html|Labels\.txt)$/i
const JSON_FILE = /\.json$/i
const PICTURE = /\.(jpe?g|png|gif|webp|heic|heif)$/i
const NOTE_KEYS = ['textContent', 'listContent', 'isTrashed', 'title']
export async function readKeep(sources: readonly Source[]): Promise<ImportPlan> {
  const names = new Names()
  const files: Planned[] = []
  const attachments = new Map<string, Source>()
  const copied = new Map<Source, string>()
  const known = new Set<Source>()
  const skipped: string[] = []
  let trashed = 0
  let archived = 0
  let colours = 0
  let missing = 0
  let unreadable = 0
  for (const source of sources) if (!JSON_FILE.test(source.path)) attachments.set(source.path.toLowerCase(), source)
  for (const source of sources.filter((one) => JSON_FILE.test(one.path))) {
    const note = parsedJson(await source.text())
    if (note === undefined) {
      unreadable += 1
      continue
    }
    if (!isRecord(note) || !NOTE_KEYS.some((key) => key in note)) {
      skipped.push(source.path)
      continue
    }
    const attached = list(note.attachments).flatMap((one) => {
      const said = text(one.filePath)
      return said === null ? [] : [beside(attachments, source.path, said)]
    })
    const page = attachments.get(source.path.replace(JSON_FILE, '.html').toLowerCase())
    for (const one of [page, ...attached]) if (one) known.add(one)
    if (note.isTrashed === true) {
      trashed += 1
      continue
    }
    if (note.isArchived === true) archived += 1
    if (typeof note.color === 'string' && note.color !== 'DEFAULT') colours += 1
    const folder = note.isArchived === true ? 'Archive' : ''
    const pictures: string[] = []
    for (const file of attached) {
      if (!file) {
        missing += 1
        continue
      }
      let path = copied.get(file)
      if (!path) {
        path = names.free(`assets/${safeName(nameOf(file.path))}`)
        copied.set(file, path)
        files.push({ kind: 'file', path, bytes: file.bytes })
      }
      pictures.push(`![](${folder ? '../' : ''}${linkPath(path)})`)
    }
    const words = (text(note.textContent) ?? '').replace(/\r\n?/g, '\n')
    const items = list(note.listContent).filter((one) => text(one.text))
    const parts = [[plainWords(words)], items.map(taskLine), linksOf(note.annotations, words), pictures]
    const body = parts.map((lines) => lines.join('\n')).filter(Boolean)
    const said = text(note.title)
    const title = said ? safeName(said) : (titleFrom(words) ?? titleFrom(oneLine(items[0]?.text)) ?? 'Untitled')
    files.push({
      kind: 'note',
      path: names.free(joined(folder, `${title}.md`)),
      text: noteText(title, body.join('\n\n'), {
        tags: list(note.labels).flatMap((one) => text(one.name) ?? []),
        date: dayOf(note.createdTimestampUsec),
        updated: dayOf(note.userEditedTimestampUsec),
      }),
    })
  }
  const left = [...attachments.values()].filter((one) => !known.has(one) && !KEEPS_OWN.test(one.path))
  return {
    format: 'keep',
    files,
    lost: [
      ...binnedLine(trashed),
      ...archivedLine(archived),
      ...unreadLine(unreadable),
      ...missingLine(missing),
      ...(colours ? ['The colours a note had are not kept'] : []),
    ],
    skipped: [...skipped, ...left.map((one) => one.path)],
  }
}
const taskLine = (item: Said): string =>
  `- [${item.isChecked === true ? 'x' : ' '}] ${plainTaskWords(oneLine(item.text))}`
const linksOf = (annotations: unknown, words: string): string[] =>
  list(annotations).flatMap((card) => {
    const url = text(card.url) ?? ''
    if (!/^[a-z][a-z0-9+.-]*:[^\s<>]+$/i.test(url) || words.includes(url)) return []
    const shown = escapeText(oneLine(card.title), { addresses: false })
    return [shown ? `- [${shown}](<${url}>)` : `- <${url}>`]
  })
function beside(files: ReadonlyMap<string, Source>, notePath: string, named: string): Source | null {
  const name = nameOf(named).toLowerCase()
  const wanted = joined(folderOf(notePath), name).toLowerCase()
  const found =
    files.get(wanted) ?? files.get(named.toLowerCase()) ?? [...files].find(([path]) => path.endsWith(`/${name}`))?.[1]
  if (found || !PICTURE.test(name)) return found ?? null
  const stem = wanted.replace(PICTURE, '')
  return [...files].find(([path]) => PICTURE.test(path) && path.replace(PICTURE, '') === stem)?.[1] ?? null
}
