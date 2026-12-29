import type { Context, Row } from '@orden/bases'
import { type LinkContext, linkContext } from '@orden/bases/links'

export interface ContextStart {
  rows: readonly Row[]
  links?: LinkContext
  today: string
  now: string
  this?: Row | undefined
  search?: string
}
export function contextFor(start: ContextStart): Context {
  const context: Context = { today: start.today, now: start.now, ...(start.links ?? linkContext(start.rows)) }
  if (start.this) context.this = start.this
  if (start.search) context.search = start.search
  return context
}
