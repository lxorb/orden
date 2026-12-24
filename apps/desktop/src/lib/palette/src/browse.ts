import type { Command } from '../../commands/src/api'
import { commandRow, type Row } from './kinds'

export const RECENT = 8
const GROUPS: readonly [head: string, ids: readonly string[]][] = [
  ['This note', ['rename', 'move-note', 'share-note', 'copy-uri', 'history', 'print', 'reveal']],
  ['View', ['reading', 'source']],
  ['Create', ['new', 'new-canvas', 'new-pages', 'new-from-template', 'new-terminal']],
  ['Help', ['feedback']],
]
export function browse(recent: readonly Row[], commands: readonly Command[]): Row[] {
  const byId = new Map(commands.map((one) => [one.id, one]))
  const menu = GROUPS.flatMap(([head, ids]) =>
    ids
      .flatMap((id) => byId.get(id) ?? [])
      .map((one, at): Row => ({ ...commandRow(one), name: `menu:${one.id}`, ...(at ? {} : { head }) })),
  )
  return [...recent, ...menu]
}
