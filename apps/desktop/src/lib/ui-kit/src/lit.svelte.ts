export function stepped(key: string, at: number | null, count: number, wrap = false): number | null {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowDown':
      if (at === null) return 0
      return at + 1 < count ? at + 1 : wrap ? 0 : at
    case 'ArrowUp':
      if (at === null) return count - 1
      return at > 0 ? at - 1 : wrap ? count - 1 : at
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}
export type Followed = (now: readonly string[]) => number
export function followed(was: readonly string[], at: number): Followed {
  const alone = (names: readonly string[]) => names.filter((one) => one === was[at]).length === 1
  return (now) => {
    if (now.length === was.length && now.every((one, index) => one === was[index])) return at
    return alone(was) && alone(now) ? now.findIndex((one) => one === was[at]) : -1
  }
}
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
