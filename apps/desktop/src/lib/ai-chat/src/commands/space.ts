import { workspace } from '../../../workspace/src/api'
import type { Thread } from '../../../ai-providers/src/api'
import { found, foundNamed, fromOthers, rootOfSpace } from './found'
import { type Held, STYLES } from './instructions'
import { commandName, type NoteKind } from './notes'
import type { CommandContext, Panel } from './types'

export function mention({ panel, args }: CommandContext): void {
  panel.text = `@${args.trim().replace(/^@/, '')}`
}
const listed = (names: readonly string[], chosen?: string): string =>
  names.map((name) => `${name === chosen ? '● ' : ''}${name}`).join('  ') || '∅'
export async function skills({ panel, thread, args }: CommandContext): Promise<void> {
  const notes = (await found(workspace.activeSpace?.root)).filter((one) => one.kind === 'command')
  const name = commandName(args)
  const one = name && notes.find((note) => note.name === name)
  if (one) await workspace.open(one.path)
  else if (thread) panel.line(thread, listed(notes.map((note) => `/${note.name}`)))
}
async function namesIn(thread: Thread, kind: NoteKind): Promise<string[]> {
  const root = rootOfSpace(thread.space)
  return root ? (await found(root)).filter((one) => one.kind === kind).map((one) => one.name) : []
}
export async function agents(panel: Panel, open: Thread, args: string): Promise<void> {
  const held: Held = open
  const name = commandName(args)
  if (!name) {
    panel.line(open, listed(await namesIn(open, 'agent'), held.agent))
    return
  }
  if (name === 'none' || name === 'default') delete held.agent
  else {
    const root = rootOfSpace(open.space)
    const profile = root ? await foundNamed('agent', name, root) : null
    if (!profile) {
      panel.line(open, 'No such agent')
      return
    }
    held.agent = profile.name
    if (profile.model) panel.modelNamed(profile.model, open)
    if (profile.effort) panel.setEffort(profile.effort, open)
    if (profile.mode && !(await fromOthers(profile.path))) panel.setMode(profile.mode, open)
  }
  panel.touched(open)
}
export async function outputStyle(panel: Panel, open: Thread, args: string): Promise<void> {
  const held: Held = open
  const name = commandName(args)
  const all = [...Object.keys(STYLES), ...(await namesIn(open, 'output-style'))]
  if (!name || !all.includes(name)) {
    panel.line(open, name ? 'No such style' : listed(all, held.style ?? 'default'))
    return
  }
  if (name === 'default') delete held.style
  else held.style = name
  panel.touched(open)
}
