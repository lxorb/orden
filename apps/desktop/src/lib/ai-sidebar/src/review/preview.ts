import { oneEdit } from '@orden/markdown/edits'
import { plan, readEdits, type Replacement } from '../../../agent-docs/src/api'
import { type Row, lineDiff, trimmed } from '@orden/markdown/line-diff'
import { applied } from '@orden/scan/search/replace'
import { insideSpace, notePath, spaceNamed } from '../../../platform/src/api'
import { protection } from '../../../protect/src/api'
import { verbOf } from '../chat-parts'
import { record } from '../../../ai-providers/src/api'

export type Words = (path: string) => Promise<string | null>
export interface Preview {
  path: string
  rows: Row[]
}
interface Space {
  id: string
  name: string
  root: string
}
function said(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}
function sent(args: Record<string, unknown>): string | null {
  return said(args.content) ?? said(args.text)
}
function editsOf(verb: string, args: Record<string, unknown>, words: string): Replacement[] | null {
  try {
    if (verb === 'edit_note') return plan(readEdits(args.edits), words, null).edits
    if (verb === 'append_note') {
      const content = sent(args)
      if (content === null) return null
      const under = said(args.under)
      const at = under ? { heading: under } : { end: true }
      return plan(readEdits([{ at, insert_after: content }]), words, null).edits
    }
    if (verb === 'write_note' || verb === 'create_note') {
      const content = sent(args)
      if (content === null) return null
      const edit = oneEdit(words, content.replace(/\r\n?/g, '\n'))
      return edit ? [edit] : []
    }
    return null
  } catch {
    return null
  }
}
export async function previewOf(
  name: string,
  args: unknown,
  spaces: readonly Space[],
  open: string | undefined,
  words: Words,
): Promise<Preview | null> {
  const verb = verbOf(name)
  const given = record(args)
  const file = said(given.file_path)
  if (file && (verb === 'Edit' || verb === 'Write')) {
    const [before, after] = verb === 'Edit' ? [said(given.old_string), said(given.new_string)] : ['', sent(given)]
    return { path: file, rows: trimmed(lineDiff(before ?? '', after ?? '')) }
  }
  const path = said(given.path)
  if (!path || said(given.tab)) return null
  const named = said(given.space)
  const space = named ? spaceNamed(spaces, named) : spaces.find((one) => one.id === open)
  if (!space) return null
  const relative = notePath(path) ?? path
  const at = insideSpace(space.root, relative)
  if (!protection.agentsMay(at)) return null
  const before = verb === 'create_note' ? '' : ((await words(at)) ?? '').replace(/\r\n?/g, '\n')
  const edits = editsOf(verb, given, before)
  if (!edits) return null
  return { path: relative, rows: trimmed(lineDiff(before, applied(before, edits))) }
}
