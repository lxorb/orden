import { api, type SignIn } from './client'
import type { Connector } from './routes'
import { account } from './account.svelte'
import { message } from '../../ui-kit/src/api'
import { every, isRecord, Kept, KeptText } from '../../platform/src/api'

export type Client = 'claude' | 'chatgpt' | 'other'
const POLL = 4000
class Connectors {
  clients = $state.raw<Connector['clients']>([])
  token = $state.raw<Omit<Connector, 'clients'> | null>(null)
  private readonly picked = new KeptText<Client>('orden:llm-client', (text) =>
    text === 'chatgpt' || text === 'other' ? text : 'claude',
  )
  private readonly reads = new Kept('orden:llm', (saved) => ({
    readOnly: !isRecord(saved) || saved.readOnly !== false,
  }))
  freshToken = $state<string | null>(null)
  busy = $state(false)
  error = $state<string | null>(null)
  get client(): Client {
    return this.picked.value
  }
  get readOnly(): boolean {
    return this.reads.value.readOnly
  }
  forget() {
    this.clients = []
    this.token = null
    this.freshToken = null
    this.busy = false
    this.error = null
  }
  choose(client: Client) {
    this.picked.change(() => client)
  }
  async load() {
    if (!account.me) return
    try {
      const { clients, ...token } = await api.connector(account.me)
      this.clients = clients
      this.token = token
    } catch {
      // A failed refresh keeps what was last known.
    }
  }
  watch(): () => void {
    void this.load()
    return every(() => {
      if (document.visibilityState === 'visible') void this.load()
    }, POLL)
  }
  private async change(work: (me: SignIn) => Promise<unknown>, fallback = 'could not reach the server') {
    const { me } = account
    if (!me) return
    this.busy = true
    this.error = null
    await work(me).catch((error: unknown) => {
      this.error = message(error, fallback)
    })
    if (!me.stands()) return
    await this.load()
    if (me.stands()) this.busy = false
  }
  disconnect(id: string): Promise<void> {
    this.clients = this.clients.filter((one) => one.id !== id)
    return this.change((me) => api.disconnectClient(me, id))
  }
  createToken(): Promise<void> {
    return this.change(async (me) => {
      this.freshToken = (await api.issueConnector(me, this.readOnly)).token
    }, 'could not create a token')
  }
  revokeToken(): Promise<void> {
    return this.change(async (me) => {
      await api.revokeConnector(me)
      this.freshToken = null
    })
  }
  setReadOnly(on: boolean) {
    this.reads.change(() => ({ readOnly: on }))
  }
}
export const connectors = new Connectors()
account.forgetWithSession(() => connectors.forget())
