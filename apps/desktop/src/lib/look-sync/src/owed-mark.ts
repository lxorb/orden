export interface OwedAccount {
  readonly noAccountForSure: boolean
  readonly known: { id: string } | null
  forgetWithSession(clear: (kept: boolean, accountGone: boolean, user: string | null, pressed: boolean) => void): void
  holdsNoAccount(clear: () => void): void
}
export interface OwedStore {
  read(key: string): unknown
  write(key: string, value: unknown): void
  drop(key: string): void
}
export class OwedMark {
  private latest = 0
  constructor(
    private readonly key: string,
    private readonly account: OwedAccount,
    private readonly store: OwedStore,
  ) {
    const dropNobodys = () => {
      if (this.owner === null) this.drop()
    }
    account.forgetWithSession((_kept, _gone, _user, pressed) => (pressed ? this.drop() : dropNobodys()))
    account.holdsNoAccount(dropNobodys)
  }
  drop(): void {
    this.store.drop(this.key)
  }
  private get owner(): string | null | undefined {
    const kept = this.store.read(this.key)
    if (typeof kept !== 'object' || kept === null || !('who' in kept)) return undefined
    return typeof kept.who === 'string' ? kept.who : null
  }
  get standing(): boolean {
    const owner = this.owner
    if (owner === undefined) return false
    const who = this.account.known?.id ?? null
    return owner === null || who === null || owner === who
  }
  mark(): number {
    if (this.account.noAccountForSure) return 0
    const who = this.account.known?.id ?? (this.standing ? this.owner : null) ?? null
    this.store.write(this.key, { who })
    return ++this.latest
  }
  heard(ticket: number, who = this.account.known?.id ?? null): void {
    if (ticket === 0 || ticket !== this.latest) return
    const owner = this.owner
    if (owner === null || owner === who) this.drop()
  }
}
