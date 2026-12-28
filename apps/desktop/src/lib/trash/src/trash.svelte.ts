import { account, api, type SignIn } from '../../accounts/src/api'
import type { TrashEntry as Kept } from '../../crate/src/api'
import { message, prompt } from '../../ui-kit/src/api'
import { canWriteAt } from '../../sharing/src/api'
import {
  folderOf,
  joinPath,
  placed,
  readDisk,
  rowName,
  spaceHolding,
  within,
  invoke,
  quietly,
} from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import { fileAsking, workspace } from '../../workspace/src/api'
import { heard } from './heard'

const KEPT_DAYS = 14
const KEEP_FOR = KEPT_DAYS * 24 * 60 * 60 * 1000
export interface TrashItem {
  id: string
  kind: 'note' | 'folder' | 'space'
  name: string
  detail: string
  deletedAt: number
  purgeAt: number
  source: 'account' | 'device'
  ref: string
  by?: string
  from?: string
  note?: { spaceId: string; path: string }
}
const ROUNDS = 40
async function whileMore(purge: () => Promise<{ more?: boolean } | null>): Promise<void> {
  for (let round = 0; round < ROUNDS; round++) {
    if (!(await heard(purge()))?.more) return
  }
}
function kindOf(kind: string): TrashItem['kind'] {
  return kind === 'space' || kind === 'folder' ? kind : 'note'
}
type TrashListing = Awaited<ReturnType<typeof api.trash>>
type TrashEntry = TrashListing['notes'][number]
const newestFirst = (a: TrashItem, b: TrashItem) => b.deletedAt - a.deletedAt
function fromListing(listing: TrashListing): TrashItem[] {
  const spaces = listing.spaces.map((space) => ({
    id: `space:${space.id}`,
    ref: space.id,
    kind: 'space' as const,
    name: space.name,
    detail: space.notes === 1 ? '1 note' : `${space.notes} notes`,
    deletedAt: space.deletedAt,
    purgeAt: space.purgeAt,
    source: 'account' as const,
  }))
  const entries = (kind: 'note' | 'folder', list: readonly TrashEntry[]) =>
    list
      .filter((one) => one.within === undefined)
      .map((one) => ({
        id: `${kind}:${one.id}`,
        ref: one.id,
        kind,
        name: one.path.split('/').pop() ?? one.path,
        detail: [one.spaceName, folderOf(one.path)].filter(Boolean).join(' / '),
        deletedAt: one.deletedAt,
        purgeAt: one.purgeAt,
        source: 'account' as const,
        ...(one.deletedBy ? { by: one.deletedBy } : {}),
        note: { spaceId: one.spaceId, path: one.path },
      }))
  return [...spaces, ...entries('note', listing.notes), ...entries('folder', listing.folders ?? [])]
}
class Trash {
  items = $state.raw<TrashItem[]>([])
  busy = $state(false)
  error = $state<string | null>(null)
  loaded = $state(false)
  next = $state<string | null>(null)
  private asked = 0
  private pages = 1
  private pulling: string | null = null
  async load() {
    const asked = ++this.asked
    this.error = null
    const [found, remote] = await Promise.all([
      this.fromDevice(asked),
      account.me ? this.fromAccount(account.me, asked) : Promise.resolve({ items: [], next: null }),
    ])
    if (asked !== this.asked) return
    this.items = [...remote.items, ...found].sort(newestFirst)
    this.next = remote.next
    this.loaded = true
  }
  async more(): Promise<boolean> {
    const { me } = account
    const after = this.next
    if (!me || after === null || this.pulling === after) return false
    this.pulling = after
    const listing = await this.page(me, after, this.asked)
    if (this.pulling === after) this.pulling = null
    if (!listing || this.next !== after) return false
    this.items = [...this.items, ...fromListing(listing)].sort(newestFirst)
    this.next = listing.next ?? null
    this.pages++
    return true
  }
  private async page(me: SignIn, after: string | undefined, asked: number): Promise<TrashListing | null> {
    const listing = await api.trash(me, after).catch((error: unknown) => {
      if (asked === this.asked) this.error = message(error, 'could not reach the server')
      return null
    })
    return asked === this.asked ? listing : null
  }
  forgetAccount(): void {
    this.asked++
    this.items = this.items.filter((one) => one.source === 'device')
    this.next = null
    this.pages = 1
    this.error = null
  }
  private async fromDevice(asked: number): Promise<TrashItem[]> {
    const read = await readDisk('list_trash')
    const all: (Kept & { of?: string })[] = read.kind === 'there' ? read.value : []
    const entries = all.filter(({ of }) => of === undefined || of === account.accountId)
    const settled = entries.every((one) => placed(one.from))
    const home = settled ? '' : await invoke('spaces_root').catch(quietly)
    if ((read.kind === 'unread' || home === undefined) && asked === this.asked) {
      this.error = 'Recently deleted could not be read'
    }
    if (home === undefined) return []
    const whole = (from: string) => (placed(from) ? from : joinPath(home, from)).replace(/\\/g, '/')
    return entries.map((entry) => ({
      id: `device:${entry.id}`,
      ref: entry.id,
      kind: kindOf(entry.kind),
      name: entry.name,
      detail: placeOf(whole(entry.from)),
      deletedAt: entry.trashedAt,
      purgeAt: entry.trashedAt + KEEP_FOR,
      source: 'device' as const,
      from: whole(entry.from),
    }))
  }
  private async fromAccount(me: SignIn, asked: number): Promise<{ items: TrashItem[]; next: string | null }> {
    const items: TrashItem[] = []
    let after: string | undefined
    for (let page = 0; page < this.pages; page++) {
      const listing = await this.page(me, after, asked)
      if (!listing) return { items: [], next: null }
      items.push(...fromListing(listing))
      after = listing.next
      if (after === undefined) break
    }
    return { items, next: after ?? null }
  }
  restorable(item: TrashItem): boolean {
    return item.from === undefined || canWriteAt(item.from)
  }
  async restore(...items: TrashItem[]): Promise<boolean> {
    const { me } = account
    const able = items.filter((item) => this.restorable(item))
    if (!able.length) return true
    if (able.length > 1) {
      const { mayChange } = await fileAsking()
      const rows = able.map(({ name, kind }) => ({ name, folder: kind !== 'note', files: kind === 'note' ? 1 : 0 }))
      if (!(await mayChange('Restore', rows))) return false
    }
    await this.act(async () => {
      const { restored } = await import('./restoring')
      for (const item of able) await restored(item, me)
    })
    return true
  }
  async purge(...items: TrashItem[]) {
    const one = items.length === 1 ? items[0] : undefined
    if (!items.length) return
    const what = one ? rowName(one.name, one.kind !== 'note') : `${items.length} items`
    const asks = { title: `Delete ${what} forever?`, detail: 'This cannot be undone.', confirmLabel: 'Delete forever' }
    await this.forever(
      asks,
      () => items,
      (me) => goneFromAccount(items, me),
    )
  }
  async empty() {
    const asks = {
      title: 'Delete everything forever?',
      detail: 'Everything in Recently deleted is gone for good. This cannot be undone.',
      confirmLabel: 'Delete all',
    }
    await this.forever(
      asks,
      () => this.items,
      (me) => whileMore(() => api.emptyTrash(me)),
    )
  }
  async sweep() {
    await protection.finishLeft()
    await invoke('purge_trash_older_than', { age: KEEP_FOR }).catch(quietly)
    if (this.loaded) await this.load()
  }
  private async forever(
    asks: { title: string; detail: string; confirmLabel: string },
    items: () => readonly TrashItem[],
    fromAccount: (me: SignIn) => Promise<void>,
  ) {
    if (!(await prompt.confirm('names', { ...asks, danger: true }))) return
    const { me } = account
    await this.act(async () => {
      await Promise.all([goneHere(items()), me && fromAccount(me)])
    })
  }
  private async act(work: () => Promise<void>) {
    this.busy = true
    this.error = null
    const failed = await work().then(
      () => null,
      (error: unknown) => message(error, 'that did not work'),
    )
    this.busy = false
    await this.load()
    if (failed !== null) this.error = failed
  }
}
export const trash = new Trash()
async function goneHere(items: readonly TrashItem[]): Promise<void> {
  const ids = items.filter((item) => item.source === 'device').map((item) => item.ref)
  if (ids.length) await invoke('purge_trash', { ids })
}
async function goneFromAccount(items: readonly TrashItem[], me: SignIn): Promise<void> {
  for (const { source, kind, ref } of items) {
    if (source !== 'device') await whileMore(() => api.purge(me, kind, ref))
  }
}
account.forgetWithSession(() => trash.forgetAccount())
function placeOf(from: string): string {
  const space = spaceHolding(workspace.spaces, from)
  const inner = space && within(space.root, from)
  if (inner === '') return ''
  return space && inner ? [space.name, folderOf(inner)].filter(Boolean).join(' / ') : folderOf(from)
}
