import { api, type SignIn } from './client'
import { account } from './account.svelte'
import { message } from '../../ui-kit/src/api'
import { isRecord, Kept, KeptText } from '../../platform/src/api'

export type Client = 'claude' | 'chatgpt' | 'other'
interface Connected {
  id: string
  name: string
  readOnly: boolean
  createdAt: number
  lastUsedAt: number | null
}
interface Token {
  exists: boolean
  readOnly: boolean
  lastUsedAt: number | null
}
const POLL = 4000
class Connectors {
  private forgetting = false
  clients = $state.raw<Connected[]>([])
  token = $state.raw<Token | null>(null)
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
  restore() {
    if (!this.forgetting) {
      this.forgetting = true
      account.forgetWithSession(() => {
        this.clients = []
        this.token = null
        this.freshToken = null
        this.busy = false
        this.error = null
      })
    }
  }
  choose(client: Client) {
    this.picked.change(() => client)
  }
  async load() {
    if (!account.me) {
      this.clients = []
      this.token = null
      return
    }
    try {
      const listed = await api.connector(account.me)
      this.clients = listed.clients
      this.token = {
        exists: listed.exists,
        readOnly: listed.readOnly,
        lastUsedAt: listed.lastUsedAt,
      }
      if (listed.exists) this.setReadOnly(listed.readOnly)
    } catch {
      // A failed refresh keeps what was last known.
    }
  }
  watch(): () => void {
    void this.load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void this.load()
    }, POLL)
    return () => clearInterval(timer)
  }
  async disconnect(id: string) {
    if (!account.me) return
    this.clients = this.clients.filter((one) => one.id !== id)
    this.error = null
    try {
      await api.disconnectClient(account.me, id)
    } catch (error) {
      this.error = message(error, 'could not reach the server')
    } finally {
      await this.load()
    }
  }
  private async change(work: (me: SignIn) => Promise<void>, fallback: string) {
    const { me } = account
    if (!me) return
    this.busy = true
    this.error = null
    try {
      await work(me)
      await this.load()
    } catch (error) {
      this.error = message(error, fallback)
    }
    if (me.stands()) this.busy = false
  }
  createToken(): Promise<void> {
    return this.change(async (me) => {
      this.freshToken = (await api.issueConnector(me, this.readOnly)).token
      this.setReadOnly(this.readOnly)
    }, 'could not create a token')
  }
  revokeToken(): Promise<void> {
    return this.change(async (me) => {
      await api.revokeConnector(me)
      this.freshToken = null
    }, 'could not reach the server')
  }
  setReadOnly(on: boolean) {
    this.reads.change(() => ({ readOnly: on }))
  }
}
export const connectors = new Connectors()
