import { isObject } from '../../../sync-server/src/api'

const API = 'https://api.cloudflare.com/client/v4'
const ORDEND = 'http://127.0.0.1:7680'
class TunnelError extends Error {
  constructor(
    readonly status: number,
    readonly code: number,
    message: string,
  ) {
    super(message)
    this.name = 'TunnelError'
  }
}
export interface Access {
  team: string
  aud: string
}
type Fetch = typeof fetch
type Kept = Record<string, unknown> & { id: string }
const isKept = (value: unknown): value is Kept => isObject(value) && typeof value.id === 'string'
export class Tunnels {
  constructor(
    private readonly token: string,
    private readonly account: string,
    private readonly zone: string,
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
  ) {}
  private async ask(method: string, path: string, body?: unknown): Promise<unknown> {
    const answer = await this.fetcher(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    let said: unknown = null
    try {
      said = await answer.json()
    } catch {
      // Not JSON: the status says enough.
    }
    const ok = isObject(said) && said.success === true
    if (!answer.ok || !ok) {
      const errors = isObject(said) && Array.isArray(said.errors) ? said.errors : []
      const first: unknown = errors[0]
      const error = isObject(first) ? first : {}
      throw new TunnelError(
        answer.status,
        typeof error.code === 'number' ? error.code : 0,
        typeof error.message === 'string' ? error.message : `Cloudflare answered ${String(answer.status)}`,
      )
    }
    return (said as { result?: unknown }).result
  }
  async found(name: string): Promise<string | null> {
    return (await this.named(name))[0]?.id ?? null
  }
  private get tunnels(): string {
    return `/accounts/${this.account}/cfd_tunnel`
  }
  private get records(): string {
    return `/zones/${this.zone}/dns_records`
  }
  private named(name: string): Promise<Kept[]> {
    return this.list(`${this.tunnels}?name=${encodeURIComponent(name)}&is_deleted=false`)
  }
  private pointing(hostname: string): Promise<Kept[]> {
    return this.list(`${this.records}?type=CNAME&name=${encodeURIComponent(hostname)}`)
  }
  private async list(path: string): Promise<Kept[]> {
    const found = await this.ask('GET', path)
    return Array.isArray(found) ? found.filter(isKept) : []
  }
  private async make(path: string, what: string, body: unknown): Promise<string> {
    const made = await this.ask('POST', path, body)
    if (!isKept(made)) throw new TunnelError(502, 0, `the made ${what} did not read`)
    return made.id
  }
  async tunnel(name: string): Promise<string> {
    return (await this.found(name)) ?? (await this.make(this.tunnels, 'tunnel', { name, config_src: 'cloudflare' }))
  }
  async tokenOf(id: string): Promise<string> {
    const token = await this.ask('GET', `${this.tunnels}/${id}/token`)
    if (typeof token !== 'string' || !token) throw new TunnelError(502, 0, 'no tunnel token')
    return token
  }
  async route(id: string, hostname: string, access: Access | null): Promise<void> {
    await this.ask('PUT', `${this.tunnels}/${id}/configurations`, {
      config: {
        ingress: [
          {
            hostname,
            service: ORDEND,
            originRequest: access ? { access: { required: true, teamName: access.team, audTag: [access.aud] } } : {},
          },
          { service: 'http_status:404' },
        ],
      },
    })
  }
  async hostname(hostname: string, tunnel: string): Promise<string> {
    const content = `${tunnel}.cfargotunnel.com`
    const [first] = await this.pointing(hostname)
    if (!first) {
      return await this.make(this.records, 'record', {
        type: 'CNAME',
        name: hostname,
        content,
        proxied: true,
        comment: 'Orden online terminal machine',
      })
    }
    if (first.content !== content) await this.ask('PATCH', `${this.records}/${first.id}`, { content })
    return first.id
  }
  async remove(name: string, hostname: string): Promise<void> {
    for (const { id } of await this.pointing(hostname)) await this.ask('DELETE', `${this.records}/${id}`)
    for (const { id } of await this.named(name)) {
      await this.ask('DELETE', `${this.tunnels}/${id}/connections`)
      await this.ask('DELETE', `${this.tunnels}/${id}`)
    }
  }
}
