import { untrack } from 'svelte'
import {
  api,
  ApiError,
  type GivenRole,
  type MemberRole,
  type Seat,
  type Seats,
  surely,
  type Sharing,
  type SignIn,
  account,
} from '../../accounts/src/api'
import { message } from '../../ui-kit/src/api'
import { quietly } from '../../platform/src/api'
import { idOf, isWebNote, remoteIdFor } from './sharing.svelte'
import type { WorkspaceSpace } from '@orden/contracts'

interface Someone {
  email?: string | null
  guest?: string | null
}
interface Asking {
  me: SignIn
  id: string
  item: string
  folder: string | undefined
}
export function addressesIn(typed: string): string[] {
  const said = typed.replace(/(?:"[^"]*"|[^,;<>"]*)\s*<([^<>\s]+)>/g, ' $1 ')
  const all = said.split(/[,;\s]+/).filter(Boolean)
  const keys = all.map((one) => one.toLowerCase())
  return all.filter((one, at) => keys.indexOf(one.toLowerCase()) === at)
}
export function looksLikeAddress(one: string): boolean {
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(one)
}
class Share {
  spaceId = $state<string | null>(null)
  item = $state<string | null>(null)
  who = $state.raw<Sharing | null>(null)
  working = $state<string | null>(null)
  private sheet = 0
  private changes = 0
  error = $state<string | null>(null)
  email = $state('')
  role = $state<MemberRole>('write')
  wrongAddress = $state(false)
  get busy(): boolean {
    return this.working !== null
  }
  get seats(): Seats | null {
    return this.item ? null : (this.who?.seats ?? null)
  }
  get full(): boolean {
    return this.seats !== null && this.seats.used >= this.seats.most
  }
  waiting(about: string): boolean {
    return this.working === about
  }
  look(space: WorkspaceSpace, path: string | null = null): Promise<unknown> {
    return untrack(() => {
      const spaceId = remoteIdFor(space.root)
      const item = path === null || isWebNote(path) ? null : idOf(path)
      if (!spaceId || (path !== null && !item)) return Promise.resolve()
      this.forget()
      this.spaceId = spaceId
      this.item = item
      return this.run((asking) => api.sharing(asking.me, asking.id, asking.item), 'sheet')
    })
  }
  async lookAgain(): Promise<void> {
    const { me } = account
    const { spaceId: id, item, sheet, changes } = this
    if (!me || !id || !this.who || this.busy) return
    const who = await api.sharing(me, id, item ?? '').catch(quietly)
    if (who && changes === this.changes) this.landed(sheet, who)
  }
  async linkUrl(): Promise<string | null> {
    const held = this.who?.link
    if (held) return held.url
    if (!(await this.setLink('read', 'approval'))) return null
    return this.who?.link?.url ?? null
  }
  forget() {
    this.sheet += 1
    this.spaceId = null
    this.item = null
    this.who = null
    this.working = null
    this.error = null
    this.email = ''
    this.wrongAddress = false
    this.role = 'write'
  }
  async invite() {
    const addresses = addressesIn(this.email)
    if (!addresses.length) return
    this.wrongAddress = addresses.some((one) => !looksLikeAddress(one))
    if (this.wrongAddress) return
    const left = [...addresses]
    while (left.length && !this.full) {
      const role = this.item && this.role === 'admin' ? 'write' : this.role
      if (!(await this.asked(left[0] ?? '', role, 'invite', false))) break
      left.shift()
      this.email = left.join(', ')
    }
  }
  private asked(email: string, role: MemberRole, about: string, goneIsDone = true) {
    return this.change(({ me, id, item, folder }) => api.invite(me, id, email, role, item, folder), about, goneIsDone)
  }
  resend(person: Someone & { role: GivenRole; admin?: boolean }) {
    return this.asked(person.email ?? '', person.admin ? 'admin' : person.role, whoIs(person))
  }
  setLink(role: GivenRole, mode: 'open' | 'approval') {
    return this.change(({ me, id, item, folder }) => api.setShareLink(me, id, role, mode, item, folder), 'link')
  }
  setRole(person: Someone, role: MemberRole) {
    if (role === 'admin' && (person.guest || this.item)) return Promise.resolve(false)
    return this.seated(person, 'members', ({ me, id, item }, seat) => api.setRole(me, id, seat, role, item))
  }
  remove(person: Someone) {
    return this.seated(person, 'members', ({ me, id, item }, seat) => api.putOut(me, id, seat, item))
  }
  accept(person: Someone) {
    return this.seated(person, 'requests', ({ me, id, item }, seat) => api.letIn(me, id, seat, item))
  }
  decline(person: Someone) {
    return this.seated(person, 'requests', ({ me, id, item }, seat) => api.putOut(me, id, seat, item))
  }
  private seated(
    person: Someone,
    kind: 'members' | 'requests',
    work: (asking: Asking, seat: Seat) => Promise<Sharing>,
  ) {
    const seat: Seat = person.guest ? ['guests', person.guest] : [kind, person.email ?? '']
    return this.change((asking) => work(asking, seat), whoIs(person))
  }
  private async change(work: (asking: Asking) => Promise<Sharing>, about: string, goneIsDone = true): Promise<boolean> {
    const done = await this.run(work, about, goneIsDone)
    if (done) await account.loadSpaces().catch(quietly)
    return done
  }
  private run(work: (asking: Asking) => Promise<Sharing>, about: string, goneIsDone = true): Promise<boolean> {
    return untrack(() => this.running(work, about, goneIsDone))
  }
  private async running(work: (asking: Asking) => Promise<Sharing>, about: string, goneIsDone: boolean) {
    const { me } = account
    const id = this.spaceId
    if (!me || !id) return false
    if (this.working !== null) return false
    const asking: Asking = { me, id, item: this.item ?? '', folder: this.who?.folder }
    const sheet = this.sheet
    this.changes += 1
    this.working = about
    this.error = null
    try {
      return this.landed(sheet, await surely(() => work(asking)))
    } catch (error) {
      if (answeredWith(error, 404, 409) && (await this.reread(asking, sheet)) && goneIsDone && answeredWith(error, 404))
        return true
      if (sheet === this.sheet) this.error = message(error, 'could not reach the server')
      return false
    } finally {
      if (sheet === this.sheet) this.working = null
    }
  }
  private landed(sheet: number, who: Sharing): boolean {
    if (sheet !== this.sheet) return false
    this.who = who
    return true
  }
  private async reread(asking: Asking, sheet: number): Promise<boolean> {
    try {
      return this.landed(sheet, await api.sharing(asking.me, asking.id, asking.item))
    } catch (error) {
      quietly(error)
      return false
    }
  }
}
export function whoIs(person: Someone): string {
  return `person:${person.guest ?? person.email ?? ''}`
}
const answeredWith = (error: unknown, ...statuses: number[]) =>
  error instanceof ApiError && statuses.includes(error.status)
export const share = new Share()
export const members = new Share()
account.forgetWithSession(() => {
  share.forget()
  members.forget()
})
