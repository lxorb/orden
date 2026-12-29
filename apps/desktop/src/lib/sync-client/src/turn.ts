import type { Core } from './core'
import type { Blobs } from './files'
import type { SpaceState } from './places'
import type { World } from './world'

type Ask = World['account']['ask']
type Stored = Pick<Blobs, 'up' | 'down' | 'replace' | 'have'>
export class Over extends Error {}
export class Turn {
  private readonly life: number
  constructor(
    readonly core: Core,
    readonly space: SpaceState,
    private readonly stands?: () => Promise<boolean>,
  ) {
    this.life = core.life
  }
  goesOn(): void {
    if (this.core.life !== this.life) throw new Over()
  }
  async stillStands(): Promise<void> {
    if (this.stands && !(await this.stands())) throw new Over()
    this.goesOn()
  }
  async commit(lasts?: boolean): Promise<void> {
    await this.core.commit(lasts)
    this.goesOn()
  }
  async ask<T>(route: Parameters<Ask>[0], body: Parameters<Ask>[1], read: (reply: unknown) => T | null): Promise<T> {
    if (route === 'ops') this.space.news = true
    const reply = await this.world.account.ask(route, body, this.space.id)
    if (reply === null) throw new Over()
    await this.stillStands()
    const said = read(reply)
    if (said === null) throw new Error(`the account answered the ${route} with something else`)
    return said
  }
  get blobs(): Stored | undefined {
    const { blobs } = this.world
    if (!blobs) return undefined
    return {
      up: (...one) => this.heard(() => blobs.up(...one)),
      down: (...one) => this.heard(() => blobs.down(...one)),
      replace: (...one) => this.heard(() => blobs.replace(...one)),
      ...(blobs.have && { have: async (...one) => (await this.heard(async () => blobs.have?.(...one))) ?? null }),
    }
  }
  private get world(): Pick<World, 'account' | 'blobs'> {
    return this.core.world as World
  }
  private async heard<T>(ask: () => Promise<T>): Promise<T> {
    const said = await ask()
    await this.stillStands()
    return said
  }
}
export async function unlessOver<T>(work: Promise<T>, over: T): Promise<T> {
  try {
    return await work
  } catch (error) {
    if (error instanceof Over) return over
    throw error
  }
}
