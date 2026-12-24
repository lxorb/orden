import type { Picture } from '../../../agent-protocol/src/api'
import { oneAtATime, quietly } from '../../../platform/src/api'

export const LOOK_EVERY = 2000
export class Watching {
  picture = $state.raw<Picture | null>(null)
  failed = $state(false)
  readonly look: () => Promise<void>
  constructor(peek: () => Promise<Picture>) {
    this.look = oneAtATime(async () => {
      try {
        this.picture = await peek()
        this.failed = false
      } catch (error: unknown) {
        quietly(error)
        this.failed = true
      }
    })
  }
}
