import { bareOf } from '@orden/markdown/lead'
import { pictureWritten } from '@orden/markdown/pictures-written'
import { isPicturePath } from '../../../platform/src/api'
import { quoteOf } from '../sent-words'
import { firstLine } from './body'

const NAME_WORDS = 8
const NAME_LENGTH = 60
export function taskWords(body: string, called: readonly string[]): string {
  const first = firstLine(body)
  let line = bareOf(first) || first
  for (const name of called) line = line.split(`@${name}`).join(' ')
  line = line.replace(/\s+/g, ' ').trim()
  const people = called.map((name) => `+${name.split(/\s+/)[0] ?? name}`)
  return [line, ...people].filter(Boolean).join(' ')
}
export function noteNameOf(body: string, fallback: string): string {
  const words = firstLine(body)
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, NAME_WORDS)
    .join(' ')
    .slice(0, NAME_LENGTH)
    .trim()
  return words || fallback
}
export function quoted(who: string, at: string, body: string, files: readonly string[]): string {
  const shown = files.map((one) => (isPicturePath(one) ? pictureWritten(one) : `![[${one}]]`))
  return quoteOf([`**${who}** ${at}`, ...(body ? [body] : []), ...shown].join('\n'))
}
