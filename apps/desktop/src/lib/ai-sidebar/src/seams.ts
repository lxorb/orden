import { chatCommands } from '../../ai-chat/src/api'
import type { Panel, PanelCommand } from './chat-parts'

export const commandsFor = async (panel: Panel) => (await chatCommands()).commands(panel)
export const ownCommandsFor = async (panel: Panel, root: string | null) =>
  (await chatCommands()).ownCommands(panel, root)
const bare = (word: string) => word.toLowerCase().replace(/-/g, '')
export function matching(rows: readonly PanelCommand[], typed: string): PanelCommand[] {
  const want = bare(typed.trim())
  const starts = (word: string) => bare(word).startsWith(want)
  const rankOf = (one: PanelCommand) => {
    const words = want ? (one.description ?? '').split(/\s+/) : []
    return [[one.name], one.synonyms, words].findIndex((among) => among.some(starts))
  }
  return [0, 1, 2].flatMap((rank) => rows.filter((one) => rankOf(one) === rank))
}
export function commandIn(text: string): { name: string; args: string } | null {
  const found = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/.exec(text.trim())
  return found ? { name: found[1] ?? '', args: (found[2] ?? '').trim() } : null
}
export function rowNamed(rows: readonly PanelCommand[], name: string): { row: PanelCommand; typed?: string } | null {
  const want = name.toLowerCase()
  const own = rows.find((one) => one.name === want)
  if (own) return { row: own }
  const other = rows.find((one) => one.synonyms.includes(want))
  return other ? { row: other, typed: want } : null
}
