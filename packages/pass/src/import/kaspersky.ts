import { Collector, fieldsOf, itemOf, loginOf, noteOf, pick } from './build'
import type { Imported } from './types'

const HEADERS = ['Websites', 'Applications', 'Other Accounts', 'Notes']
const LONG_KEYS = ['Comment', 'Text']
function entryOf(lines: readonly string[]): Record<string, string> {
  const entry = new Map<string, string>()
  let long = ''
  for (const line of lines) {
    const colon = line.indexOf(':')
    if (long !== '') {
      entry.set(long, `${entry.get(long) ?? ''}\n${line}`)
    } else if (colon >= 0) {
      const key = line.slice(0, colon).trim()
      entry.set(key, line.slice(colon + 1).replace(/^ /, ''))
      if (LONG_KEYS.includes(key)) long = key
    }
  }
  if (long !== '') entry.set(long, entry.get(long)?.trimEnd() ?? '')
  return Object.fromEntries(entry)
}
function entriesOf(text: string): { header: string; entry: Record<string, string> }[] {
  const entries: { header: string; entry: Record<string, string> }[] = []
  let header = ''
  let lines: string[] = []
  const flush = (): void => {
    if (lines.some((line) => line.trim() !== '')) entries.push({ header, entry: entryOf(lines) })
    lines = []
  }
  for (const line of text.split(/\r?\n/)) {
    if (HEADERS.includes(line.trim()) && lines.every((one) => one.trim() === '')) {
      header = line.trim()
      lines = []
    } else if (line.trim() === '---') {
      flush()
    } else if (header !== '') {
      lines.push(line)
    }
  }
  flush()
  return entries
}
export function parseKaspersky(text: string): Imported {
  const into = new Collector('Kaspersky')
  for (const { header, entry } of entriesOf(text)) {
    if (header === 'Notes') {
      into.add(itemOf(noteOf(pick(entry, 'Name'), pick(entry, 'Text'))))
      continue
    }
    const content = loginOf({
      title: pick(entry, 'Website name', 'Application', 'Account name'),
      urls: [pick(entry, 'Website URL')],
      username: pick(entry, 'Login'),
      password: pick(entry, 'Password'),
      note: pick(entry, 'Comment'),
      fields: fieldsOf([{ name: 'Login name', value: pick(entry, 'Login name') }]),
    })
    into.add(itemOf(content, { folder: header === 'Websites' ? null : header }))
  }
  return into.result()
}
