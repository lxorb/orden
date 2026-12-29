import type { Value } from './ledger'

export class Listed<One extends { id: string }> {
  list = $state.raw<One[]>([])
  constructor(
    private readonly of: (id: string, value: Record<string, unknown>) => One | null,
    private readonly order: (one: One, other: One) => number,
  ) {}
  read(values: ReadonlyMap<string, Value>): void {
    const others = this.list.filter((one) => !values.has(one.id))
    const read = [...values].map(([id, value]) => value && this.of(id, value))
    this.list = [...others, ...read.filter((one) => one !== null)].sort(this.order)
  }
}
