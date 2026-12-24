import {
  type Action,
  type Answer,
  type Classification,
  type DeviceAdapter,
  type Held,
  type Link,
  pathsIn,
  type View,
} from '@orden/sync-core/sim'
import type { MemoryDisk } from '../src/memory-disk'

export interface Core<State, Event, Effect> {
  step: (state: State, event: Event) => { state: State; effects: readonly Effect[] }
}
interface Reach<Kept> {
  readonly disk: MemoryDisk
  readonly link: Link
  readonly keep: (kept: Kept) => void
}
export interface Ports<State, Kept, Event, Effect> {
  boot(kept: Kept): State
  heard(state: State, action: Action, disk: MemoryDisk): Promise<readonly Event[]>
  due(state: State): readonly Event[]
  does(effect: Effect, reach: Reach<Kept>): Promise<readonly Event[]>
  answered(state: State, id: string, choice: Answer): readonly Event[]
  shows(state: State): { view: View; owes: readonly string[]; held: readonly Held[] }
}
const away: Link = () => Promise.resolve(null)
export class SteppedDevice<State, Kept, Event, Effect> implements DeviceAdapter {
  running = true
  private state: State
  private life = 0
  private link: Link | null = null
  constructor(
    readonly id: string,
    readonly root: string,
    private readonly core: Core<State, Event, Effect>,
    private readonly ports: Ports<State, Kept, Event, Effect>,
    readonly disk: MemoryDisk,
    private kept: Kept,
  ) {
    this.state = ports.boot(kept)
  }
  private async tell(events: readonly Event[]): Promise<void> {
    const { life, link } = this
    const keep = (kept: Kept) => {
      if (this.life === life) this.kept = kept
    }
    const reach = { disk: this.disk, link: link ?? away, keep }
    for (const event of events) {
      if (this.life !== life) return
      const { state, effects } = this.core.step(this.state, event)
      this.state = state
      for (const effect of effects) {
        const answers = await this.ports.does(effect, reach)
        await this.tell(answers)
        if (this.life !== life) return
      }
    }
  }
  private reaches(action: Action): boolean {
    const { entries } = this.ports.shows(this.state).view
    const paths = entries.map(({ id }) => pathsIn(entries)(id))
    return [
      'note' in action ? action.note : null,
      'target' in action ? action.target : null,
      'folder' in action ? action.folder : null,
    ].every((pick) => pick === null || paths.includes(String(pick)))
  }
  async act(action: Action): Promise<void> {
    if (!this.reaches(action)) return
    await this.tell(await this.ports.heard(this.state, action, this.disk))
  }
  async pass(link: Link): Promise<void> {
    if (!this.running || this.link) return
    const { life } = this
    this.link = link
    await this.act({ t: 'save' })
    await this.tell(this.ports.due(this.state))
    if (this.life === life) this.link = null
  }
  async answer(id: string, choice: Answer): Promise<void> {
    await this.tell(this.ports.answered(this.state, id, choice))
  }
  async quit(): Promise<void> {
    await this.act({ t: 'save' })
    await this.crash()
  }
  crash(): Promise<void> {
    this.life += 1
    this.link = null
    this.running = false
    return Promise.resolve()
  }
  launch(): Promise<void> {
    if (!this.running) this.state = this.ports.boot(this.kept)
    this.running = true
    return Promise.resolve()
  }
  view(): Promise<View> {
    return Promise.resolve(this.ports.shows(this.state).view)
  }
  held(): readonly Held[] {
    return this.ports.shows(this.state).held
  }
  owes(): Promise<readonly string[]> {
    return Promise.resolve(this.ports.shows(this.state).owes)
  }
  files(): Record<string, string | null> {
    return filesUnder(this.disk, this.root)
  }
  binnedWith(): readonly string[] {
    return []
  }
  classified(): Classification[] {
    return []
  }
}
export function filesUnder(disk: MemoryDisk, root: string): Record<string, string | null> {
  const at = `${root}/`
  const under = [...[...disk.folders].map((path) => [path, null] as const), ...disk.files]
  return Object.fromEntries(
    under.flatMap(([path, text]) => (path.startsWith(at) ? [[path.slice(at.length), text]] : [])),
  )
}
