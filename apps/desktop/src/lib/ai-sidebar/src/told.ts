import type { Thread, Turn } from '../../ai-providers/src/api'
import type { Placed } from './chat-parts'

export interface Told {
  id: string
  thread: Thread | null
  turns: Turn[]
  last: number
  answer: string | null | undefined
  asks: readonly Placed[]
}
