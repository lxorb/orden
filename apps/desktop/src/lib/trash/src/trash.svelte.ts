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
class Trash {
  items = $state<TrashItem[]>([])
  busy = $state(false)
  error = $state<string | null>(null)
  loaded = $state(false)
  private asked = 0
  async load() {
    const asked = ++this.asked
    this.error = null
    const token = account.accountToken
    const [found, remote] = await Promise.all([
      this.fromDevice(),
      token ? this.fromAccount(token, asked) : Promise.resolve([]),
    ])
    if (asked !== this.asked) return
    const device =
      remote.length && found.length ? await (await import('./doubles')).withoutDoubles(found, this.remoteNotes) : found
    if (asked !== this.asked) return
    this.items = [...remote, ...device].sort((a, b) => b.deletedAt - a.deletedAt)
    this.loaded = true
  }
  forgetAccount(): void {
    this.asked++
    this.items = this.items.filter((one) => one.source === 'device')
    this.remoteNotes = []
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
  private async fromAccount(token: string, asked: number): Promise<TrashItem[]> {
    let listing: Awaited<ReturnType<typeof api.trash>>
    try {
      listing = await api.trash(token)
    } catch (error) {
      if (asked === this.asked) this.error = message(error, 'could not reach the server')
      return []
    }
    if (asked !== this.asked) return []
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
    this.remoteNotes = listing.notes
    const notes = listing.notes.map((note) => ({
      id: `note:${note.id}`,
      ref: note.id,
      kind: 'note' as const,
      name: note.path.split('/').pop() ?? note.path,
      detail: [note.spaceName, folderOf(note.path)].filter(Boolean).join(' / '),
      deletedAt: note.deletedAt,
      purgeAt: note.purgeAt,
      source: 'account' as const,
      ...(note.deletedBy ? { by: note.deletedBy } : {}),
      note: { spaceId: note.spaceId, path: note.path },
    }))
    return [...spaces, ...notes]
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
      for (const item of items) await gone(item)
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
      for (const item of this.items.filter((one) => one.source === 'device')) {
        await invoke('purge_trash', { id: item.ref }).catch(() => undefined)
      }
      const token = account.accountToken
      if (token) await whileMore(() => api.emptyTrash(token))
    })
  }
  async sweep() {
    await invoke<number>('purge_trash_older_than', { age: KEEP_FOR }).catch(() => 0)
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
async function gone(item: TrashItem): Promise<void> {
  if (item.source === 'device') {
    await invoke('purge_trash', { id: item.ref })
    return
  }
  const token = account.accountToken
  if (!token) return
  if (item.kind === 'space') await whileMore(() => api.purgeSpace(token, item.ref))
  else await api.purgeNote(token, item.ref)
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
