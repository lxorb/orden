import { portOf } from '@orden/contracts'
import { InOrder, quietly, unturned } from '../../platform/src/api'
import { api, type SignIn } from './client'
import type { RemoteSpace } from './routes'

export abstract class SpaceList {
  abstract readonly signIn: SignIn | null
  abstract readonly me: SignIn | null
  protected abstract chatsKept: readonly string[] | undefined
  spaces = $state.raw<RemoteSpace[]>([])
  private listedFor = $state.raw<SignIn | null>(null)
  readonly listed = $derived(this.listedFor?.stands() ?? false)
  deletedSpaces = $state.raw<string[]>([])
  lockedSpaces = $state.raw<string[]>([])
  private readonly listings = new InOrder()
  private wished = $state.raw<readonly { space: string; chats: boolean }[]>([])
  private readonly withChats = $derived(
    this.spaces.filter((one) => this.wished.find(({ space }) => space === one.id)?.chats ?? one.chats === true),
  )
  space(id: string | null): RemoteSpace | undefined {
    return this.spaces.find((one) => one.id === id)
  }
  get statusShown(): boolean {
    return this.withChats.some((one) => (one.people?.length ?? 0) > 0)
  }
  get chatSpaces(): readonly string[] | undefined {
    return this.listed ? this.withChats.map((one) => one.id) : this.chatsKept
  }
  async turnChats(space: string, chats: boolean): Promise<void> {
    const { me } = this
    if (!me) return
    const wish = { space, chats }
    this.wished = [...this.wished.filter((one) => one.space !== space), wish]
    try {
      await api.setSpaceChats(me, space, chats)
      if (this.wished.includes(wish))
        this.spaces = this.spaces.map((one) => (one.id === space ? { ...one, chats } : one))
      this.listings.past()
    } finally {
      this.wished = this.wished.filter((one) => one !== wish)
    }
    await this.loadSpaces().catch(quietly)
  }
  listOnce(): void {
    if (!this.listed) void this.loadSpaces().catch(quietly)
  }
  spaceEnded(id: string) {
    this.listings.past()
    this.spaces = this.spaces.filter((one) => one.id !== id)
  }
  async loadSpaces() {
    const { signIn } = this
    if (!signIn) return
    const newest = this.listings.ask()
    const { spaces, deleted, locked = [] } = await api.listSpaces(signIn)
    if (!newest()) return
    this.spaces = spaces.map((one) => (one.role === 'owner' ? one : { ...one, name: unturned(one.name) }))
    this.deletedSpaces = deleted
    this.lockedSpaces = locked
    this.listedFor = signIn
    this.chatsKept = spaces.filter((one) => one.chats === true).map((one) => one.id)
    const sharing = portOf('sharing.spaces')
    if (sharing.ok) await sharing.value.listed(() => signIn.stands())
    if (!signIn.stands()) return
    const archived = portOf('spaces.archived')
    if (archived.ok) await archived.value.listed()
  }
  protected forgetSpaces() {
    this.spaces = []
    this.listedFor = null
    this.deletedSpaces = []
    this.lockedSpaces = []
    this.wished = []
  }
}
