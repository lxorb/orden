import { asRecord, invoke, isDesktop, isRecord, isString, quietly } from '../../../platform/src/api'
import { orSay } from '../or-say'
import {
  type ConfigHost,
  type Destination,
  type Host,
  hostsOf,
  type Kept,
  NOTHING_KEPT,
  type Own,
  said,
  withAbout,
} from './hosts'

function readAnswer(value: unknown): { config: ConfigHost[]; kept: Kept; file: string | null } {
  const answer = asRecord(value)
  const listed: unknown[] = Array.isArray(answer.config) ? answer.config : []
  const config = listed.flatMap((one) =>
    isRecord(one) && isString(one.id)
      ? [{ ...(one as unknown as ConfigHost), also: Array.isArray(one.also) ? one.also : [] }]
      : [],
  )
  return {
    config,
    kept: readKept(answer.kept),
    file: isString(answer.file) ? answer.file : null,
  }
}
function readKept(value: unknown): Kept {
  const kept: Partial<Kept> = asRecord(value)
  return {
    own: Array.isArray(kept.own) ? kept.own : [],
    about: isRecord(kept.about) ? kept.about : {},
    order: Array.isArray(kept.order) ? kept.order : [],
    groups: Array.isArray(kept.groups) ? kept.groups : [],
  }
}
function ownId(): string {
  return `n-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
}
type Edit = (kept: Kept, hosts: readonly Host[]) => Kept
class Remote {
  hosts = $state.raw<Host[]>([])
  kept = $state.raw<Kept>(NOTHING_KEPT)
  file = $state<string | null>(null)
  read = $state(false)
  private config: ConfigHost[] = []
  private disk = NOTHING_KEPT
  private pending: readonly Edit[] = []
  private last: Promise<void> = Promise.resolve()
  private asking: Promise<void> | null = null
  private next(work: () => Promise<void>): Promise<void> {
    return (this.last = this.last.then(work))
  }
  refresh(): Promise<void> {
    if (!isDesktop) return Promise.resolve()
    this.asking ??= this.next(() => this.reread()).finally(() => (this.asking = null))
    return this.asking
  }
  private reread(): Promise<void> {
    return invoke<unknown>('remote_hosts')
      .then((answer) => {
        const { config, kept, file } = readAnswer(answer)
        this.config = config
        this.file = file
        this.disk = kept
        this.show()
      })
      .catch(quietly)
      .finally(() => (this.read = true))
  }
  async ready(): Promise<void> {
    if (!this.read) await this.refresh()
  }
  byId(id: string): Host | undefined {
    return this.hosts.find((host) => host.id === id)
  }
  private edited(kept: Kept, edit: Edit): Kept {
    return edit(kept, hostsOf(this.config, kept))
  }
  private show() {
    this.kept = this.pending.reduce((kept, edit) => this.edited(kept, edit), this.disk)
    this.hosts = hostsOf(this.config, this.kept)
  }
  keep(edit: Edit, orElse: string | null = 'Could not save your hosts'): Promise<void> {
    this.pending = [...this.pending, edit]
    this.show()
    return this.next(async () => {
      await orSay(orElse, this.write(edit))
      this.pending = this.pending.slice(1)
      this.show()
    })
  }
  private async write(edit: Edit): Promise<void> {
    for (;;) {
      const was = this.disk
      try {
        this.disk = readKept(await invoke<unknown>('remote_keep', { was, kept: this.edited(was, edit) }))
        return
      } catch (error) {
        await this.reread()
        if (JSON.stringify(this.disk) === JSON.stringify(was)) throw error
      }
    }
  }
  async make(wanted: Destination): Promise<Host | undefined> {
    const own: Own = {
      id: ownId(),
      name: said(wanted),
      hostname: wanted.hostname,
      ...(wanted.user ? { user: wanted.user } : {}),
      ...(wanted.port !== null ? { port: wanted.port } : {}),
    }
    await this.keep((kept) => ({ ...kept, own: [...kept.own, own] }))
    return this.byId(own.id)
  }
  reached(id: string): void {
    void this.keep((kept) => withAbout(kept, id, { last: Date.now() }), null)
  }
}
export const remote = new Remote()
