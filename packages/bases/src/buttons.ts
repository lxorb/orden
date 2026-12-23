import { isPlain, type Plain, present, rest, word, wordsAt } from './plain'
import { filledValues, fillTemplate, type Filling } from './templates'
import type { Base, Value } from './types'

export interface Button {
  name: string
  set: Record<string, string>
  task?: string
  command?: string
  open?: string
  kept: Record<string, unknown>
}
export const BUTTON = 'button.'
export const isButton = (column: string): boolean => column.startsWith(BUTTON)
export function readButtons(base: Base): Button[] {
  const raw = base.orden.kept.buttons
  if (!isPlain(raw)) return []
  return Object.entries(raw).map(([name, one]): Button => {
    const plain = isPlain(one) ? one : {}
    const button: Button = { name, set: wordsAt(plain.set), kept: rest(plain, ['set', 'task', 'command', 'open']) }
    for (const key of ['task', 'command', 'open'] as const) {
      const said = word(plain[key])
      if (said !== undefined) button[key] = said
    }
    return button
  })
}
export function withButton(base: Base, name: string, button: Button | null): Base {
  const kept = { ...base.orden.kept }
  const all: Plain = isPlain(kept.buttons) ? { ...kept.buttons } : {}
  if (button === null) Reflect.deleteProperty(all, name)
  else {
    const { set, task, command, open } = button
    const said: [string, unknown][] = Object.entries({ set, task, command, open })
    all[name] = { ...present(said), ...button.kept }
  }
  if (Object.keys(all).length) kept.buttons = all
  else Reflect.deleteProperty(kept, 'buttons')
  return { ...base, orden: { ...base.orden, kept } }
}
export interface Press {
  set: Record<string, Value | null>
  task?: string
  command?: string
  open?: string
}
export function pressed(button: Button, filling: Filling): Press {
  const fill = (words: string) => fillTemplate(words, filling)
  const out: Press = { set: filledValues(button.set, filling) }
  if (button.task !== undefined) out.task = fill(button.task)
  if (button.command !== undefined) out.command = button.command
  if (button.open !== undefined) out.open = fill(button.open)
  return out
}
