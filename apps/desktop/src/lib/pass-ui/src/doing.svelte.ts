import { message } from '../../ui-kit/src/api'

export class Doing {
  #busy = $state(false)
  wrong = $state('')
  get busy(): boolean {
    return this.#busy
  }
  async run(work: () => Promise<void>, fallback: string): Promise<void> {
    if (this.#busy) return
    this.#busy = true
    this.wrong = ''
    try {
      await work()
    } catch (error) {
      this.wrong = message(error, fallback)
    } finally {
      this.#busy = false
    }
  }
}
