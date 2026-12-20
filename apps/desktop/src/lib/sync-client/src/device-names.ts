import { remote } from './ports'

export class DeviceNames {
  private held: { account: string; asked: Promise<Map<string, string>> } | null = null
  constructor(
    private readonly holder: () => string | null,
    private readonly token: () => string | null,
  ) {}
  async of(owner: string | null, device: string | null): Promise<string> {
    if (!device || !owner || this.holder() !== owner) return ''
    const token = this.token()
    if (!token) return ''
    let held = this.held
    if (held?.account !== owner) {
      const asked = (async () => {
        const listed = await remote().devices(token)
        return new Map((listed.devices ?? []).map((one) => [one.id, one.name]))
      })()
      const fresh = { account: owner, asked }
      this.held = fresh
      held = fresh
      asked.catch(() => {
        if (this.held === fresh) this.held = null
      })
    }
    const names = await held.asked.catch(() => null)
    return names?.get(device) ?? ''
  }
}
