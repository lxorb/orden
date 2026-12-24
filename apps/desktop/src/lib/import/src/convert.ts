import { rowsOf } from '@orden/markdown/links'
import { codeAndWords } from '@orden/markdown/tags'
import { pageLink } from './names'
import { roamText } from './roam'

const CLOSED_TAG = /(^|[\s(])#([^\s#`[\]\n]|[^\s#`[\]\n][^#`[\]\n]{0,58}[^\s#`[\]\n])#(?![\w#])/g
const ID_LINK = /\[\[(\d{12,14})((\|[^\]\n]*)?)\]\]/g
const ID_NAME = /^(\d{12,14})(?=[\s\-_]|$)/
export interface Converted {
  text: string
  changes: number
}
export function converted(text: string, names: readonly string[] = []): Converted {
  const tagged = convertTags(text)
  const linked = convertIdLinks(tagged.text, idsIn(names))
  const roamed = convertRoam(linked.text)
  return {
    text: roamed.text,
    changes: tagged.changes + linked.changes + roamed.changes,
  }
}
export function convertTags(text: string): Converted {
  let changes = 0
  const said = outsideCode(text, (words) =>
    words.replace(CLOSED_TAG, (whole, before: string, inside: string) => {
      const name = tagFrom(inside)
      if (!name) return whole
      changes += 1
      return `${before}#${name}`
    }),
  )
  return { text: said, changes }
}
export const wordsOnly = (text: string, change: (words: string) => string): string =>
  codeAndWords(text)
    .map((one) => (one.code ? one.text : change(one.text)))
    .join('')
export const outsideCode = (text: string, change: (words: string) => string): string =>
  rowsOf(text)
    .map((row) => (row.code ? row.text : wordsOnly(row.text, change)))
    .join('\n')
function tagFrom(inside: string): string {
  return inside
    .trim()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}/_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/\/{2,}/g, '/')
}
export function convertIdLinks(text: string, ids: ReadonlyMap<string, string>): Converted {
  if (!ids.size) return { text, changes: 0 }
  let changes = 0
  const said = outsideCode(text, (words) =>
    words.replace(ID_LINK, (whole, id: string, shown: string) => {
      const name = ids.get(id)
      if (!name || name === id) return whole
      changes += 1
      return pageLink(name, shown ? shown.slice(1) : null)
    }),
  )
  return { text: said, changes }
}
const ROAM_MARKS = /\{\{\[\[(?:TODO|DONE)\]\]\}\}|\^\^[^^\n]+\^\^|\{\{\[\[[^\]\n]+\]\]\}\}/g
const LIST_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])\s/
const BARE_BOX = /^(\s*)(\[[ x]\]\s)/
export function convertRoam(text: string): Converted {
  let changes = 0
  const lines = rowsOf(text).map(({ text: line, code }) => {
    const marks = code ? 0 : (line.match(ROAM_MARKS)?.length ?? 0)
    if (!marks) return line
    changes += marks
    const said = roamText(line)
    if (LIST_MARKER.test(line)) return said
    const bare = BARE_BOX.exec(said)
    return bare ? `${bare[1]}- ${said.slice((bare[1] ?? '').length)}` : said
  })
  return { text: lines.join('\n'), changes }
}
export function idsIn(names: readonly string[]): Map<string, string> {
  const ids = new Map<string, string>()
  for (const name of names) {
    const stem = name.replace(/\.(md|markdown)$/i, '')
    const id = ID_NAME.exec(stem)?.[1]
    if (!id || stem === id) continue
    if (!ids.has(id)) ids.set(id, stem)
  }
  return ids
}
