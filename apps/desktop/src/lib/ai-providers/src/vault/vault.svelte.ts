import type { Accounts } from '../accounts'
import { fingerprint } from './crypto'
import { agrees, baseOf, type Contents, contentsIn, contentsText } from './merge'
import { heldBack, merged, type Side, without } from './merge'
import { after, type Removed } from './removed'
import type { Table } from './shelf'

const PATH = '/v2/ai/accounts'
const TRIES = 3
export type Standing = 'off' | 'opening' | 'open'
interface Read {
  rev: number
  contents: string | null
}
interface Local extends Contents {
  unread: readonly string[]
  table: Table
}
type Marks = (now: Table, out: readonly string[]) => Partial<Table>
export interface VaultWorld {
  account(): string | null | undefined
  call<T>(path: string, method?: string, body?: unknown): Promise<T>
  alone<T>(work: () => Promise<T>): Promise<T>
  sweep(): Promise<void>
  enter(who: string): Promise<void>
  leave(who: string | null, keep: boolean): Promise<void>
  local(who: string): Promise<Local>
  take(who: string, to: Contents, before: Local, moves: Record<string, string>, marks: Marks): Promise<void>
  sent(who: string, write: string, gone: Removed): Promise<void>
}
function isConflict(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 409
}
async function printsOf(keys: Record<string, string>): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Object.entries(keys).map(async ([id, key]) => [id, await fingerprint(key)] as const),
  )
  return Object.fromEntries(entries)
}
async function sideOf(contents: Contents): Promise<Side> {
  return { contents, prints: await printsOf(contents.keys) }
}
export class Vault {
  standing = $state<Standing>('off')
  seen = $state.raw<Record<string, string>>({})
  owed = false
  private line: Promise<unknown> = Promise.resolve()
  private next: Promise<void> | null = null
  private keep = false
  private hangUp: () => void = () => undefined
  constructor(private readonly world: VaultWorld) {}
  private inLine(work: () => Promise<void>): Promise<void> {
    const done = this.line.then(() => this.world.alone(work))
    this.line = done.catch(() => undefined)
    return done
  }
  refresh(): Promise<void> {
    this.next ??= this.inLine(() => {
      this.next = null
      return this.once()
    }).then(
      () => {
        this.owed = false
      },
      () => {
        this.owed = true
      },
    )
    return this.next
  }
  left(who: string | null, keep = false): Promise<void> {
    this.keep = keep
    this.signedOut()
    return this.inLine(async () => {
      this.signedOut()
      await this.world.leave(who, keep)
    })
  }
  signedOut(): void {
    this.hangUp()
    this.standing = 'off'
    this.seen = {}
  }
  private async once(): Promise<void> {
    await this.world.sweep()
    const account = this.world.account()
    if (!account) {
      this.signedOut()
      if (account === null) await this.world.leave(null, this.keep)
      return
    }
    await this.world.enter(account)
    if (this.standing === 'off') this.standing = 'opening'
    for (let tries = 0; tries < TRIES; tries++) if (await this.met(account)) return
    throw new Error('other devices kept writing the AI accounts meanwhile')
  }
  private still(account: string): void {
    if (this.world.account() !== account) throw new Error('the account of this round has left')
  }
  private async ask<T>(account: string, method?: string, body?: unknown): Promise<T> {
    this.still(account)
    const left = new Promise<never>((_, end) => {
      this.hangUp = () => {
        end(new Error('signed out before the server answered'))
      }
    })
    return Promise.race([this.world.call<T>(PATH, method, body), left])
  }
  private async met(account: string): Promise<boolean> {
    const read = await this.ask<Read>(account)
    if (read.contents === null && read.rev) throw new Error('the server cannot open the AI accounts of the account')
    const kept = read.contents === null ? null : contentsIn(read.contents)
    const remote = kept && (await sideOf(kept))
    const local = await this.world.local(account)
    const { accounts, keys, seen, unread, table } = local
    const here = await sideOf({ accounts, keys, seen: { ...this.seen, ...seen } })
    const { sent, removed: gone } = table
    const base = sent && kept?.writes.includes(sent.write) ? sent.base : table.base
    const { contents, moved } = remote
      ? await merged(base, here, remote, gone, unread)
      : { contents: here.contents, moved: {} }
    const side = { contents, prints: await printsOf(contents.keys) }
    const agreed = !!remote && agrees(baseOf(remote.contents, remote.prints), contents, side.prints)
    const write = agreed ? null : crypto.randomUUID()
    this.still(account)
    this.seen = contents.seen
    const basis = ({ contents: { accounts: to, ...rest }, prints }: Side, out: readonly string[]) => {
      const was = Object.entries(base?.keys ?? {}).filter(([id]) => out.includes(id))
      const held: Accounts = heldBack(to, accounts, base?.accounts ?? null, out)
      return baseOf({ ...rest, accounts: held }, { ...without(prints, out), ...Object.fromEntries(was) })
    }
    await this.world.take(account, contents, local, moved, (now, out) => ({
      base: remote ? basis(remote, out) : base,
      sent: write ? { write, base: basis(side, out) } : null,
      removed: write ? now.removed : after(now.removed, gone),
    }))
    this.still(account)
    this.standing = 'open'
    if (!write) return true
    try {
      const text = contentsText(contents, [...(kept?.writes ?? []), write])
      await this.ask(account, 'PUT', { rev: read.rev, contents: text })
    } catch (error) {
      if (isConflict(error)) return false
      throw error
    }
    await this.world.sent(account, write, gone)
    return true
  }
}
