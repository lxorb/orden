import type { Grant, Minted } from '../../../agent-protocol/src/api'
import type { AgentsCrate } from './crate'

export type Edit = (grant: Grant) => Grant | null
export class Grants {
  all = $state.raw<readonly Grant[]>([])
  private asked = 0
  private last: Promise<unknown> = Promise.resolve()
  constructor(private readonly crate: Pick<AgentsCrate, 'read' | 'write' | 'mint'>) {}
  named(id: string): string | undefined {
    return this.all.find((one) => one.id === id)?.name
  }
  private inOrder(ask: () => Promise<Grant[]>): Promise<void> {
    this.asked += 1
    const done = this.last
      .then(ask)
      .then((all) => {
        if (this.asked === 1) this.all = all
      })
      .finally(() => (this.asked -= 1))
    this.last = done.catch(() => undefined)
    return done
  }
  read(): Promise<void> {
    return this.inOrder(() => this.crate.read())
  }
  async change(id: string, edit: Edit): Promise<void> {
    this.all = this.all.flatMap((one) => (one.id === id ? (edit(one) ?? []) : one))
    try {
      await this.inOrder(() => this.written(id, edit))
    } catch (error) {
      await this.read()
      throw error
    }
  }
  private async written(id: string, edit: Edit, refused?: string): Promise<Grant[]> {
    const grants = await this.crate.read()
    const was = grants.find((one) => one.id === id)
    if (!was) return grants
    const held = JSON.stringify(was)
    return this.crate.write(was, edit(was)).catch((error: unknown) => {
      if (held === refused) throw error
      return this.written(id, edit, held)
    })
  }
  async mint(name: string): Promise<Minted> {
    const minted = await this.crate.mint(name)
    await this.read()
    return minted
  }
}
