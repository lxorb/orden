import type { Env } from '../../../sync-server/src/api'
import type { MachineHost } from '@orden/online'
import { mayCost } from './budget'
import { HetznerHost, setupOf } from './hetzner-host'
import { linked } from './link'
import { serviceOf } from './service'

export class DevHost implements MachineHost {
  constructor(
    private readonly address: string,
    private readonly secret: string,
  ) {}
  static of(env: Env): DevHost | null {
    const address = env.MACHINE_DEV_ORDEND
    if (!address) return null
    const host = new URL(address).hostname
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]') return null
    return new DevHost(address, env.MACHINE_DEV_SECRET ?? '')
  }
  start(): Promise<void> {
    return Promise.resolve()
  }
  stop(): Promise<void> {
    return Promise.resolve()
  }
  running(): Promise<boolean> {
    return Promise.resolve(false)
  }
  async link(): Promise<WebSocket> {
    const headers = { upgrade: 'websocket', authorization: `Bearer ${this.secret}` }
    return await linked(() => fetch(new URL('/link', this.address), { headers }))
  }
  snapshot(): Promise<string> {
    return Promise.resolve('dev')
  }
  backup(): Promise<string> {
    return Promise.reject(new Error('a dev machine keeps no backups'))
  }
  restore(): Promise<void> {
    return Promise.resolve()
  }
  usage(): Promise<{ cpuS: number; egressBytes: number }> {
    return Promise.resolve({ cpuS: 0, egressBytes: 0 })
  }
}
export function hostOf(ctx: DurableObjectState, env: Env): MachineHost {
  const budget = async (monthly: number, currency: string) =>
    await mayCost(env, (await serviceOf(env)).ceiling, Date.now(), monthly, currency)
  return DevHost.of(env) ?? new HetznerHost(env, ctx.storage, setupOf(env, budget))
}
