import type { QuickFields } from '@orden/bases/language'

export interface Entry {
  text: string
  fields: QuickFields
  description?: string
}
export interface Prefill {
  tags?: string[]
  due?: string
  text?: string
  description?: string
  fields?: Partial<QuickFields>
  escaped?: { from: number; to: number }[]
  keep?: { from: number; to: number }[]
}
