import { readAs, type Shape, withKept, writtenAs } from './base-file'
import { plainAt, rest, word, wordsAt } from './plain'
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
const SHAPE: Shape<Omit<Button, 'name'>> = { set: wordsAt, task: word, command: word, open: word }
export const readButtons = (base: Base): Button[] =>
  Object.entries(plainAt(base.orden.kept.buttons)).map(([name, raw]) => ({ name, ...readAs(SHAPE, raw) }))
export function withButton(base: Base, name: string, button: Button | null): Base {
  const all = plainAt(base.orden.kept.buttons)
  return withKept(base, 'buttons', button ? { ...all, [name]: writtenAs(SHAPE, button) } : rest(all, [name]))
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
