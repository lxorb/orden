import type { QuickFields } from '@orden/bases/language'

export type Fields = Omit<QuickFields, 'remind' | 'duration' | 'assignee'>
export interface Entry {
  text: string
  fields: Fields
  description?: string
}
