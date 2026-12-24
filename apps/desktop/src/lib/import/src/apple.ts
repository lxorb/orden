import { findLinks } from '@orden/markdown/links'
import { invoke } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import { folderPlan } from './folder'
import { dayOf, type Meta } from './meta'
import { Names, safeParts } from './names'
import type { ImportPlan } from './plan'
import { bytesFrom, lazily, sourceOf, type Source } from './sources'
import { counted } from './counted'

interface AppleNote {
  path: string
  title: string
  text: string
  created: number
  modified: number
}
interface AppleMedia {
  path: string
  at: string
}
export interface AppleNotes {
  notes: readonly AppleNote[]
  media: readonly AppleMedia[]
  locked: number
  binned: number
  drawn: number
  tables: number
  missing: number
}
const NO_ACCESS = 'no access'
const NO_DATABASE = 'no database'
export function notesFault(error: unknown): { noAccess: boolean; said: string } {
  const answered = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  if (answered === NO_ACCESS) return { noAccess: true, said: 'macOS keeps those notes behind Full Disk Access.' }
  if (answered === NO_DATABASE) return { noAccess: false, said: 'There are no notes in Apple Notes on this Mac.' }
  return { noAccess: false, said: message(error, 'Those notes could not be read.') }
}
export async function readMacNotes(): Promise<ImportPlan> {
  return planFor(await invoke<AppleNotes>('read_apple_notes'))
}
export async function planFor(read: AppleNotes): Promise<ImportPlan> {
  const names = new Names()
  const notes = new Map<string, { title: string; meta: Meta }>()
  const sources: Source[] = []
  const encoder = new TextEncoder()
  for (const note of read.notes) {
    sources.push(sourceOf(note.path, encoder.encode(note.text)))
    notes.set(note.path, {
      title: note.title,
      meta: { date: dayOf(note.created), updated: dayOf(note.modified) },
    })
  }
  for (const one of read.media) sources.push(lazily(one.path, () => bytesFrom('read_apple_media', { at: one.at })))
  const plan = await folderPlan(sources, {
    format: 'apple-notes',
    place: (source) => {
      const said = notes.get(source.path)
      const to = names.free(safeParts(source.path))
      if (!said) return { to }
      return {
        to,
        read: (text) => ({ text: fromTheTop(text, source.path), title: said.title, meta: said.meta }),
      }
    },
  })
  plan.lost.push(...lost(read))
  return plan
}
const FROM_HERE = /^(?:[a-z][a-z0-9+.-]*:|[/#<]|\.\.?\/)/i
function fromTheTop(text: string, path: string): string {
  const top = '../'.repeat(path.split('/').length - 1)
  let out = text
  for (const link of findLinks(text).reverse()) {
    if (link.kind !== 'markdown' || FROM_HERE.test(text.slice(link.targetFrom))) continue
    out = `${out.slice(0, link.targetFrom)}${top}${out.slice(link.targetFrom)}`
  }
  return out
}
function lost(read: AppleNotes): ImportPlan['lost'] {
  const lines: ImportPlan['lost'] = []
  if (read.locked) {
    lines.push(counted(read.locked, 'note is', 'notes are') + ' behind a password, which nothing but Notes can open')
  }
  if (read.binned) {
    lines.push(
      counted(read.binned, 'note is', 'notes are') +
        ` in Recently Deleted, and ${read.binned === 1 ? 'stays' : 'stay'} there`,
    )
  }
  if (read.drawn) {
    lines.push(counted(read.drawn, 'drawing or scan has', 'drawings and scans have') + ' no picture on this Mac')
  }
  if (read.tables) {
    lines.push(counted(read.tables, 'table inside a note does', 'tables inside notes do') + ' not come over')
  }
  if (read.missing) {
    lines.push(counted(read.missing, 'attachment is', 'attachments are') + ' in iCloud rather than on this Mac')
  }
  return lines
}
