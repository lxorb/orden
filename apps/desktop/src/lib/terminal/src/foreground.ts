import { longAgo, sinceNow, waited } from '../../platform/src/api'
import { Front } from './naming'
import { hostReached } from './remote/hosts'
import { remote } from './remote/hosts.svelte'
import { type PtySource, remoteShell } from './source'
import { hostIdOf, hostShell, type Spec } from './spec'

const ASK_AFTER = 300
const ASK_EVERY = 1000
export interface Fronted {
  readonly local: PtySource | null
  readonly remote: boolean
  spec(): Spec
  respec(spec: Spec): void
  named(): void
}
export class Foreground {
  front = new Front(false)
  marks = false
  private asking = false
  private asked = longAgo
  private unmatched: string | null = null
  constructor(private readonly of: Fronted) {}
  get wsl(): boolean {
    return this.of.spec().shell.startsWith('wsl:')
  }
  get reachedHere(): boolean {
    return this.of.remote && !this.of.spec().via
  }
  began() {
    const { via, ...spec } = this.of.spec()
    if (via) this.of.respec(spec)
    this.unmatched = null
    this.marks = false
    this.front = new Front(this.wsl)
  }
  left() {
    this.giveBack()
    this.front = new Front(false)
  }
  titled(title: string) {
    if (this.front.titled(title)) this.askSoon()
  }
  entered() {
    this.front.entered()
    this.askSoon()
  }
  prompted() {
    this.marks = true
    this.front.prompted()
    if (this.of.spec().via) this.askSoon(0)
  }
  idle() {
    if (this.front.worthLooking) this.askSoon(0)
  }
  async speaker(): Promise<string> {
    const { shell, via } = this.of.spec()
    const host = hostIdOf(shell)
    if (host !== null && !via) return (await remoteShell(host)) ?? shell
    if ((await this.of.local?.program()) !== 'ssh') return via ?? shell
    return host === null ? 'ssh:' : ((await remoteShell(host)) ?? shell)
  }
  private askSoon(after = ASK_AFTER) {
    if (this.asking || this.wsl || this.reachedHere) return
    this.asking = true
    void waited(Math.max(after, ASK_EVERY - this.asked())).then(() => {
      this.asking = false
      return this.ask()
    })
  }
  private async ask() {
    const { local } = this.of
    if (!local) return
    this.asked = sinceNow()
    const found = await local.program()
    if (local !== this.of.local || found === undefined) return
    this.front.looked(found)
    this.of.named()
    if (found === 'ssh') await this.adopt(local)
    else {
      this.unmatched = null
      this.giveBack()
    }
  }
  private async adopt(local: PtySource) {
    if (this.reachedHere) return
    const reached = await local.ssh()
    const said = JSON.stringify(reached)
    if (local !== this.of.local || (!this.of.spec().via && (reached === null || said === this.unmatched))) return
    const fresh = !remote.read
    await remote.ready()
    let host = reached && hostReached(remote.hosts, reached)
    if (reached && !host && !fresh) {
      await remote.refresh()
      host = hostReached(remote.hosts, reached)
    }
    if (!host) this.unmatched = said
    const still = await local.ssh()
    if (local !== this.of.local || JSON.stringify(still) !== said) return
    if (this.of.spec().via && host?.id === hostIdOf(this.of.spec().shell)) return
    this.giveBack()
    const spec = this.of.spec()
    if (!host || hostIdOf(spec.shell) !== null) return
    remote.reached(host.id)
    this.of.respec({ ...spec, shell: hostShell(host.id), via: spec.shell })
  }
  private giveBack() {
    const { via, ...spec } = this.of.spec()
    if (via) this.of.respec({ ...spec, shell: via })
  }
}
