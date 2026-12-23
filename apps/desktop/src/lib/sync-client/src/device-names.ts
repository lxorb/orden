import type { SyncSignIn } from '@orden/contracts'
import { request } from '../../accounts/src/api'

interface Devices {
  devices?: readonly { id: string; name: string }[]
}

export class DeviceNames {
  private held: { account: string; asked: Promise<Map<string, string>> } | null = null
  constructor(
    private readonly holder: () => string | null,
    private readonly signIn: () => SyncSignIn | null,
  ) {}
  async of(owner: string | null, device: string | null): Promise<string> {
    if (!device || !owner || this.holder() !== owner) return ''
    const signIn = this.signIn()
    if (!signIn) return ''
    let held = this.held
    if (held?.account !== owner) {
      const asked = (async () => {
        const listed = await request<Devices>('/v2/devices', { token: signIn })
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
