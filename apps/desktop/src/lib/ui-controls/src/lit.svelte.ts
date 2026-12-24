import { stepped } from '../../ui-kit/src/api'

export class Lit<T> {
  private name = $state<string | null>(null)
  readonly at = $derived.by(() => (this.name === null ? -1 : this.rows().findIndex((one) => this.is(one))))
  readonly row = $derived.by((): T | undefined => this.rows()[this.at])
  constructor(
    private readonly rows: () => readonly T[],
    private readonly nameOf: (row: T) => string,
  ) {}
  private is(row: T): boolean {
    return this.nameOf(row) === this.name
  }
  get chosen(): boolean {
    return this.name !== null
  }
  set(at: number) {
    const row = this.rows()[at]
    this.name = row === undefined ? null : this.nameOf(row)
  }
  step(key: string) {
    this.set(stepped(key, this.at < 0 ? null : this.at, this.rows().length, true) ?? -1)
  }
  async past(act: () => unknown) {
    const { at, name } = this
    await act()
    if (this.name === name && this.at !== at) this.set(Math.min(at, this.rows().length - 1))
  }
}
