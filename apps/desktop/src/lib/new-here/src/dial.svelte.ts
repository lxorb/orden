import { type Aim, RESTING } from './sun-keys'

export class Dial {
  open = $state<number | null>(RESTING.open)
  index = $state<number | null>(RESTING.index)
  get aim(): Aim {
    return { open: this.open, index: this.index }
  }
  set aim(next: Aim) {
    this.open = next.open
    this.index = next.open === null ? null : next.index
  }
  picked(slot: number, index: number): boolean {
    return this.open === slot && this.index === index
  }
}
