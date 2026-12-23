import { untrack } from 'svelte'

export class Turn {
  private at = $state(0)
  heard(): number {
    return this.at
  }
  turned() {
    untrack(() => (this.at += 1))
  }
}
