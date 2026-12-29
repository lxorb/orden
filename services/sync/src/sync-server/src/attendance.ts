import { NOW_READS, SIGNED_OUT } from '@orden/sync-core'
import { note } from './failed'
import { endRight, inTime, LATE } from './objects'
import { openIn } from './opened'
import { stillSignedIn } from './signins'
import type { Env, Role } from './types'

const ASK_EVERY = 60_000
const OPEN_FOR = 24 * 60 * 60 * 1000
const ASKED_AT_ONCE = 10
const SETTLES_WITHIN = 15_000
export const NOT_IN_SPACE = [1008, 'no longer in this space'] as const
export type May = Role | 'none'
interface At {
  id: string
  space: string
}
interface Host {
  ctx: DurableObjectState
  env: Env
  table: { name: 'room_sockets'; key: 'note_id' } | { name: 'chat_sockets'; key: 'chat_id' }
  at: () => At | null | Promise<At | null>
  whoOf: (socket: WebSocket) => string
  loginOf: (socket: WebSocket) => string
  access: (id: string, logins: readonly string[]) => Promise<ReadonlyMap<string, May>>
  keeps: (socket: WebSocket, role: Role) => boolean
  ending?: (socket: WebSocket) => void
  elsewhere: (id: string, who: string) => Promise<Response | null>
  left?: (closed: ReadonlySet<WebSocket>) => void
}
export class Attendance {
  private askedAt = 0
  constructor(private readonly host: Host) {}
  holds(who: string, but: ReadonlySet<WebSocket> = new Set()): boolean {
    const { ctx, whoOf } = this.host
    return !!who && ctx.getWebSockets().some((socket) => !but.has(socket) && whoOf(socket) === who)
  }
  async enters(who: string, at: At | null, accept: () => WebSocket | Promise<WebSocket>): Promise<boolean> {
    await this.arrives(who, at)
    const socket = await accept()
    const named = `${this.host.table.name} ${at?.id ?? ''}`
    const settled = await inTime(this.settles(who, at, socket), SETTLES_WITHIN)
    if (settled === LATE) {
      note(`${named} join`, new Error('the database did not answer a join'), null)
      this.turnedAway(who, socket)
      return false
    }
    if (settled && who) {
      this.host.ctx.waitUntil(this.sweep().catch((error: unknown) => note(`${named} sweep`, error, null)))
    }
    return settled
  }
  private async settles(who: string, at: At | null, socket: WebSocket): Promise<boolean> {
    try {
      await this.arrives(who, at)
    } catch (error) {
      this.turnedAway(who, socket)
      throw error
    }
    return !(await this.judge([socket])).has(socket)
  }
  private turnedAway(who: string, socket: WebSocket): void {
    this.end(socket, 1011, 'try again')
    const left = this.left(new Set([who]), new Set([socket]))
    this.host.ctx.waitUntil(left.catch((error: unknown) => note(`${this.host.table.name} left`, error, null)))
  }
  private async left(gone: ReadonlySet<string>, closed: ReadonlySet<WebSocket>): Promise<void> {
    for (const who of gone) await this.leaves(who, closed)
    if (closed.size) this.host.left?.(closed)
  }
  private end(socket: WebSocket, code: number, reason: string): void {
    this.host.ending?.(socket)
    endRight(socket, code, reason)
  }
  private async arrives(who: string, at: At | null): Promise<void> {
    if (!who || !at) return
    const { env, table } = this.host
    await env.DB.prepare(
      `insert into ${table.name} (${table.key}, space_id, who, opened_at) values (?, ?, ?, ?)
       on conflict(${table.key}, who) do update set space_id = excluded.space_id, opened_at = excluded.opened_at`,
    )
      .bind(at.id, at.space, who, Date.now())
      .run()
  }
  async leaves(who: string, closed: ReadonlySet<WebSocket>): Promise<void> {
    if (who && !this.holds(who, closed)) await this.forget(who)
  }
  async forget(who?: string): Promise<void> {
    const { env, table } = this.host
    const at = await this.host.at()
    if (!at) return
    await env.DB.prepare(`delete from ${table.name} where ${table.key} = ?1 and (?2 is null or who = ?2)`)
      .bind(at.id, who ?? null)
      .run()
  }
  private async sweep(): Promise<void> {
    const { env, table } = this.host
    const before = Date.now() - OPEN_FOR
    const here = await this.host.at()
    const { results } = await env.DB.prepare(
      `select ${table.key} as id, who from ${table.name} where opened_at < ? order by opened_at limit ?`,
    )
      .bind(before, ASKED_AT_ONCE)
      .all<{ id: string; who: string }>()
    await Promise.all(
      results.map(async ({ id, who }) => {
        const asked = async () => await openIn(await this.host.elsewhere(id, who))
        const open = id === here?.id ? this.holds(who) : await asked().catch(() => null)
        const where = `${table.key} = ? and who = ? and opened_at < ?`
        const row = [id, who, before]
        await (
          open === false
            ? env.DB.prepare(`delete from ${table.name} where ${where}`).bind(...row)
            : env.DB.prepare(`update ${table.name} set opened_at = ? where ${where}`).bind(Date.now(), ...row)
        ).run()
      }),
    )
  }
  async ask(): Promise<void> {
    const now = Date.now()
    if (now - this.askedAt < ASK_EVERY) return
    this.askedAt = now
    await this.judge(this.host.ctx.getWebSockets())
  }
  async revoke(who: string, told: string | null): Promise<void> {
    const theirs = this.host.ctx.getWebSockets().filter((socket) => this.host.whoOf(socket) === who)
    await this.judge(theirs, told === 'write' || told === 'read' ? told : 'none')
    if (!theirs.length) await this.forget(who)
  }
  private async judge(sockets: readonly WebSocket[], told?: May): Promise<ReadonlySet<WebSocket>> {
    const { host } = this
    const closed = new Set<WebSocket>()
    const gone = new Set<string>()
    const end = (socket: WebSocket, code: number, reason: string) => {
      closed.add(socket)
      gone.add(host.whoOf(socket))
      this.end(socket, code, reason)
    }
    const logins = sockets.map(host.loginOf).filter(Boolean)
    const at = logins.length ? await host.at() : null
    const [live, access] = await Promise.all([
      logins.length ? stillSignedIn(host.env, logins).catch(() => null) : null,
      at && host.access(at.id, [...new Set(logins)]).catch(() => null),
    ])
    for (const socket of sockets) {
      const login = host.loginOf(socket)
      if (!live || !login || live.has(login)) continue
      end(socket, SIGNED_OUT, 'signed out')
    }
    for (const socket of sockets) {
      if (closed.has(socket)) continue
      const may = (live && access?.get(host.loginOf(socket))) ?? told
      if (!may || (!told && may !== 'read' && may !== 'none')) continue
      if (may === 'none') end(socket, ...NOT_IN_SPACE)
      else if (!host.keeps(socket, may)) end(socket, NOW_READS, 'may do something else here now')
    }
    await this.left(gone, closed)
    return closed
  }
}
