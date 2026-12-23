import { account, api } from '../../accounts/src/api'
import { message, prompt } from '../../ui-kit/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { folderOf, insideSpace, rowName, samePath, within, invoke } from '../../platform/src/api'
import { fileAsking, workspace } from '../../workspace/src/api'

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
  arrived?: boolean
}
interface DeviceEntry {
  id: string
  kind: string
  name: string
  from: string
  trashedAt: number
  arrived?: boolean
}
const ROUNDS = 40
async function whileMore(purge: () => Promise<{ more?: boolean }>): Promise<void> {
  for (let round = 0; round < ROUNDS; round++) {
    if (!(await purge()).more) return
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
    const token = account.accountToken
    const [found, remote] = await Promise.all([
      this.fromDevice(),
      token ? this.fromAccount(token, asked) : Promise.resolve({ items: [], next: null }),
    ])
    if (asked !== this.asked) return
    const device =
      remote.items.length && found.length
        ? await (await import('./doubles')).withoutDoubles(found, this.remoteNotes)
        : found
    if (asked !== this.asked) return
    this.items = [...remote.items, ...device].sort(newestFirst)
    this.next = remote.next
    this.loaded = true
  }
  async more(): Promise<boolean> {
    const token = account.accountToken
    const after = this.next
    if (!token || after === null || this.pulling === after) return false
    const asked = this.asked
    this.pulling = after
    try {
      const listing = await api.trash(token, after)
      if (asked !== this.asked || this.next !== after) return false
      this.remoteNotes = [...this.remoteNotes, ...listing.notes]
      this.items = [...this.items, ...fromListing(listing)].sort(newestFirst)
      this.next = listing.next ?? null
      this.pages++
      return true
    } catch (error) {
      if (asked === this.asked) this.error = message(error, 'could not reach the server')
      return false
    } finally {
      if (this.pulling === after) this.pulling = null
    }
  }
  forgetAccount(): void {
    this.asked++
    this.items = this.items.filter((one) => one.source === 'device')
    this.remoteNotes = []
    this.next = null
    this.pages = 1
    this.error = null
  }
  private remoteNotes: { spaceId: string; path: string; deletedAt: number }[] = []
  private async fromDevice(): Promise<TrashItem[]> {
    const entries = await invoke<DeviceEntry[]>('list_trash').catch(() => [] as DeviceEntry[])
    return entries.map((entry) => ({
      id: `device:${entry.id}`,
      ref: entry.id,
      kind: kindOf(entry.kind),
      name: entry.name,
      detail: placeOf(entry.from.replace(/\\/g, '/')),
      deletedAt: entry.trashedAt,
      purgeAt: entry.trashedAt + KEEP_FOR,
      source: 'device' as const,
      from: entry.from.replace(/\\/g, '/'),
      ...(entry.arrived === true ? { arrived: true } : {}),
    }))
  }
  private async fromAccount(token: string, asked: number): Promise<{ items: TrashItem[]; next: string | null }> {
    const items: TrashItem[] = []
    const notes: TrashEntry[] = []
    let after: string | undefined
    for (let page = 0; page < this.pages; page++) {
      let listing: TrashListing
      try {
        listing = await api.trash(token, after)
      } catch (error) {
        if (asked === this.asked) this.error = message(error, 'could not reach the server')
        return { items: [], next: null }
      }
      if (asked !== this.asked) return { items: [], next: null }
      items.push(...fromListing(listing))
      notes.push(...listing.notes)
      after = listing.next
      if (after === undefined) break
    }
    this.remoteNotes = notes
    return { items, next: after ?? null }
  }
  restorable(item: TrashItem): boolean {
    if (item.from === undefined) return true
    const at = whereFrom(item.from)
    return at === null || canWriteAt(at)
  }
  async restore(...items: TrashItem[]): Promise<boolean> {
    const able = items.filter((item) => this.restorable(item))
    if (!able.length) return true
    if (able.length > 1) {
      const { mayChange } = await fileAsking()
      const rows = able.map(({ name, kind }) => ({ name, folder: kind !== 'note', files: kind === 'note' ? 1 : 0 }))
      if (!(await mayChange('Restore', rows))) return false
    }
    await this.act(async () => {
      const { restored } = await import('./restoring')
      for (const item of able) await restored(item)
    })
    return true
  }
  async purge(...items: TrashItem[]) {
    const one = items.length === 1 ? items[0] : undefined
    if (!items.length) return
    const sure = await prompt.confirm({
      title: one
        ? `Delete ${rowName(one.name, one.kind !== 'note')} forever?`
        : `Delete ${items.length} items forever?`,
      detail: 'This cannot be undone.',
      confirmLabel: 'Delete forever',
      danger: true,
    })
    if (!sure) return
    await this.act(async () => {
      await Promise.all([goneHere(items), goneFromAccount(items)])
    })
  }
  async empty() {
    const sure = await prompt.confirm({
      title: 'Delete everything forever?',
      detail: 'Everything in Recently deleted is gone for good. This cannot be undone.',
      confirmLabel: 'Delete all',
      danger: true,
    })
    if (!sure) return
    await this.act(async () => {
      const token = account.accountToken
      await Promise.all([goneHere(this.items), token && whileMore(() => api.emptyTrash(token))])
    })
  }
  async sweep() {
    await invoke('purge_trash_older_than', { age: KEEP_FOR }).catch(() => undefined)
    if (this.loaded) await this.load()
  }
  private async act(work: () => Promise<void>) {
    this.busy = true
    this.error = null
    let failed: string | null = null
    try {
      await work()
    } catch (error) {
      failed = message(error, 'that did not work')
    }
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
async function goneFromAccount(items: readonly TrashItem[]): Promise<void> {
  const token = account.accountToken
  if (!token) return
  for (const { source, kind, ref } of items) {
    if (source === 'device') continue
    if (kind === 'space') await whileMore(() => api.purgeSpace(token, ref))
    else if (kind === 'folder') await whileMore(() => api.purgeFolder(token, ref))
    else await api.purgeNote(token, ref)
  }
}
account.forgetWithSession(() => trash.forgetAccount())
const placed = (from: string) => from.startsWith('/') || /^[A-Za-z]:[\\/]/.test(from)
function placeOf(from: string): string {
  for (const space of workspace.spaces) {
    const inner = within(space.root, placed(from) ? from : insideSpace(folderOf(space.root), from))
    if (inner === '') return ''
    if (inner !== null) return [space.name, folderOf(inner)].filter(Boolean).join(' / ')
  }
  return folderOf(from)
}
function whereFrom(from: string): string | null {
  if (placed(from)) return from
  for (const space of workspace.spaces) {
    const path = insideSpace(folderOf(space.root), from)
    if (samePath(path, space.root) || within(space.root, path) !== null) return path
  }
  return null
}
