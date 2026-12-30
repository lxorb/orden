import { portOf, type SyncSignIn } from '@orden/contracts'
import { shutOut, turnedAway } from '@orden/sync-core'
import { untrack } from 'svelte'
import { account, BASE } from '../../accounts/src/api'
import { heldForLife, invoke, isDesktop, platform, quietly } from '../../platform/src/api'
import { Line } from '../../platform/src/late'
import { hubDeviceOf, madeDeviceId } from './made-device'
import { readHubFrame, type FromDevice, type FromHub, type HubFrame, type HubType } from './hub-frames'

export type HubState = 'off' | 'connecting' | 'open'
export interface HubChannel {
  post(message: unknown): void
}
export interface HubWorld {
  device(): Promise<string>
  name(): Promise<string>
  channel(heard: (message: unknown) => void): HubChannel | null
  elect(lead: () => void): void
}
type Relayed =
  | { k: 'frame'; frame: FromHub }
  | { k: 'state'; state: HubState }
  | { k: 'opened' }
  | { k: 'send'; frame: FromDevice }
  | { k: 'ask' }
type Listener = (frame: FromHub) => void
export class Hub {
  state = $state<HubState>('off')
  device: string | null = null
  private signIn: SyncSignIn | null = null
  private line: Line | null = null
  private leading = false
  private electing = false
  private channel: HubChannel | null = null
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- who is listening; nothing renders from it
  private readonly listeners = new Map<HubType, Set<Listener>>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
  private readonly openers = new Set<() => void>()
  constructor(private readonly world: HubWorld) {}
  start(): () => void {
    return $effect.root(() => {
      $effect(() => {
        const signIn = account.signedIn ? account.signIn : null
        untrack(() => this.follow(signIn))
      })
    })
  }
  follow(signIn: SyncSignIn | null): void {
    if (signIn === this.signIn) return
    this.signIn = signIn
    this.join()
    if (this.leading) this.dial()
    else this.elect()
  }
  on<T extends HubType>(type: T, listener: (frame: HubFrame<T>) => void): () => void {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
    const all = this.listeners.get(type) ?? new Set<Listener>()
    this.listeners.set(type, all)
    const one = listener as Listener
    all.add(one)
    return () => all.delete(one)
  }
  opened(run: () => void): () => void {
    this.openers.add(run)
    return () => this.openers.delete(run)
  }
  get leads(): boolean {
    return this.leading
  }
  send(frame: FromDevice): boolean {
    if (this.state !== 'open') return false
    if (!this.leading) {
      this.channel?.post({ k: 'send', frame } satisfies Relayed)
      return true
    }
    return this.write(frame)
  }
  private join(): void {
    if (this.channel) return
    this.channel = this.world.channel((message) => {
      this.relayed(message as Relayed)
    })
  }
  private elect(): void {
    if (this.electing) return
    this.electing = true
    this.world.elect(() => {
      this.leading = true
      this.dial()
    })
    this.channel?.post({ k: 'ask' } satisfies Relayed)
  }
  private relayed(said: Relayed): void {
    if (this.leading) {
      if (said.k === 'send' && this.state === 'open') this.write(said.frame)
      if (said.k === 'ask') this.channel?.post({ k: 'state', state: this.state } satisfies Relayed)
      return
    }
    if (said.k === 'frame') this.hear(said.frame)
    else if (said.k === 'state') this.state = said.state
    else if (said.k === 'opened') {
      this.state = 'open'
      this.announce()
    }
  }
  private dial(): void {
    this.line?.close()
    this.line = null
    this.device = null
    this.setState('off')
    const { signIn } = this
    if (!signIn) return
    const line = new Line(
      { url: `${BASE}/v2/hub`, signIn, device: () => this.named() },
      {
        opened: (device) => {
          this.device = device
          void this.hello()
        },
        heard: (said) => {
          const frame = typeof said === 'string' && readHubFrame(said)
          if (!frame) return
          this.hear(frame)
          this.channel?.post({ k: 'frame', frame } satisfies Relayed)
        },
        closed: (code) => {
          this.setState('off')
          if (turnedAway(code)) line.close()
          return shutOut(code) && !turnedAway(code) ? account.recheck() : undefined
        },
      },
    )
    this.line = line
  }
  private named(): Promise<string> {
    this.setState('connecting')
    return this.world.device()
  }
  private async hello(): Promise<void> {
    const device = this.device
    if (!device) return
    const name = (await this.world.name().catch(quietly)) ?? ''
    const sent = this.write({
      t: 'hello',
      device,
      name: name || platform() || 'orden',
      platform: platform() || 'web',
      app: __APP_VERSION__,
    })
    if (!sent) return
    this.setState('open')
    this.channel?.post({ k: 'opened' } satisfies Relayed)
    this.announce()
  }
  private announce(): void {
    for (const run of this.openers) run()
  }
  private hear(frame: FromHub): void {
    for (const listener of this.listeners.get(frame.t) ?? []) listener(frame)
  }
  private write(frame: FromDevice): boolean {
    return this.line?.send(JSON.stringify(frame)) === true
  }
  private setState(state: HubState): void {
    this.state = state
    this.channel?.post({ k: 'state', state } satisfies Relayed)
  }
}
function engine() {
  const port = portOf('hub.device')
  return port.ok ? port.value : null
}
export async function deviceId(): Promise<string> {
  const { user } = account
  if (user) {
    const kept = await engine()?.deviceOf(user.id).catch(quietly)
    return hubDeviceOf(kept, user.id)
  }
  return madeDeviceId(null)
}
async function deviceName(): Promise<string> {
  if (isDesktop) {
    const named = await invoke('device_name')
    if (typeof named === 'string' && named.trim()) return named.trim()
  }
  return (await engine()?.name()) ?? ''
}
const nativeWorld: HubWorld = {
  device: deviceId,
  name: deviceName,
  channel: (heard) => {
    if (typeof BroadcastChannel !== 'function') return null
    const channel = new BroadcastChannel('orden:hub')
    channel.onmessage = (event: MessageEvent<unknown>) => {
      heard(event.data)
    }
    return { post: (message) => channel.postMessage(message) }
  },
  elect: (lead) =>
    heldForLife('orden:hub', () => {
      lead()
      return new Promise<never>(() => undefined)
    }),
}
export const hub = new Hub(nativeWorld)
export const deviceHere = async (): Promise<string> => hub.device ?? (await deviceId())
