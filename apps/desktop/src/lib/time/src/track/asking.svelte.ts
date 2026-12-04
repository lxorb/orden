import type { Per } from '../records'

class Asks {
  colour = $state<string | null>(null)
  goal = $state<{ activity: string; per: Per } | null>(null)
}
export const asks = new Asks()
