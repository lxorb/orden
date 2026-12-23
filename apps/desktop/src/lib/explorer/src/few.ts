const AT_ONCE = 4
export class Few<One> {
  waiting: One[] = []
  #running = 0
  readonly #run: (one: One) => Promise<void>
  constructor(run: (one: One) => Promise<void>) {
    this.#run = run
  }
  next(): void {
    while (this.#running < AT_ONCE) {
      const one = this.waiting.shift()
      if (one === undefined) return
      this.#running++
      void this.#run(one).finally(() => {
        this.#running--
        this.next()
      })
    }
  }
}
