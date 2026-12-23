import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'
import type { Ended, Query } from '@orden/scan/search/query'
import type { Warmth } from '@orden/scan/search/warmth'

export interface Ask {
  kind: 'ask'
  id: number
  root: string
  query: Query
  terms: string[]
  limit: number
  excluded: string[]
}
export interface Warm {
  kind: 'warm'
  root: string
}
export type Answer =
  | { kind: 'found'; id: number; hits: Hit[]; loose: FuzzyHit[] }
  | { kind: 'done'; id: number; ended: Ended }
  | { kind: 'at'; id: number; relative: string }
  | { kind: 'warmth'; warmth: Warmth }
